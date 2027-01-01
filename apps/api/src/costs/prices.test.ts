import type { Capabilities, TariffPeriod } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import type { PriceReader } from '../prices/store';
import { priceBuckets, priceSeries, quarterPrice } from './prices';

const both = { hasExport: true, hasGas: true };
const capabilities = both as Capabilities;
const fixed = (extra: Partial<TariffPeriod> = {}): TariffPeriod => ({
  validFrom: '2026-01-01',
  electricity: { type: 'double', normalPerKwh: 0.3, offPeakPerKwh: 0.25 },
  export: { compensationPerKwh: 0.05, feePerKwh: 0.01 },
  gas: { type: 'fixed', perM3: 1.3 },
  fixed: { supplierPerMonth: 5, gridPerMonth: 30 },
  taxReductionPerYear: 600,
  ...extra,
});
const dynamic = fixed({
  electricity: { type: 'dynamic', markupPerKwh: 0.02, energyTaxPerKwh: 0.1, vatPercent: 21 },
  gas: { type: 'dynamic', markupPerM3: 0.1, energyTaxPerM3: 0.6, vatPercent: 21 },
});

// Monday 4 January 2027, 12:00 and 02:00 local.
const NOON = Date.parse('2027-01-04T11:00:00Z');
const NIGHT = Date.parse('2027-01-04T01:00:00Z');

describe('quarterPrice', () => {
  it('follows the double tariff and pays the compensation from 2027', () => {
    expect(quarterPrice(fixed(), NOON, undefined, undefined, both)).toEqual({
      buy: 0.3,
      sell: 0.04,
      gas: 1.3,
    });
    expect(quarterPrice(fixed(), NIGHT, undefined, undefined, both).buy).toBe(0.25);
  });

  it('values feed-in at the purchase price under net metering', () => {
    const in2026 = Date.parse('2026-12-31T11:00:00Z');
    expect(quarterPrice(fixed(), in2026, undefined, undefined, both).sell).toBe(0.29);
  });

  it('builds a dynamic price from the market price', () => {
    expect(quarterPrice(dynamic, NOON, 0.08, 0.4, both)).toEqual({
      buy: 0.242,
      sell: 0.0679,
      gas: 1.331,
    });
  });

  it('leaves out unknown market prices and what the household does not have', () => {
    expect(quarterPrice(dynamic, NOON, undefined, undefined, both)).toEqual({
      buy: null,
      sell: null,
      gas: null,
    });
    const none = { hasExport: false, hasGas: false };
    expect(quarterPrice(fixed(), NOON, undefined, undefined, none)).toMatchObject({
      sell: null,
      gas: null,
    });
  });
});

describe('priceSeries', () => {
  const reader: PriceReader = {
    electricityPrices: () => Promise.resolve(new Map([[NOON, 0.08]])),
    gasPrices: () =>
      Promise.resolve(
        new Map([
          [NIGHT, 0.3],
          [NOON, 0.5],
        ]),
      ),
  };

  it('is empty without tariffs', async () => {
    expect(await priceSeries(reader, [], capabilities, undefined, NOON)).toEqual({ points: [] });
  });

  it('covers the last 24 hours and closes at now', async () => {
    const { points } = await priceSeries(reader, [fixed()], capabilities, undefined, NOON + 60_000);
    expect(points[0]!.t).toBe('2027-01-03T11:01:00.000Z');
    expect(points.at(-1)!.t).toBe('2027-01-04T11:01:00.000Z');
    expect(points).toHaveLength(98);
  });

  it('covers a local day with the mean gas day price and gaps without market price', async () => {
    const day = { year: 2027, month: 1, day: 4 };
    const { points } = await priceSeries(reader, [dynamic], capabilities, day);
    expect(points).toHaveLength(97);
    expect(points[0]).toMatchObject({ t: '2027-01-03T23:00:00.000Z', buy: null, gas: 1.331 });
    expect(points[48]).toMatchObject({ t: '2027-01-04T11:00:00.000Z', buy: 0.242 });
  });

  it('has gaps before the first tariff period', async () => {
    const later = fixed({ validFrom: '2027-01-04' });
    const { points } = await priceSeries(reader, [later], capabilities, undefined, NOON);
    expect(points[0]!.buy).toBeNull();
    expect(points.at(-1)!.buy).toBe(0.3);
  });
});

describe('priceBuckets', () => {
  const HOUR = 3_600_000;
  // Monday 4 January 2027, local midnight.
  const MIDNIGHT = Date.parse('2027-01-03T23:00:00Z');
  const reader: PriceReader = {
    electricityPrices: () =>
      Promise.resolve(
        new Map([
          [NOON, 0.08],
          [NOON + HOUR / 4, 0.12],
        ]),
      ),
    gasPrices: () => Promise.resolve(new Map([[NOON, 0.4]])),
  };

  it('takes the mean over the time of a bucket', async () => {
    const { buckets } = await priceBuckets(
      undefined,
      [fixed()],
      capabilities,
      [MIDNIGHT],
      MIDNIGHT + 24 * HOUR,
      MIDNIGHT + 48 * HOUR,
    );
    // Double tariff on a weekday: 16 hours at 0.30 and 8 at 0.25.
    expect(buckets[0]).toMatchObject({ buy: 0.28333, gas: 1.3 });
  });

  it('uses the known quarters up to now and leaves a gap otherwise', async () => {
    const { buckets } = await priceBuckets(
      reader,
      [dynamic],
      capabilities,
      [NOON - HOUR, NOON, NOON + HOUR],
      NOON + 2 * HOUR,
      NOON + HOUR / 2,
    );
    expect(buckets.map((b) => b.buy)).toEqual([null, 0.2662, null]);
    expect(buckets[1]!.gas).toBe(1.331);
    expect(buckets[2]!.gas).toBeNull();
  });

  it('is empty without tariffs', async () => {
    const result = await priceBuckets(reader, [], capabilities, [MIDNIGHT], NOON, NOON);
    expect(result).toEqual({ buckets: [] });
  });
});
