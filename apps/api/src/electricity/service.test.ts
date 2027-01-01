import { addDays, formatPlainDate, parsePlainDate, type Capabilities } from '@p1/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CostService } from '../costs/service';
import { FakeDataSource } from '../data/fake';
import type { CounterField } from '../data/source';
import { openDatabase } from '../db/database';
import { zonedHour, zonedToUtc } from '../time';
import { ElectricityService, InvalidRange } from './service';

// Pure computation over a year of data: seconds on a busy machine, over the 5 s default (#157).
const CPU_HEAVY = 20_000;

const SIG = '2026-MNEXT-EMON-V02-A1B2C3-000000';
const QUARTER = 15 * 60_000;
const now = Date.parse('2026-12-10T12:00:00Z');

const caps = (overrides: Partial<Capabilities> = {}): Capabilities => ({
  hasGas: false,
  hasExport: false,
  hasLogs: false,
  lastSeen: '2026-12-10T11:55:00Z',
  ...overrides,
});

const noCbs = () => Promise.resolve([]);
const newStore = () => ({ db: openDatabase(':memory:'), hash: (sig: string) => `h-${sig}` });
const noCosts = { configured: () => false } as unknown as CostService;

/**
 * Quarter counters from 2026-08-01 to now: 0.05 kWh per quarter (200 W) by day, 0.0125 kWh at
 * night (50 W); export 0.2 kWh per quarter from 10:00 to 15:00 UTC (solar).
 */
function household(withExport: boolean, since = { year: 2026, month: 7, day: 31 }) {
  const quarters = new Map<number, Partial<Record<CounterField, number>>>();
  const start = zonedToUtc(since).getTime();
  let imp = 1000;
  let exp = 200;
  for (let t = start; t < now; t += QUARTER) {
    const hourUtc = new Date(t).getUTCHours();
    const night = zonedHour(new Date(t)) < 5; // 00:00-05:00 local, also across DST
    imp += night ? 0.0125 : 0.05;
    const sunny = hourUtc >= 10 && hourUtc < 15; // 5 UTC hours
    if (withExport && sunny) exp += 0.2;
    quarters.set(t, {
      energy_consumed: imp,
      ...(withExport && { energy_produced: exp }),
    });
  }
  return new FakeDataSource({
    [SIG]: {
      capabilities: caps({ hasExport: withExport }),
      quarters,
      firstPoint: new Date(start),
      counters: new Map(),
    },
  });
}

describe('ElectricityService', () => {
  it('computes base load, profile and peaks from quarter counters', async () => {
    const service = new ElectricityService(household(false), noCosts, noCbs, newStore());
    const result = await service.analysis(SIG, caps(), {}, now);
    expect(result.to).toBe('2026-12-10');
    expect(result.baseLoad).toMatchObject({ watts: 50 });
    expect(result.baseLoad!.nights).toBeGreaterThanOrEqual(80);
    expect(result.profiles.all.weekday[3]).toBe(50);
    expect(result.profiles.all.weekday[12]).toBe(200);
    expect(result.peaks.top[0]!.kw).toBe(0.2);
    expect(result.peaks.months.at(-1)!.quartersAbove).toBe(0);
    expect(result.solar).toBeUndefined();
    expect(result.hasExport).toBe(false);
    expect(result.costs).toEqual({
      configured: false,
      days: [],
      hours: [],
      totalEur: null,
      complete: false,
    });
  });

  it('estimates self-consumption for households with export', async () => {
    const service = new ElectricityService(household(true), noCosts, noCbs, newStore());
    const result = await service.analysis(SIG, caps({ hasExport: true }), {}, now);
    expect(result.solar).toBeDefined();
    expect(result.solar!.exportDays).toBeGreaterThan(30);
    // 5 sunny hours a day; lower bound is base load (50 W) per export hour.
    const month = result.solar!.months.find((m) => m.month === '2026-09')!;
    expect(month.exportHours).toBe(150);
    expect(month.selfUseKwh).toBe(7.5);
  });

  it('reports costs per day and the total', async () => {
    const costs = {
      configured: () => true,
      days: (_s: string, _c: Capabilities, from: { year: number; month: number; day: number }) =>
        Promise.resolve({
          own: [
            {
              date: formatPlainDate(from),
              cost: {
                totalEur: 2.5,
                electricityEur: 2,
                gasEur: 0,
                fixedEur: 0.5,
                taxReductionEur: 0,
                estimated: false,
              },
            },
            { date: formatPlainDate(addDays(from, 1)), cost: 'no-price' as const },
          ],
        }),
    } as unknown as CostService;
    const service = new ElectricityService(household(false), costs, noCbs, newStore());
    const result = await service.analysis(
      SIG,
      caps(),
      { from: '2026-11-01', to: '2026-11-02' },
      now,
    );
    expect(result.costs).toMatchObject({
      configured: true,
      totalEur: 2.5,
      complete: false,
      days: [
        { date: '2026-11-01', eur: 2.5 },
        { date: '2026-11-02', eur: null },
      ],
    });
  });

  it('caches per range until the next hour', async () => {
    const source = household(false);
    const service = new ElectricityService(source, noCosts, noCbs, newStore());
    await service.analysis(SIG, caps(), {}, now);
    const calls = source.calls;
    await service.analysis(SIG, caps(), {}, now);
    expect(source.calls).toBe(calls);
  });

  it('rejects ranges in the future or longer than a year', () => {
    const service = new ElectricityService(household(false), noCosts, noCbs, newStore());
    for (const query of [
      { from: '2026-12-11', to: '2026-12-11' },
      { from: '2025-01-01', to: '2026-12-10' },
      { from: '2026-12-05', to: '2026-12-01' },
    ]) {
      expect(() => service.range(query, now), JSON.stringify(query)).toThrow(InvalidRange);
    }
    expect(parsePlainDate('2026-12-10')).not.toBeNull();
  });
});

