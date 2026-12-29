import {
  SolarSettingsSchema,
  type Capabilities,
  type PlainDate,
  type TariffPeriod,
} from '@p1/shared';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { BatteryService } from '../battery/service';
import type { DayUsage } from '../costs/engine';
import { BatteryRepository } from '../db/battery';
import { migrate } from '../db/database';
import { SolarRepository } from '../db/solar';
import { TariffRepository } from '../db/tariffs';
import { zonedToUtc } from '../time';
import { NoSettings, SolarService } from './service';

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS: Capabilities = { hasGas: false, hasExport: true, hasLogs: false, lastSeen: '' };
const NOW = Date.UTC(2026, 11, 23, 11, 0);
const HOUR = 3_600_000;
const single: TariffPeriod = {
  validFrom: '2020-01-01',
  electricity: { type: 'single', perKwh: 0.3 },
  export: { compensationPerKwh: 0.05, feePerKwh: 0 },
  fixed: { supplierPerMonth: 10, gridPerMonth: 40 },
  taxReductionPerYear: 100,
};

/** Every day: 1 kWh used at noon and at 20:00, nothing exported. */
const dayOf = (date: PlainDate): DayUsage => ({
  date,
  estimated: false,
  quarters: [12, 20].map((hour) => ({
    start: zonedToUtc(date, hour).getTime(),
    importKwh: 1,
    exportKwh: 0,
    price: 0.1,
  })),
});

function setup(options: { radiation?: Map<number, number>; station?: number } = {}) {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const tariffs = new TariffRepository(db);
  const solar = new SolarRepository(db);
  const usage = (_s: string, _c: Capabilities, days: PlainDate[]) =>
    Promise.resolve(days.map(dayOf));
  const firstPoint = () => Promise.resolve(new Date('2026-01-01T00:30:00Z'));
  const battery = new BatteryService(
    { firstPoint },
    { usage: vi.fn(usage) },
    tariffs,
    new BatteryRepository(db),
  );
  const hours = vi.fn(() => Promise.resolve(options.radiation ?? new Map<number, number>()));
  const service = new SolarService(battery, tariffs, solar, {
    stationOf: (_signature, picked) => picked ?? options.station,
    hours,
  });
  const save = (extra: Record<string, unknown> = {}) =>
    solar.save(
      SIG,
      SolarSettingsSchema.parse({
        panels: 10,
        wattPeakPerPanel: 400,
        azimuthDegrees: 180,
        tiltDegrees: 35,
        shadingPercent: 0,
        yieldSource: 'station',
        priceEur: 5000,
        ...extra,
      }),
      solar.get(SIG).version,
    );
  tariffs.save(SIG, { own: { periods: [single] } }, tariffs.get(SIG).version);
  return { service, save, hours, tariffs };
}

const yearRow = async (service: SolarService) => {
  const result = await service.simulation(SIG, CAPS, {}, NOW);
  const own = result.profiles[0]!.scenarios[0]!.options[0]!;
  return { result, own, year: own.years[0]! };
};

