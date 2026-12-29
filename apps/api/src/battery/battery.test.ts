import { BatterySettingsSchema, type PlainDate, type TariffPeriod } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import type { DayUsage, QuarterUsage } from '../costs/engine';
import { zonedToUtc } from '../time';
import { executeQuarter, physicsOf, type BatteryPhysics } from './executor';
import { dayRows, last12, payback, strategyResult, type DayRow } from './results';
import { simulateDays, skipReason } from './simulate';
import { selfConsumption, STRATEGIES } from './strategies';

const settings = (extra: Record<string, unknown> = {}) =>
  BatterySettingsSchema.parse({ capacityKwh: 10, purchaseEur: 4000, ...extra });
// 10 kWh, DoD 90 % → 9 kWh usable; round trip 81 % → eta 0.9; 0.5 kWh in, 0.2 kWh out per quarter.
const p = (extra: Record<string, unknown> = {}) =>
  physicsOf(settings({ roundTripEfficiencyPercent: 81, ...extra }));

const date = (s: string): PlainDate => {
  const [year, month, day] = s.split('-').map(Number) as [number, number, number];
  return { year, month, day };
};
const q = (day: string, hour: number, imp: number, exp = 0, price = 0.1): QuarterUsage => ({
  start: zonedToUtc(date(day), hour).getTime(),
  importKwh: imp,
  exportKwh: exp,
  price,
});
const day = (d: string, quarters: Array<QuarterUsage | null>): DayUsage => ({
  date: date(d),
  quarters,
  estimated: false,
});
const key = (d: DayUsage) =>
  `${d.date.year}-${String(d.date.month).padStart(2, '0')}-${String(d.date.day).padStart(2, '0')}`;

describe('physicsOf', () => {
  it('derives usable capacity, one-way efficiency and per-quarter limits', () => {
    const physics = p();
    expect(physics.usableKwh).toBeCloseTo(9);
    expect(physics.eta).toBeCloseTo(0.9);
    expect(physics.chargeMaxKwh).toBeCloseTo(0.5);
    expect(physics.dischargeMaxKwh).toBeCloseTo(0.2);
  });
});

describe('executeQuarter', () => {
  it('limits charging and delivering to the power limits', () => {
    const physics = p();
    expect(executeQuarter(physics, 0, 0, 5, { charge: 5, discharge: 0 }).charge).toBeCloseTo(0.5);
    expect(executeQuarter(physics, 5, 5, 0, { charge: 0, discharge: 5 }).discharge).toBeCloseTo(
      0.2,
    );
  });

  it('returns the round-trip efficiency over a full cycle', () => {
    const physics = p({ maxChargeW: 20000, maxDischargeW: 20000 });
    const charged = executeQuarter(physics, 0, 0, 1, { charge: 1, discharge: 0 });
    expect(charged.soc).toBeCloseTo(0.9);
    const emptied = executeQuarter(physics, charged.soc, 5, 0, { charge: 0, discharge: 5 });
    expect(emptied.discharge).toBeCloseTo(0.81);
    expect(emptied.soc).toBeCloseTo(0);
  });

  it('never exceeds the usable capacity or goes below empty', () => {
    const physics = p({ maxChargeW: 20000, maxDischargeW: 20000 });
    const full = executeQuarter(physics, 8, 0, 50, { charge: 50, discharge: 0 });
    expect(full.soc).toBeCloseTo(9);
    expect(full.charge).toBeCloseTo(1 / 0.9);
    const empty = executeQuarter(physics, 0, 5, 0, { charge: 0, discharge: 5 });
    expect(empty.discharge).toBe(0);
    expect(empty.soc).toBe(0);
  });

  it('shares the time between delivering and charging', () => {
    const physics = p();
    const out = executeQuarter(physics, 5, 0.1, 5, { charge: 5, discharge: 0.1 });
    // delivering 0.1 of 0.2 kWh uses half of the quarter, so charging gets 0.25 of 0.5 kWh
    expect(out.discharge).toBeCloseTo(0.1);
    expect(out.charge).toBeCloseTo(0.25);
  });

  it('serves the house first and only then the grid, and charges from surplus before the grid', () => {
    const physics = p({ maxChargeW: 20000, maxDischargeW: 20000 });
    const delivering = executeQuarter(physics, 5, 0.3, 0, { charge: 0, discharge: 1 });
    expect(delivering.importKwh).toBeCloseTo(0);
    expect(delivering.exportKwh).toBeCloseTo(0.7);
    const charging = executeQuarter(physics, 0, 0, 0.4, { charge: 1, discharge: 0 });
    expect(charging.exportKwh).toBeCloseTo(0);
    expect(charging.importKwh).toBeCloseTo(0.6);
  });

  it('keeps the balance for random requests (seeded)', () => {
    const physics: BatteryPhysics = p();
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let soc = 0;
    for (let i = 0; i < 2000; i++) {
      const imp = rand() < 0.5 ? rand() : 0;
      const exp = rand() < 0.5 ? rand() : 0;
      const out = executeQuarter(physics, soc, imp, exp, {
        charge: rand() * 2,
        discharge: rand() * 2,
      });
      expect(out.soc).toBeGreaterThanOrEqual(0);
      expect(out.soc).toBeLessThanOrEqual(physics.usableKwh + 1e-9);
      expect(out.charge).toBeLessThanOrEqual(physics.chargeMaxKwh + 1e-9);
      expect(out.discharge).toBeLessThanOrEqual(physics.dischargeMaxKwh + 1e-9);
      expect(
        out.charge / physics.chargeMaxKwh + out.discharge / physics.dischargeMaxKwh,
      ).toBeLessThanOrEqual(1 + 1e-9);
      expect(out.importKwh - out.exportKwh).toBeCloseTo(imp - exp + out.charge - out.discharge);
      expect(out.soc).toBeCloseTo(soc + out.charge * physics.eta - out.discharge / physics.eta);
      soc = out.soc;
    }
  });
});

