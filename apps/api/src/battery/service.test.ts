import {
  BatterySettingsSchema,
  formatPlainDate,
  type Capabilities,
  type PlainDate,
  type TariffPeriod,
} from '@p1/shared';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { DayUsage } from '../costs/engine';
import { BatteryRepository } from '../db/battery';
import { migrate } from '../db/database';
import { TariffRepository } from '../db/tariffs';
import { zonedToUtc } from '../time';
import {
  BatteryService,
  InvalidRange,
  NoSettings,
  ProfileNotFound,
  withOverrides,
} from './service';

// Pure computation over a year of data: seconds on a busy machine, over the 5 s default (#157).
const CPU_HEAVY = 20_000;

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS: Capabilities = { hasGas: false, hasExport: true, hasLogs: false, lastSeen: '' };
const NOW = Date.UTC(2026, 11, 23, 11, 0);
const single: TariffPeriod = {
  validFrom: '2020-01-01',
  electricity: { type: 'single', perKwh: 0.3 },
  export: { compensationPerKwh: 0.05, feePerKwh: 0 },
  fixed: { supplierPerMonth: 10, gridPerMonth: 40 },
  taxReductionPerYear: 100,
};
const dynamic: TariffPeriod = {
  ...single,
  electricity: { type: 'dynamic', markupPerKwh: 0.02, energyTaxPerKwh: 0.1, vatPercent: 21 },
};

/** Surplus at noon, the same energy used in the evening, every day. */
const dayOf = (
  date: PlainDate,
  price: number | null = 0.1,
  byHour?: Record<number, number>,
): DayUsage => ({
  date,
  estimated: false,
  quarters: [12, 20].map((hour) => ({
    start: zonedToUtc(date, hour).getTime(),
    importKwh: hour === 20 ? 1 : 0,
    exportKwh: hour === 12 ? 1 : 0,
    ...(price !== null && { price: byHour?.[hour] ?? price }),
  })),
});

function setup(
  options: {
    first?: Date | null;
    price?: (day: string) => number | null;
    byHour?: Record<number, number>;
  } = {},
) {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const tariffs = new TariffRepository(db);
  const battery = new BatteryRepository(db);
  const usage = vi.fn((_s: string, _c: Capabilities, days: PlainDate[]) =>
    Promise.resolve(
      days.map((d) =>
        dayOf(d, options.price ? options.price(formatPlainDate(d)) : 0.1, options.byHour),
      ),
    ),
  );
  const firstPoint = vi.fn(() =>
    Promise.resolve(options.first === undefined ? new Date('2026-01-01T00:30:00Z') : options.first),
  );
  const service = new BatteryService({ firstPoint }, { usage }, tariffs, battery);
  const saveSettings = (extra: Record<string, unknown> = {}) =>
    battery.save(
      SIG,
      BatterySettingsSchema.parse({
        capacityKwh: 10,
        purchaseEur: 4000,
        roundTripEfficiencyPercent: 100,
        maxChargeW: 20000,
        maxDischargeW: 20000,
        ...extra,
      }),
      battery.get(SIG).version,
    );
  const saveTariffs = (own: TariffPeriod[], compare?: TariffPeriod[]) =>
    tariffs.save(
      SIG,
      { own: { periods: own }, ...(compare && { compare: { name: 'Dynamic', periods: compare } }) },
      tariffs.get(SIG).version,
    );
  return { service, usage, firstPoint, saveSettings, saveTariffs };
}

