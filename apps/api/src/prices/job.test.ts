import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../time';
import type { PricePoint } from './entsoe';
import type { GasPricePoint } from './energyzero';
import { FetchError, PriceJob, parseRetryAfter, type PriceFetchers } from './job';
import type { PriceKind, PriceStore } from './store';

const HOUR = 3_600_000;

class MemoryStore implements PriceStore {
  electricity = new Map<number, PricePoint>();
  gas = new Map<number, GasPricePoint>();
  writeElectricity(points: PricePoint[]) {
    points.forEach((p) => this.electricity.set(p.time.getTime(), p));
    return Promise.resolve();
  }
  writeGas(points: GasPricePoint[]) {
    points.forEach((p) => this.gas.set(p.time.getTime(), p));
    return Promise.resolve();
  }
  pointsPerDay(kind: PriceKind, from: Date, to: Date) {
    const result = new Map<number, number>();
    const source = kind === 'electricity' ? this.electricity : this.gas;
    for (let d = from.getTime(); d < to.getTime();) {
      const date = new Date(d);
      const next = zonedToUtc({
        year: Number(
          date.toLocaleString('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric' }),
        ),
        month: Number(
          date.toLocaleString('en-CA', { timeZone: 'Europe/Amsterdam', month: 'numeric' }),
        ),
        day:
          Number(date.toLocaleString('en-CA', { timeZone: 'Europe/Amsterdam', day: 'numeric' })) +
          1,
      }).getTime();
      result.set(d, [...source.keys()].filter((t) => t >= d && t < next).length);
      d = next;
    }
    return Promise.resolve(result);
  }
}

/** Hourly prices for every hour in [from, to). */
function fakeFetchers(calls: Array<[string, string, string]>): PriceFetchers {
  const hours = (from: Date, to: Date) => {
    const out: Date[] = [];
    for (let t = from.getTime(); t < to.getTime(); t += HOUR) out.push(new Date(t));
    return out;
  };
  return {
    electricity: (from, to) => {
      calls.push(['electricity', from.toISOString(), to.toISOString()]);
      return Promise.resolve(
        hours(from, to).map((time) => ({ time, eurPerKwh: 0.1, resolution: 'PT60M' as const })),
      );
    },
    gas: (from, to) => {
      calls.push(['gas', from.toISOString(), to.toISOString()]);
      return Promise.resolve(hours(from, to).map((time) => ({ time, eurPerM3: 0.8 })));
    },
  };
}

const log = pino({ level: 'silent' });

describe('PriceJob.fill', () => {
  it('fetches only missing days, in one request for a consecutive range', async () => {
    const store = new MemoryStore();
    const calls: Array<[string, string, string]> = [];
    const job = new PriceJob(store, fakeFetchers(calls), log);
    const from = zonedToUtc({ year: 2026, month: 11, day: 1 });
    const to = zonedToUtc({ year: 2026, month: 11, day: 8 });

    expect(await job.fill('electricity', from, to)).toBe(7 * 24);
    expect(calls).toEqual([['electricity', from.toISOString(), to.toISOString()]]);

    calls.length = 0;
    expect(await job.fill('electricity', from, to)).toBe(0); // idempotent: nothing missing
    expect(calls).toEqual([]);
  });

  it('handles DST days (23 and 25 hours) as complete', async () => {
    const store = new MemoryStore();
    const calls: Array<[string, string, string]> = [];
    const job = new PriceJob(store, fakeFetchers(calls), log);
    const from = zonedToUtc({ year: 2026, month: 3, day: 28 });
    const to = zonedToUtc({ year: 2026, month: 3, day: 30 });
    await job.fill('gas', from, to);
    calls.length = 0;
    await job.fill('gas', from, to);
    expect(calls).toEqual([]);
  });

  it('splits long gaps into chunks of at most 7 days', async () => {
    const calls: Array<[string, string, string]> = [];
    const job = new PriceJob(new MemoryStore(), fakeFetchers(calls), log);
    await job.fill(
      'gas',
      zonedToUtc({ year: 2026, month: 1, day: 1 }),
      zonedToUtc({ year: 2026, month: 3, day: 1 }),
    );
    expect(calls).toHaveLength(9); // 59 days
  });
});

