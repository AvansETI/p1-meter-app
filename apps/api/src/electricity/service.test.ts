import { addDays, formatPlainDate, parsePlainDate, type Capabilities } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import type { CostService } from '../costs/service';
import { FakeDataSource } from '../data/fake';
import type { CounterField } from '../data/source';
import { zonedHour, zonedToUtc } from '../time';
import { ElectricityService, InvalidRange } from './service';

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

const noCosts = { configured: () => false } as unknown as CostService;

/**
 * Quarter counters from 2026-08-01 to now: 0.05 kWh per quarter (200 W) by day, 0.0125 kWh at
 * night (50 W); export 0.2 kWh per quarter from 10:00 to 15:00 UTC (solar).
 */
function household(withExport: boolean) {
  const quarters = new Map<number, Partial<Record<CounterField, number>>>();
  const start = zonedToUtc({ year: 2026, month: 7, day: 31 }).getTime();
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
    const service = new ElectricityService(household(false), noCosts);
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
    const service = new ElectricityService(household(true), noCosts);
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
    const service = new ElectricityService(household(false), costs);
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
    const service = new ElectricityService(source, noCosts);
    await service.analysis(SIG, caps(), {}, now);
    const calls = source.calls;
    await service.analysis(SIG, caps(), {}, now);
    expect(source.calls).toBe(calls);
  });

  it('rejects ranges in the future or longer than a year', () => {
    const service = new ElectricityService(household(false), noCosts);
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