describe('BatteryService', () => {
  it('needs saved settings', async () => {
    const { service } = setup();
    await expect(service.simulation(SIG, CAPS, {}, NOW)).rejects.toBeInstanceOf(NoSettings);
  });

  it('runs from the first data to yesterday and reports payback per scenario', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    saveSettings();
    saveTariffs([single]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);

    expect(result.basis).toMatchObject({ from: '2026-01-01', to: '2026-12-22', skippedDays: [] });
    expect(result.warnings).toEqual(['no-dynamic-profile']);
    const [own] = result.profiles;
    expect(own!.profile).toBe('own');
    const [withNm, without] = own!.scenarios;
    expect(withNm!.netMetering).toBe(true);
    expect(without!.netMetering).toBe(false);

    // Without net metering each day: export 1 kWh lost at 0.05, import 1 kWh saved at 0.30.
    const self = without!.strategies[0]!;
    expect(self.id).toBe('self');
    expect(self.last12!.validDays).toBe(356);
    expect(self.last12!.yieldEur).toBeCloseTo(0.25 * 365);
    expect(self.payback).toMatchObject({ state: 'years' });
    expect((self.payback as { years: number }).years).toBeCloseTo(4000 / (0.25 * 365));
    expect(self.months).toHaveLength(12);
    // With net metering export and import cancel at the same price: no yield.
    expect(withNm!.strategies[0]!.payback).toEqual({ state: 'never' });
  });

  it('applies the export overrides to the scenario without net metering only', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    saveSettings({ scenario: { compensationPerKwh: 0.1 } });
    saveTariffs([single]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    const [withNm, without] = result.profiles[0]!.scenarios;
    expect(without!.strategies[0]!.last12!.yieldEur).toBeCloseTo(0.2 * 365);
    expect(withNm!.strategies[0]!.last12!.yieldEur).toBeCloseTo(0);
    expect(result.warnings).toContain('export-override');
  });

  it('adds the comparison profile and drops the dynamic hint', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    saveSettings();
    saveTariffs([single], [dynamic]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    expect(result.profiles.map((p) => p.profile)).toEqual(['own', 'compare']);
    expect(result.warnings).toEqual([]);
  });

  it('reports a profile without tariffs instead of failing', async () => {
    const { service, saveSettings } = setup();
    saveSettings();
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    expect(result.profiles).toEqual([
      { profile: 'own', dynamic: false, unknown: 'no-tariff', scenarios: [] },
    ]);
  });

  it('skips days without a price for everything and reports them', async () => {
    const { service, saveSettings, saveTariffs } = setup({
      price: (day) => (day === '2026-06-01' ? null : 0.1),
    });
    saveSettings();
    saveTariffs([dynamic]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    expect(result.basis.skippedDays).toEqual([{ day: '2026-06-01', reason: 'no-price' }]);
    expect(result.profiles[0]!.scenarios[1]!.strategies[0]!.last12!.validDays).toBe(355);
  });

  it('does not need market prices on a fixed tariff', async () => {
    const { service, saveSettings, saveTariffs } = setup({ price: () => null });
    saveSettings();
    saveTariffs([single]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    expect(result.basis.skippedDays).toEqual([]);
  });

  it('reports days before the first tariff period instead of dropping them', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    saveSettings();
    saveTariffs([{ ...single, validFrom: '2026-06-02' }]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    const early = result.basis.skippedDays.filter((d) => d.reason === 'no-tariff');
    expect(early.length).toBeGreaterThan(0);
    expect(early.every((d) => d.day < '2026-06-02')).toBe(true);
    expect(result.basis.skippedDays.some((d) => d.day >= '2026-06-02')).toBe(false);
  });

  it('returns all four strategies, and trading earns money on a dynamic contract', async () => {
    const { service, saveSettings, saveTariffs } = setup({ byHour: { 12: 0.05, 20: 0.5 } });
    saveSettings();
    saveTariffs([single], [dynamic]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    for (const profile of result.profiles) {
      for (const scenario of profile.scenarios) {
        expect(scenario.strategies.map((s) => s.id)).toEqual([
          'self',
          'trade',
          'self-cheap',
          'self-price',
        ]);
      }
    }
    const compare = result.profiles[1]!.scenarios[1]!;
    const trade = compare.strategies[1]!;
    expect(trade.last12!.yieldEur).toBeGreaterThan(0);
    expect(trade.payback).toMatchObject({ state: 'years' });
    // Price-aware self-consumption never does worse than plain self-consumption on a dynamic contract.
    const [self, , , price] = compare.strategies;
    expect(price!.last12!.yieldEur).toBeGreaterThanOrEqual(self!.last12!.yieldEur - 1e-6);
  });

  it('does not trade or buy cheap on a fixed tariff: cheap buying then equals self-consumption', async () => {
    const { service, saveSettings, saveTariffs } = setup({ byHour: { 12: 0.05, 20: 0.5 } });
    saveSettings();
    saveTariffs([single], [dynamic]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    const [self, trade, cheap, price] = result.profiles[0]!.scenarios[1]!.strategies;
    expect(trade!.last12!.yieldEur).toBeCloseTo(0);
    expect(price!.last12!.yieldEur).toBeCloseTo(self!.last12!.yieldEur);
    expect(cheap!.last12!.yieldEur).toBeCloseTo(self!.last12!.yieldEur);
    expect(cheap!.years).toEqual(self!.years);
    // The dynamic comparison profile does get the plan, with its own result.
    const dyn = result.profiles[1]!.scenarios[1]!.strategies;
    expect(dyn[1]!.last12!.yieldEur).toBeGreaterThan(0);
    // The sensitivity table follows the same rule.
    const grid = await service.sensitivity(
      SIG,
      CAPS,
      { strategy: 'trade', scenario: 'no-net-metering', profile: 'own' },
      NOW,
    );
    expect(grid.cells.every((c) => c.payback.state === 'never')).toBe(true);
  });

  it('gives an empty result without any data', async () => {
    const { service, saveSettings, saveTariffs } = setup({ first: null });
    saveSettings();
    saveTariffs([single]);
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    expect(result.profiles[0]).toEqual({ profile: 'own', dynamic: false, scenarios: [] });
  });

  it('validates the range', async () => {
    const { service, saveSettings } = setup();
    saveSettings();
    await expect(service.simulation(SIG, CAPS, { to: '2026-12-23' }, NOW)).rejects.toBeInstanceOf(
      InvalidRange,
    );
    await expect(
      service.simulation(SIG, CAPS, { from: '2026-05-02', to: '2026-05-01' }, NOW),
    ).rejects.toBeInstanceOf(InvalidRange);
  });

  it('caches until the settings or tariffs change, and shares concurrent runs', async () => {
    const { service, usage, saveSettings, saveTariffs } = setup();
    saveSettings();
    saveTariffs([single]);
    const [a, b] = await Promise.all([
      service.simulation(SIG, CAPS, {}, NOW),
      service.simulation(SIG, CAPS, {}, NOW),
    ]);
    expect(a).toBe(b);
    await service.simulation(SIG, CAPS, {}, NOW + 60_000);
    expect(usage).toHaveBeenCalledTimes(1);
    saveSettings({ capacityKwh: 5 });
    await service.simulation(SIG, CAPS, {}, NOW);
    expect(usage).toHaveBeenCalledTimes(2);
    await service.simulation(SIG, CAPS, {}, NOW + 3_600_000);
    expect(usage).toHaveBeenCalledTimes(3);
  });
});

describe('withOverrides', () => {
  it('changes the compensation for fixed tariffs only and the fee for all', () => {
    const [fixed, dyn] = withOverrides([single, dynamic], {
      compensationPerKwh: 0.2,
      feePerKwh: -0.01,
    });
    expect(fixed!.export).toMatchObject({ compensationPerKwh: 0.2, feePerKwh: -0.01 });
    expect(dyn!.export).toMatchObject({ compensationPerKwh: 0.05, feePerKwh: -0.01 });
    expect(withOverrides([single], undefined)[0]).toBe(single);
  });
});

describe('BatteryService.sensitivity', () => {
  const query = { strategy: 'self', scenario: 'no-net-metering', profile: 'own' } as const;

  it('needs saved settings and an existing profile', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    await expect(service.sensitivity(SIG, CAPS, query, NOW)).rejects.toBeInstanceOf(NoSettings);
    saveSettings();
    saveTariffs([single]);
    await expect(
      service.sensitivity(SIG, CAPS, { ...query, profile: 'compare' }, NOW),
    ).rejects.toBeInstanceOf(ProfileNotFound);
  });

  it('gives a grid of the own values plus the ladders, with the price scaled by capacity', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    saveSettings({ capacityKwh: 7, roundTripEfficiencyPercent: 87 });
    saveTariffs([single]);
    const result = await service.sensitivity(SIG, CAPS, query, NOW);
    expect(result.capacities).toEqual([2, 5, 7, 10, 15]);
    expect(result.efficiencies).toEqual([80, 85, 87, 90, 95]);
    expect(result.own).toEqual({ capacityKwh: 7, efficiencyPercent: 87 });
    expect(result.cells).toHaveLength(25);
    const cell = (capacityKwh: number, efficiencyPercent: number) =>
      result.cells.find(
        (c) => c.capacityKwh === capacityKwh && c.efficiencyPercent === efficiencyPercent,
      )!;
    expect(cell(7, 87).purchaseEur).toBeCloseTo(4000);
    expect(cell(5, 87).purchaseEur).toBeCloseTo((4000 / 7) * 5);
    expect(cell(15, 80).purchaseEur).toBeCloseTo((4000 / 7) * 15);
  });

  it('shows a lower yield and a longer payback for a lower efficiency', async () => {
    const { service, saveSettings, saveTariffs } = setup();
    saveSettings({ roundTripEfficiencyPercent: 100 });
    saveTariffs([single]);
    const result = await service.sensitivity(SIG, CAPS, query, NOW);
    const cell = (capacityKwh: number, efficiencyPercent: number) =>
      result.cells.find(
        (c) => c.capacityKwh === capacityKwh && c.efficiencyPercent === efficiencyPercent,
      )!;
    const best = cell(10, 100);
    const worse = cell(10, 80);
    expect(best.yieldEur).toBeCloseTo(0.25 * 365);
    expect(worse.yieldEur!).toBeLessThan(best.yieldEur!);
    const years = (c: ReturnType<typeof cell>) => (c.payback as { years: number }).years;
    expect(years(worse)).toBeGreaterThan(years(best));
    // 2 kWh nominal (1.8 usable) still covers the 1 kWh of every day: same yield, lower price.
    expect(cell(2, 100).yieldEur).toBeCloseTo(best.yieldEur!);
    expect(years(cell(2, 100))).toBeLessThan(years(best));
  });

  it(
    'uses the net metering scenario and the strategy asked for',
    async () => {
      const { service, saveSettings, saveTariffs } = setup();
      saveSettings({ roundTripEfficiencyPercent: 100 });
      saveTariffs([single]);
      const nm = await service.sensitivity(SIG, CAPS, { ...query, scenario: 'net-metering' }, NOW);
      expect(nm.cells.every((c) => c.payback.state === 'never')).toBe(true);
      const trade = await service.sensitivity(SIG, CAPS, { ...query, strategy: 'trade' }, NOW);
      expect(trade.strategy).toBe('trade');
      expect(trade.cells).toHaveLength(20);
    },
    CPU_HEAVY,
  );

  it('says not-enough-data without data, and when too few days are valid', async () => {
    const none = setup({ first: null });
    none.saveSettings();
    none.saveTariffs([single]);
    const empty = await none.service.sensitivity(SIG, CAPS, query, NOW);
    expect(empty.cells).toHaveLength(20);
    expect(
      empty.cells.every((c) => c.payback.state === 'not-enough-data' && c.yieldEur === null),
    ).toBe(true);

    const gaps = setup({ price: (day) => (day < '2026-11-01' ? null : 0.1) });
    gaps.saveSettings();
    gaps.saveTariffs([dynamic]);
    const sparse = await gaps.service.sensitivity(SIG, CAPS, query, NOW);
    expect(sparse.cells.every((c) => c.payback.state === 'not-enough-data')).toBe(true);
  });

  it(
    'caches per query and loads the usage once for all cells',
    async () => {
      const { service, usage, saveSettings, saveTariffs } = setup();
      saveSettings();
      saveTariffs([single]);
      const [a, b] = await Promise.all([
        service.sensitivity(SIG, CAPS, query, NOW),
        service.sensitivity(SIG, CAPS, query, NOW),
      ]);
      expect(a).toBe(b);
      expect(usage).toHaveBeenCalledTimes(1);
      await service.sensitivity(SIG, CAPS, { ...query, strategy: 'trade' }, NOW);
      expect(usage).toHaveBeenCalledTimes(2);
    },
    CPU_HEAVY,
  );
});