describe('simulateDays with self-consumption', () => {
  const physics = p({ maxChargeW: 20000, maxDischargeW: 20000 });

  it('stores the surplus and covers the evening import', () => {
    const d = day('2027-06-01', [q('2027-06-01', 12, 0, 1), q('2027-06-01', 20, 0.5, 0)]);
    const [sim] = simulateDays([d], physics, { plan: false, run: selfConsumption }, new Set(), key);
    expect(sim!.usage.quarters[0]).toMatchObject({ importKwh: 0, exportKwh: 0 });
    expect(sim!.usage.quarters[1]!.importKwh).toBeCloseTo(0);
    expect(sim!.chargedKwh).toBeCloseTo(1);
    expect(sim!.deliveredKwh).toBeCloseTo(0.5);
  });

  it('carries the state of charge into the next day', () => {
    const days = [
      day('2027-06-01', [q('2027-06-01', 12, 0, 1)]),
      day('2027-06-02', [q('2027-06-02', 8, 0.4, 0)]),
    ];
    const sims = simulateDays(days, physics, { plan: false, run: selfConsumption }, new Set(), key);
    expect(sims[1]!.usage.quarters[0]!.importKwh).toBeCloseTo(0);
  });

  it('does nothing without export and leaves unknown quarters and skipped days alone', () => {
    const days = [
      day('2027-06-01', [q('2027-06-01', 8, 1, 0), null]),
      day('2027-06-02', [q('2027-06-02', 12, 0, 1)]),
      day('2027-06-03', [q('2027-06-03', 20, 1, 0)]),
    ];
    const sims = simulateDays(
      days,
      physics,
      { plan: false, run: selfConsumption },
      new Set(['2027-06-02']),
      key,
    );
    expect(sims[0]!.usage.quarters).toEqual(days[0]!.quarters);
    expect(sims[1]!.usage).toBe(days[1]);
    expect(sims[2]!.deliveredKwh).toBe(0);
  });
});