describe('SolarService', () => {
  it('needs saved settings', async () => {
    const { service } = setup();
    await expect(service.simulation(SIG, CAPS, {}, NOW)).rejects.toBeInstanceOf(NoSettings);
  });

  it('reports days before the first tariff period instead of dropping them (#154)', async () => {
    const { service, save, tariffs } = setup();
    save();
    tariffs.save(
      SIG,
      { own: { periods: [{ ...single, validFrom: '2026-03-01' }] } },
      tariffs.get(SIG).version,
    );
    const result = await service.simulation(SIG, CAPS, {}, NOW);
    const early = result.basis.skippedDays;
    expect(early.length).toBe(59);
    expect(early.every((d) => d.reason === 'no-tariff' && d.day < '2026-03-01')).toBe(true);
  });

  it('uses the standard profile without a station and says why', async () => {
    const { service, save, hours } = setup();
    save();
    const { result, year, own } = await yearRow(service);
    expect(result.basis.yield).toEqual({ kind: 'standard', reason: 'no-station' });
    expect(hours).not.toHaveBeenCalled();
    expect(year.productionKwh).toBeGreaterThan(0);
    // The house uses all of it at noon (1 kWh a quarter is more than the panels make): nothing is fed in.
    expect(year.selfConsumptionKwh).toBeCloseTo(year.productionKwh, 6);
    expect(year.feedInKwh).toBeCloseTo(0, 6);
    // Each kWh produced replaces a kWh bought at 0.30.
    expect(year.yieldEur).toBeCloseTo(year.productionKwh * 0.3, 4);
    expect(own.payback.state).toBe('years');
  });

  it('says the standard profile was chosen', async () => {
    const { service, save } = setup({ station: 260 });
    save({ yieldSource: 'standard' });
    expect((await service.simulation(SIG, CAPS, {}, NOW)).basis.yield).toEqual({
      kind: 'standard',
      reason: 'chosen',
    });
  });

  it('falls back to the standard profile when the station has no radiation', async () => {
    const { service, save } = setup({ station: 260 });
    save();
    expect((await service.simulation(SIG, CAPS, {}, NOW)).basis.yield).toEqual({
      kind: 'standard',
      reason: 'no-radiation',
    });
  });

  it('uses measured radiation of the station, and the standard profile for hours without', async () => {
    const radiation = new Map<number, number>();
    // Measured every hour of the first half of the year; none afterwards.
    for (let t = Date.UTC(2025, 11, 31); t < Date.UTC(2026, 6, 1); t += HOUR) radiation.set(t, 150);
    const { service, save } = setup({ station: 260, radiation });
    save();
    const { result, year } = await yearRow(service);
    const basis = result.basis.yield;
    expect(basis.kind).toBe('station');
    if (basis.kind === 'station') {
      expect(basis.station).toBe(260);
      expect(basis.standardShare).toBeGreaterThan(0.2);
      expect(basis.standardShare).toBeLessThan(0.8);
    }
    expect(year.productionKwh).toBeGreaterThan(0);
  });

  it('prefers the station picked by hand over the postcode region', async () => {
    const radiation = new Map<number, number>();
    for (let t = Date.UTC(2025, 11, 31); t < Date.UTC(2027, 0, 1); t += HOUR) radiation.set(t, 150);
    const { service, save, hours } = setup({ station: 260, radiation });
    save();
    const result = await service.simulation(SIG, CAPS, { station: 380 }, NOW);
    expect(result.basis.yield).toMatchObject({ kind: 'station', station: 380 });
    expect(hours).toHaveBeenCalledWith(380, expect.any(Date), expect.any(Date));
  });

  it('scales with panels and shading', async () => {
    const small = setup();
    small.save({ panels: 5 });
    const big = setup();
    big.save({ panels: 10, shadingPercent: 50 });
    const a = (await yearRow(small.service)).year.productionKwh;
    const b = (await yearRow(big.service)).year.productionKwh;
    expect(b).toBeCloseTo(a, 6);
  });

  it('feeds in what the house does not use', async () => {
    // 100 panels make far more than the 1 kWh a quarter the house uses at noon.
    const { service, save } = setup();
    save({ panels: 200, wattPeakPerPanel: 1000 });
    const { year } = await yearRow(service);
    expect(year.feedInKwh).toBeGreaterThan(0);
    expect(year.selfConsumptionKwh + year.feedInKwh).toBeCloseTo(year.productionKwh, 6);
    expect(year.importAfterKwh).toBeLessThan(365 * 2);
  });

  describe('with a battery', () => {
    const battery = {
      capacityKwh: 10,
      purchaseEur: 4000,
      roundTripEfficiencyPercent: 90,
      maxChargeW: 20000,
      maxDischargeW: 20000,
    };
    const optionsOf = async (service: SolarService) =>
      (await service.simulation(SIG, CAPS, {}, NOW)).profiles[0]!.scenarios[0]!.options;

    it('adds one option per strategy next to the panels alone', async () => {
      const { service, save } = setup();
      save({ panels: 40, battery });
      const options = await optionsOf(service);
      expect(options.map((o) => o.id)).toEqual([
        'panels',
        'self',
        'trade',
        'self-cheap',
        'self-price',
      ]);
      expect(options[0]!.years[0]!.batteryLossKwh).toBe(0);
    });

    it('stores surplus for the evening: less feed-in and import, a loss, and the price of both in the payback', async () => {
      const { service, save } = setup();
      save({ panels: 40, battery });
      const [panels, self] = await optionsOf(service);
      const a = panels!.years[0]!;
      const b = self!.years[0]!;
      expect(a.feedInKwh).toBeGreaterThan(0);
      expect(b.feedInKwh).toBeLessThan(a.feedInKwh);
      expect(b.importAfterKwh).toBeLessThan(a.importAfterKwh);
      expect(b.productionKwh).toBeCloseTo(a.productionKwh, 6);
      // What the battery stores counts as self-consumption.
      expect(b.selfConsumptionKwh).toBeGreaterThan(a.selfConsumptionKwh);
      expect(b.batteryLossKwh).toBeGreaterThan(0);
      // Payback: panels (5000) plus battery (4000) over the yield of that option.
      expect(self!.payback).toEqual({ state: 'years', years: 9000 / self!.last12!.yieldEur });
      expect(panels!.payback).toEqual({ state: 'years', years: 5000 / panels!.last12!.yieldEur });
    });

    it('has no strategy options without a battery in the settings', async () => {
      const { service, save } = setup();
      save({ panels: 40 });
      expect((await optionsOf(service)).map((o) => o.id)).toEqual(['panels']);
    });
  });
});