describe('ElectricityService comparison', () => {
  const figures = (mean: number) => ({
    mean,
    p10: mean * 0.5,
    p20: mean * 0.6,
    p30: mean * 0.7,
    p40: mean * 0.8,
    p50: mean * 0.9,
    p60: mean,
    p70: mean * 1.1,
    p80: mean * 1.3,
    p90: mean * 1.6,
  });
  const row = (year: number, heating: string, residents: string, mean: number) => ({
    year,
    type: 'T001100',
    area: 'T001116',
    period: 'T001018',
    residents,
    heating,
    delivery: figures(mean),
    perResident: figures(mean / 2),
    net: figures(mean / 3),
  });
  const rows = [
    row(2024, 'T001614', 'T001351', 2900),
    row(2025, 'T001614', 'T001351', 3000),
    row(2025, 'T001614', 'A043073', 2400),
    row(2025, 'A052165', 'T001351', 2600),
    row(2025, 'A052166', 'T001351', 3100),
  ];
  let store = newStore();
  beforeEach(() => {
    store = newStore();
  });
  const service = (withExport = false, since?: { year: number; month: number; day: number }) =>
    new ElectricityService(
      household(withExport, since),
      noCosts,
      () => Promise.resolve(rows),
      store,
    );

  it('picks the CBS row of the latest year for the profile', async () => {
    const result = await service().comparison(SIG, caps(), { residents: '2' }, now);
    expect(result.cbs).toMatchObject({
      year: 2025,
      profile: { residents: '2' },
      delivery: { mean: 2400 },
      net: null,
    });
    expect(result.cbs!.medians).toEqual([{ year: 2025, p50: 2160 }]);
  });

  it(
    'uses the solar rows and net figures for a solar household, and broadens when missing',
    async () => {
      const solar = await service().comparison(SIG, caps(), { solar: true }, now);
      expect(solar.cbs).toMatchObject({ profile: { solar: true }, delivery: { mean: 2600 } });
      expect(solar.cbs!.net).not.toBeNull();
      const broadened = await service().comparison(
        SIG,
        caps(),
        { solar: true, residents: '4' },
        now,
      );
      expect(broadened.cbs!.profile).toEqual({ solar: true }); // residents dropped, solar kept
      const median = await service().comparison(SIG, caps(), {}, now);
      expect(median.cbs!.medians.map((m) => m.year)).toEqual([2024, 2025]);
    },
    CPU_HEAVY,
  );

  it('never sends EV, heat pump or battery to CBS', async () => {
    const result = await service().comparison(SIG, caps(), { ev: true, heating: 'heatpump' }, now);
    expect(result.cbs!.profile).toEqual({});
  });

  it('computes the own yearly import from the valid days, per resident when known', async () => {
    const result = await service(false, { year: 2025, month: 10, day: 1 }).comparison(
      SIG,
      caps(),
      { residents: '2' },
      now,
    );
    // 200 W by day (19 h) + 50 W at night (5 h) is about 4.05 kWh a day: 1478 kWh a year.
    expect(result.own!.importKwh).toBeGreaterThan(1300);
    expect(result.own!.importKwh).toBeLessThan(1700);
    expect(result.own!.perResidentKwh).toBe(Math.round(result.own!.importKwh / 2));
    expect(result.own!.netKwh).toBeNull();
  });

  it(
    'subtracts home charging from the own value only, and never below zero',
    async () => {
      const since = { year: 2025, month: 10, day: 1 };
      const plain = await service(false, since).comparison(SIG, caps(), { residents: '2' }, now);
      const base = plain.own!.importKwh;
      expect(plain.own!.homeChargingKwh).toBe(0);
      const corrected = await service(false, since).comparison(
        SIG,
        caps(),
        { residents: '2' },
        now,
        400,
      );
      expect(corrected.own!.importKwh).toBe(base - 400);
      expect(corrected.own!.perResidentKwh).toBe(Math.round((base - 400) / 2));
      expect(corrected.own!.homeChargingKwh).toBe(400);
      const huge = await service(false, since).comparison(SIG, caps(), {}, now, 1_000_000);
      expect(huge.own!.importKwh).toBe(0);
    },
    CPU_HEAVY,
  );

  it('has no own value without 300 valid days (data since August only)', async () => {
    const result = await service().comparison(SIG, caps(), {}, now);
    expect(result.own).toBeNull();
  });

  describe('app households', () => {
    const since = { year: 2025, month: 10, day: 1 };
    const day = '2026-12-10';
    const addHousehold = (
      hash: string,
      kwh: number,
      profile: { residents?: string; ev?: number } = {},
    ) => {
      store.db
        .prepare(
          'INSERT INTO electricity_reference (hash, import_kwh, export_kwh, updated_day) VALUES (?, ?, 0, ?)',
        )
        .run(hash, kwh, day);
      store.db
        .prepare('INSERT INTO profiles (hash, residents, ev, updated) VALUES (?, ?, ?, ?)')
        .run(hash, profile.residents ?? null, profile.ev ?? null, day);
    };
    const share = (profile: { residents: string; ev: number }) =>
      store.db
        .prepare('INSERT INTO profiles (hash, residents, ev, updated) VALUES (?, ?, ?, ?)')
        .run(`h-${SIG}`, profile.residents, profile.ev, day);

    it('compares with all households and the narrowest group of at least 5', async () => {
      for (const [i, kwh] of [900, 1200, 1600, 2000, 2600].entries()) {
        addHousehold(`other-${i}`, kwh, { residents: '2', ev: 0 });
      }
      share({ residents: '2', ev: 1 });
      const result = await service(false, since).comparison(
        SIG,
        caps(),
        { residents: '2', ev: true },
        now,
      );
      expect(result.shared).toBe(true);
      expect(result.all).toMatchObject({ n: 6 });
      expect(result.all!.percentile).not.toBeNull();
      // Only the own household has EV, so the group drops it and keeps the residents.
      expect(result.group).toMatchObject({ n: 6, profile: { residents: '2' } });
      expect(JSON.stringify(result)).not.toContain('other-');
    });

    it('gives no group to a household that does not share, and nothing below 5 households', async () => {
      for (const [i, kwh] of [900, 1200].entries()) addHousehold(`other-${i}`, kwh);
      const result = await service(false, since).comparison(SIG, caps(), {}, now);
      expect(result.shared).toBe(false);
      expect(result.all).toBeNull();
      expect(result.group).toBeNull();
    });

    it('ignores stored values of households that stopped sending data', async () => {
      for (let i = 0; i < 5; i++) {
        store.db
          .prepare(
            'INSERT INTO electricity_reference (hash, import_kwh, export_kwh, updated_day) VALUES (?, 1000, 0, ?)',
          )
          .run(`old-${i}`, '2026-11-01');
      }
      const result = await service(false, since).comparison(SIG, caps(), {}, now);
      expect(result.all).toBeNull();
    });
  });
});