describe('skipReason', () => {
  const base: TariffPeriod = {
    validFrom: '2020-01-01',
    electricity: { type: 'single', perKwh: 0.3 },
    export: { compensationPerKwh: 0.05, feePerKwh: 0 },
    fixed: { supplierPerMonth: 10, gridPerMonth: 40 },
    taxReductionPerYear: 100,
  };
  const dynamic: TariffPeriod = {
    ...base,
    electricity: { type: 'dynamic', markupPerKwh: 0.02, energyTaxPerKwh: 0.1, vatPercent: 21 },
  };
  const noPrice = (date: string) => {
    const quarter = { ...q(date, 8, 1) } as { price?: number };
    delete quarter.price;
    return quarter as QuarterUsage;
  };

  it('flags days without usage', () => {
    expect(skipReason(day('2027-06-01', [null, null]), [[base]])).toBe('no-usage');
    expect(skipReason(day('2027-06-01', []), [[base]])).toBe('no-usage');
  });

  it('needs a price on a dynamic period only', () => {
    const missing = day('2027-06-01', [noPrice('2027-06-01')]);
    expect(skipReason(missing, [[dynamic]])).toBe('no-price');
    expect(skipReason(missing, [[base]])).toBeUndefined();
    expect(
      skipReason(day('2027-06-01', [q('2027-06-01', 8, 1), null]), [[dynamic]]),
    ).toBeUndefined();
  });

  it('flags a day before the first tariff period, before anything else', () => {
    const early = day('2019-06-01', [noPrice('2019-06-01')]);
    expect(skipReason(early, [[base]])).toBe('no-tariff');
    expect(skipReason(day('2019-06-01', []), [[base]])).toBe('no-tariff');
  });

  it('compares all profiles over the same days', () => {
    const missing = day('2027-06-01', [noPrice('2027-06-01')]);
    // The own profile is fixed, the comparison profile is dynamic: the day needs a price.
    expect(skipReason(missing, [[base], [dynamic]])).toBe('no-price');
    // A comparison profile that starts later removes the day for both.
    const later = { ...base, validFrom: '2028-01-01' };
    expect(skipReason(day('2027-06-01', [q('2027-06-01', 8, 1)]), [[base], [later]])).toBe(
      'no-tariff',
    );
  });
});

describe('dayRows and yield', () => {
  const single: TariffPeriod = {
    validFrom: '2020-01-01',
    electricity: { type: 'single', perKwh: 0.3 },
    export: { compensationPerKwh: 0.05, feePerKwh: 0 },
    fixed: { supplierPerMonth: 10, gridPerMonth: 40 },
    taxReductionPerYear: 100,
  };
  const physics = p({ maxChargeW: 20000, maxDischargeW: 20000, roundTripEfficiencyPercent: 100 });
  const days = [day('2027-06-01', [q('2027-06-01', 12, 0, 1), q('2027-06-01', 20, 1, 0)])];
  const sims = () =>
    simulateDays(days, physics, { plan: false, run: selfConsumption }, new Set(), key);

  it('values the saved import at the price and the lost export at the compensation', () => {
    const [row] = dayRows(days, sims(), [single], false, new Set());
    expect(row!.baselineEur).toBeCloseTo(0.3 - 0.05);
    expect(row!.batteryEur).toBeCloseTo(0);
    expect(row!.deliveredKwh).toBeCloseTo(1);
  });

  it('with net metering the same day nets at the full price', () => {
    const [row] = dayRows(days, sims(), [single], true, new Set());
    expect(row!.baselineEur).toBeCloseTo(0);
    expect(row!.batteryEur).toBeCloseTo(0);
  });

  it('leaves out skipped days and days without a tariff', () => {
    expect(dayRows(days, sims(), [single], false, new Set(['2027-06-01']))).toEqual([]);
    expect(
      dayRows(days, sims(), [{ ...single, validFrom: '2028-01-01' }], false, new Set()),
    ).toEqual([]);
  });

  it('returns nothing for no days', () => {
    expect(dayRows([], [], [single], false, new Set())).toEqual([]);
  });
});