describe('PriceJob backoff', () => {
  const okHours = (from: Date, to: Date) => {
    const out: Date[] = [];
    for (let t = from.getTime(); t < to.getTime(); t += HOUR) out.push(new Date(t));
    return out;
  };

  function setup(electricityFails: () => Error | undefined, store = new MemoryStore()) {
    let now = new Date('2026-11-09T12:00:00Z');
    const calls: string[] = [];
    const fetchers: PriceFetchers = {
      electricity: (from, to) => {
        calls.push('electricity');
        const error = electricityFails();
        if (error) return Promise.reject(error);
        return Promise.resolve(
          okHours(from, to).map((time) => ({ time, eurPerKwh: 0.1, resolution: 'PT60M' as const })),
        );
      },
      gas: (from, to) => {
        calls.push('gas');
        return Promise.resolve(okHours(from, to).map((time) => ({ time, eurPerM3: 0.8 })));
      },
    };
    const job = new PriceJob(store, fetchers, log, {
      now: () => now,
      // A short backfill keeps the in-memory store fast (the full one spans years).
      backfillFrom: { year: 2026, month: 10, day: 1 },
    });
    return { job, calls, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
  }

  it('keeps fetching gas while electricity backs off', async () => {
    const { job, calls } = setup(() => new FetchError(503));
    await job.tick();
    expect(job.status()).toEqual({ electricity: 'backoff', gas: 'ok' });
    expect(calls).toContain('gas');
  });

  it('retries database errors after 10 minutes without backing off for hours', async () => {
    const store = new MemoryStore();
    let writeFails = true;
    const write = store.writeElectricity.bind(store);
    store.writeElectricity = (points) =>
      writeFails ? Promise.reject(new Error('timeout')) : write(points);
    const { job, calls, advance } = setup(() => undefined, store);
    await job.tick();
    expect(job.status()).toEqual({ electricity: 'retrying', gas: 'ok' });
    calls.length = 0;
    advance(5 * 60_000);
    await job.tick();
    expect(calls).not.toContain('electricity'); // waits 10 minutes
    advance(6 * 60_000);
    writeFails = false;
    await job.tick();
    expect(job.status().electricity).toBe('ok');
  });

  it('honours Retry-After and doubles the delay without one', async () => {
    let error: Error | undefined = new FetchError(429, 10 * 60_000);
    const { job, calls, advance } = setup(() => error);
    await job.tick(); // fails: retry after 10 minutes
    calls.length = 0;
    advance(5 * 60_000);
    await job.tick();
    expect(calls.filter((c) => c === 'electricity')).toHaveLength(0); // still waiting
    advance(6 * 60_000);
    error = new FetchError(503); // second failure without Retry-After → 2 hours
    await job.tick();
    expect(calls.filter((c) => c === 'electricity')).toHaveLength(1);
    calls.length = 0;
    advance(HOUR + 60_000);
    await job.tick();
    expect(calls.filter((c) => c === 'electricity')).toHaveLength(0); // within 2 h
    advance(HOUR);
    error = undefined; // recovered
    await job.tick();
    expect(job.status().electricity).toBe('ok');
  });
});

describe('PriceJob incomplete days (#123)', () => {
  function setup(now: Date, empty: boolean) {
    let current = now;
    let emptyNow = empty;
    const calls: string[] = [];
    const hours = (from: Date, to: Date) => {
      const out: Date[] = [];
      for (let t = from.getTime(); t < to.getTime(); t += HOUR) out.push(new Date(t));
      return out;
    };
    const fetchers: PriceFetchers = {
      electricity: (from, to) => {
        calls.push('electricity');
        return Promise.resolve(
          emptyNow
            ? []
            : hours(from, to).map((time) => ({
                time,
                eurPerKwh: 0.1,
                resolution: 'PT60M' as const,
              })),
        );
      },
      gas: (from, to) => Promise.resolve(hours(from, to).map((time) => ({ time, eurPerM3: 0.8 }))),
    };
    const job = new PriceJob(new MemoryStore(), fetchers, log, {
      now: () => current,
      backfillFrom: { year: 2026, month: 10, day: 1 },
    });
    return {
      job,
      calls,
      advance: (ms: number) => (current = new Date(current.getTime() + ms)),
      recover: () => (emptyNow = false),
    };
  }

  it('is incomplete when a fetch returns nothing, retries every 10 minutes and recovers', async () => {
    const { job, calls, advance, recover } = setup(new Date('2026-12-19T10:00:00Z'), true);
    await job.tick();
    expect(job.status()).toEqual({ electricity: 'incomplete', gas: 'ok' });
    calls.length = 0;
    advance(5 * 60_000);
    await job.tick();
    expect(calls).toHaveLength(0); // not yet
    advance(6 * 60_000);
    await job.tick();
    expect(calls).toContain('electricity');
    expect(job.status().electricity).toBe('incomplete');
    recover();
    advance(11 * 60_000);
    await job.tick();
    expect(job.status().electricity).toBe('ok');
  });

  it('expects tomorrow only from 14:00 local time', async () => {
    const early = setup(new Date('2026-12-19T10:00:00Z'), false); // 11:00 local
    expect(await early.job.missingExpectedDays('electricity')).toEqual([
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
    ]);
    const late = setup(new Date('2026-12-19T13:00:00Z'), false); // 14:00 local
    expect(await late.job.missingExpectedDays('electricity')).toContain('2026-12-20');
    expect(await late.job.missingExpectedDays('gas')).not.toContain('2026-12-20');
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    const now = Date.parse('2026-11-09T12:00:00Z');
    expect(parseRetryAfter('120', now)).toBe(120_000);
    expect(parseRetryAfter('Mon, 09 Nov 2026 12:10:00 GMT', now)).toBe(600_000);
    expect(parseRetryAfter(null, now)).toBeUndefined();
    expect(parseRetryAfter('soon', now)).toBeUndefined();
  });
});
