import type { LogEntry } from '@p1/shared';
import { pino } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeDataSource } from '../data/fake';
import { LogPoller } from './poller';
import { LogService } from './service';

const caps = { hasGas: false, hasExport: false, hasLogs: true } as never;
const A = '2026-MNEXT-EMON-V02-A1B2C3-000001';
const B = '2026-MNEXT-EMON-V02-A1B2C3-000002';
const OLD = '2019-ETI-EMON-V01-A1B2C3-000001';
const at = (ms: number): LogEntry => ({
  time: new Date(ms).toISOString(),
  level: 'info',
  message: `m${ms}`,
  fw: '1',
  uptimeMs: 1,
});

function setup(logs: Record<string, LogEntry[]>) {
  const source = new FakeDataSource(
    Object.fromEntries(
      Object.entries(logs).map(([sig, l]) => [sig, { capabilities: caps, logs: l }]),
    ),
  );
  const poller = new LogPoller(new LogService(source), pino({ level: 'silent' }), 10_000);
  return { source, poller };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('LogPoller', () => {
  it('delivers only entries after the cursor, oldest first, and then nothing twice', async () => {
    const now = Date.now();
    const { poller } = setup({ [A]: [at(now - 1000), at(now + 2000), at(now + 1000)] });
    const listener = vi.fn();
    const stop = poller.subscribe(A, listener, now);
    await poller.tick();
    expect(listener).toHaveBeenCalledTimes(1);
    const delivered = listener.mock.calls[0]![0] as LogEntry[];
    expect(delivered.map((e) => e.time)).toEqual([
      new Date(now + 1000).toISOString(),
      new Date(now + 2000).toISOString(),
    ]);
    await poller.tick();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('queries all subscribed households in one call per tick', async () => {
    const now = Date.now();
    const { source, poller } = setup({ [A]: [at(now + 1)], [B]: [at(now + 2)] });
    const a = vi.fn();
    const b = vi.fn();
    const b2 = vi.fn();
    const stops = [
      poller.subscribe(A, a, now),
      poller.subscribe(B, b, now),
      poller.subscribe(B, b2, now),
    ];
    await poller.tick();
    expect(source.logsSinceCalls).toEqual([[A, B]]);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(b2).toHaveBeenCalledTimes(1);
    stops.forEach((stop) => stop());
  });

  it('keeps a cursor per listener', async () => {
    const now = Date.now();
    const { poller } = setup({ [A]: [at(now + 1000), at(now + 2000)] });
    const early = vi.fn();
    const late = vi.fn();
    const stops = [poller.subscribe(A, early, now), poller.subscribe(A, late, now + 1500)];
    await poller.tick();
    expect(early.mock.calls[0]![0]).toHaveLength(2);
    expect(late.mock.calls[0]![0]).toHaveLength(1);
    stops.forEach((stop) => stop());
  });

  it('does not query for households without logs', async () => {
    const now = Date.now();
    const { source, poller } = setup({ [OLD]: [at(now + 1)] });
    const listener = vi.fn();
    const stop = poller.subscribe(OLD, listener, now);
    await poller.tick();
    expect(listener).not.toHaveBeenCalled();
    expect(source.logsSinceCalls).toEqual([]);
    stop();
  });

  it('runs only while there are subscribers', () => {
    vi.useFakeTimers();
    const { poller } = setup({});
    expect(poller.running).toBe(false);
    const stop = poller.subscribe(A, vi.fn());
    expect(poller.running).toBe(true);
    stop();
    expect(poller.running).toBe(false);
  });

  it('survives an unreachable data source', async () => {
    const { source, poller } = setup({ [A]: [] });
    const stop = poller.subscribe(A, vi.fn());
    source.available = false;
    await expect(poller.tick()).resolves.toBeUndefined();
    stop();
  });
});