describe('results', () => {
  const rows = (from: string, count: number, yieldEur = 1): DayRow[] =>
    Array.from({ length: count }, (_, i) => {
      const d = new Date(
        Date.UTC(
          ...((from.split('-').map(Number) as [number, number, number]).map((v, k) =>
            k === 1 ? v - 1 : v,
          ) as [number, number, number]),
        ) +
          i * 86_400_000,
      );
      return {
        date: d.toISOString().slice(0, 10),
        baselineEur: 3 + yieldEur,
        batteryEur: 3,
        chargedKwh: 2,
        deliveredKwh: 1.8,
      };
    });
  const last = date('2027-12-31');

  it('sums months and years and marks partial periods', () => {
    const result = strategyResult('self', rows('2027-01-15', 365 - 14), last, 9, 4000);
    expect(result.months[0]).toMatchObject({ period: '2027-01', days: 17, partial: true });
    expect(result.months[1]).toMatchObject({ period: '2027-02', days: 28, partial: false });
    expect(result.years).toHaveLength(1);
    expect(result.years[0]).toMatchObject({ period: '2027', partial: true });
    expect(result.months[1]!.yieldEur).toBeCloseTo(28);
    expect(result.months[1]!.cycles).toBeCloseTo((28 * 1.8) / 9);
  });

  it('scales the last 365 days up from the valid days', () => {
    const result = last12(rows('2027-03-01', 306), last)!;
    expect(result.validDays).toBe(306);
    expect(result.yieldEur).toBeCloseTo(365);
  });

  it('needs 300 valid days in the window', () => {
    expect(last12(rows('2027-03-31', 280), last)).toBeNull();
    expect(payback(null, 4000)).toEqual({ state: 'not-enough-data' });
  });

  it('gives years, or never for a yield of zero or less', () => {
    const win = (yieldEur: number) => ({ yieldEur, baselineEur: 0, validDays: 365 });
    expect(payback(win(500), 4000)).toEqual({ state: 'years', years: 8 });
    expect(payback(win(0), 4000)).toEqual({ state: 'never' });
    expect(payback(win(-5), 4000)).toEqual({ state: 'never' });
  });

  it('does not count days before the window', () => {
    const result = last12(rows('2025-01-01', 1095), last)!;
    expect(result.validDays).toBe(365);
  });

  it('handles empty data', () => {
    const result = strategyResult('self', [], last, 9, 4000);
    expect(result).toMatchObject({
      months: [],
      years: [],
      last12: null,
      payback: { state: 'not-enough-data' },
    });
  });
});

describe('strategies with a price plan', () => {
  // 2 kWh usable, 8 kW both ways, lossless: easy to reason about.
  const physics = physicsOf(
    BatterySettingsSchema.parse({
      capacityKwh: 2.5,
      depthOfDischargePercent: 80,
      purchaseEur: 1,
      roundTripEfficiencyPercent: 100,
      maxChargeW: 8000,
      maxDischargeW: 8000,
    }),
  );
  const at = (d: string, hour: number, imp: number, exp: number, price: number) =>
    q(d, hour, imp, exp, price);

  it('trading charges from the grid when cheap and covers the evening import', () => {
    const d = '2027-06-01';
    const days = [day(d, [at(d, 3, 0, 0, 0.05), at(d, 12, 0.5, 0, 0.2), at(d, 19, 1, 0, 0.4)])];
    const [sim] = simulateDays(days, physics, STRATEGIES.trade, new Set(), key);
    const [night, noon, evening] = sim!.usage.quarters;
    expect(night!.importKwh).toBeCloseTo(2); // charged 2 kWh from the grid
    expect(noon!.importKwh).toBeCloseTo(0.5);
    expect(evening!.importKwh).toBeCloseTo(0); // 1 kWh covered
    expect(evening!.exportKwh).toBeCloseTo(1); // the rest of the planned 2 kWh goes to the grid
    expect(sim!.chargedKwh).toBeCloseTo(2);
    expect(sim!.deliveredKwh).toBeCloseTo(2);
  });

  it('trading does nothing on flat prices', () => {
    const d = '2027-06-01';
    const days = [day(d, [at(d, 3, 0, 1, 0.2), at(d, 19, 1, 0, 0.2)])];
    const [sim] = simulateDays(days, physics, STRATEGIES.trade, new Set(), key);
    expect(sim!.usage.quarters).toEqual(days[0]!.quarters);
  });

  it('trading keeps its energy over an unknown quarter and skips unknown prices', () => {
    const d = '2027-06-01';
    const days = [day(d, [at(d, 3, 0, 0, 0.05), null, at(d, 19, 1, 0, 0.4)])];
    const [sim] = simulateDays(days, physics, STRATEGIES.trade, new Set(), key);
    expect(sim!.chargedKwh).toBeCloseTo(2);
    expect(sim!.deliveredKwh).toBeCloseTo(2);
  });

  it('trading plans today for an expensive tomorrow and carries the charge over', () => {
    const d1 = '2027-06-01';
    const d2 = '2027-06-02';
    const days = [day(d1, [at(d1, 3, 0, 0, 0.05)]), day(d2, [at(d2, 19, 1, 0, 0.5)])];
    const sims = simulateDays(days, physics, STRATEGIES.trade, new Set(), key);
    expect(sims[0]!.chargedKwh).toBeCloseTo(2);
    expect(sims[1]!.deliveredKwh).toBeCloseTo(2);
    expect(sims[1]!.usage.quarters[0]!.importKwh).toBeCloseTo(0);
  });

  it('self-cheap charges from the grid in the cheap quarter and covers import reactively', () => {
    const d = '2027-06-01';
    const days = [day(d, [at(d, 3, 0, 0, 0.05), at(d, 19, 1, 0, 0.4)])];
    const [sim] = simulateDays(days, physics, STRATEGIES['self-cheap'], new Set(), key);
    expect(sim!.usage.quarters[0]!.importKwh).toBeCloseTo(2);
    expect(sim!.usage.quarters[1]!.importKwh).toBeCloseTo(0);
    expect(sim!.deliveredKwh).toBeCloseTo(1); // reactive: only what the house imports
  });

  it('self-cheap holds back the battery in quarters cheaper than the charge threshold', () => {
    const d = '2027-06-01';
    // Plan: charge at 03:00 (0.05), deliver at 19:00. At 01:00 (price 0.04 < threshold) the
    // house import must not empty the battery... it is empty anyway, so test with a start state.
    const prior = day('2027-05-31', [at('2027-05-31', 12, 0, 1, 0.1)]);
    const days = [
      prior,
      day(d, [at(d, 1, 0.5, 0, 0.04), at(d, 3, 0, 0, 0.05), at(d, 19, 1, 0, 0.4)]),
    ];
    const sims = simulateDays(days, physics, STRATEGIES['self-cheap'], new Set(), key);
    // 1 kWh was stored from the surplus of the previous day; held back at 01:00.
    expect(sims[1]!.usage.quarters[0]!.importKwh).toBeCloseTo(0.5);
  });

  it('self-cheap grid charging stops at capacity minus the reserve', () => {
    const exportDay = (d: string) => day(d, [at(d, 12, 0, 1.5, 0.1), at(d, 22, 2, 0, 0.1)]);
    const days = [
      exportDay('2027-05-30'),
      exportDay('2027-05-31'),
      day('2027-06-01', [at('2027-06-01', 3, 0, 0, 0.05), at('2027-06-01', 19, 1, 0, 0.4)]),
    ];
    const sims = simulateDays(days, physics, STRATEGIES['self-cheap'], new Set(), key);
    // After the evening import the battery holds 0 to 0.5 kWh; the reserve is 1.5 kWh, so the
    // grid may fill it only up to 2 - 1.5 = 0.5 kWh.
    const charged = sims[2]!.usage.quarters[0]!.importKwh;
    expect(charged).toBeCloseTo(0.5);
  });

  it('all strategies keep the energy balance and the limits over a seeded year', () => {
    let seed = 11;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const lossy = p();
    const days: DayUsage[] = Array.from({ length: 30 }, (_, n) => {
      const d = `2027-06-${String(n + 1).padStart(2, '0')}`;
      return day(
        d,
        Array.from({ length: 24 }, (_, h) =>
          q(d, h, rand() < 0.5 ? rand() : 0, rand() < 0.3 ? rand() : 0, 0.05 + 0.3 * rand()),
        ),
      );
    });
    const quote = (_day: DayUsage, quarter: QuarterUsage) =>
      quarter.price === undefined ? undefined : { buy: quarter.price + 0.2, sell: quarter.price };
    for (const id of ['self', 'trade', 'self-cheap', 'self-price'] as const) {
      const sims = simulateDays(
        days,
        lossy,
        STRATEGIES[id],
        new Set(),
        key,
        () => true,
        id === 'self-price' ? quote : undefined,
      );
      let charged = 0;
      let delivered = 0;
      let net = 0;
      sims.forEach((sim, i) => {
        charged += sim.chargedKwh;
        delivered += sim.deliveredKwh;
        sim.usage.quarters.forEach((quarter, k) => {
          const original = days[i]!.quarters[k]!;
          net +=
            quarter!.importKwh - quarter!.exportKwh - (original.importKwh - original.exportKwh);
        });
      });
      expect(net, id).toBeCloseTo(charged - delivered);
      expect(delivered, id).toBeLessThanOrEqual(charged * lossy.eta * lossy.eta + 1e-6);
    }
  });
});
