import { describe, expect, it } from 'vitest';
import { TariffProfilesSchema, periodOn, type TariffPeriod } from './tariffs';

const period = (validFrom: string, perKwh = 0.3): TariffPeriod => ({
  validFrom,
  electricity: { type: 'single', perKwh },
  export: { compensationPerKwh: 0.05, feePerKwh: 0 },
  gas: { type: 'fixed', perM3: 1.4 },
  fixed: { supplierPerMonth: 7, gridPerMonth: 40 },
  taxReductionPerYear: 630,
});

describe('TariffProfilesSchema', () => {
  it('accepts all contract types and sorts periods by date', () => {
    const parsed = TariffProfilesSchema.parse({
      own: { periods: [period('2026-01-01'), period('2025-01-01')] },
      compare: {
        name: ' Dynamisch ',
        periods: [
          {
            ...period('2023-08-01'),
            electricity: {
              type: 'dynamic',
              markupPerKwh: 0.02,
              energyTaxPerKwh: 0.1,
              vatPercent: 21,
            },
            export: { compensationPerKwh: 0, feePerKwh: 0.01, dynamicMarkupPerKwh: -0.02 },
            gas: { type: 'dynamic', markupPerM3: 0.05, energyTaxPerM3: 0.6, vatPercent: 21 },
          },
        ],
      },
    });
    expect(parsed.own.periods.map((p) => p.validFrom)).toEqual(['2025-01-01', '2026-01-01']);
    expect(parsed.compare?.name).toBe('Dynamisch');
  });

  it.each([
    ['duplicate dates', { own: { periods: [period('2026-01-01'), period('2026-01-01')] } }],
    ['negative price', { own: { periods: [period('2026-01-01', -1)] } }],
    ['bad date', { own: { periods: [period('2026-1-1')] } }],
    ['empty compare name', { own: { periods: [] }, compare: { name: ' ', periods: [] } }],
    [
      'grid costs per day and per month',
      {
        own: {
          periods: [
            {
              ...period('2026-01-01'),
              fixed: { supplierPerMonth: 7, gridPerMonth: 40, gridPerDay: 1 },
            },
          ],
        },
      },
    ],
    [
      'no grid costs',
      { own: { periods: [{ ...period('2026-01-01'), fixed: { supplierPerMonth: 7 } }] } },
    ],
  ])('rejects %s', (_name, value) => {
    expect(TariffProfilesSchema.safeParse(value).success).toBe(false);
  });
});

it('accepts fixed costs excl. VAT with grid costs per day and a refunded markup (#88)', () => {
  const parsed = TariffProfilesSchema.parse({
    own: {
      periods: [
        {
          ...period('2026-01-01'),
          export: { compensationPerKwh: 0, feePerKwh: 0.0205, refundMarkupOnExport: true },
          fixed: { supplierPerMonth: 4.95, gridPerDay: 1.08, exclVat: true },
        },
      ],
    },
  });
  expect(parsed.own.periods[0]?.fixed).toEqual({
    supplierPerMonth: 4.95,
    gridPerDay: 1.08,
    exclVat: true,
  });
});

it('accepts separate gas grid costs in the same unit as electricity (#93)', () => {
  const parse = (fixed: object) =>
    TariffProfilesSchema.safeParse({
      own: { periods: [{ ...period('2026-01-01'), fixed: { supplierPerMonth: 5, ...fixed } }] },
    }).success;
  expect(parse({ gridPerDay: 1.08, gridGasPerDay: 0.6 })).toBe(true);
  expect(parse({ gridPerMonth: 30, gridGasPerMonth: 18 })).toBe(true);
  expect(parse({ gridPerDay: 1.08, gridGasPerMonth: 18 })).toBe(false);
  expect(parse({ gridPerMonth: 30, gridGasPerDay: 0.6 })).toBe(false);
});

describe('periodOn', () => {
  const list = [period('2025-01-01', 0.25), period('2026-01-01', 0.3)];
  it('returns the period valid on a date', () => {
    expect(periodOn(list, '2024-12-31')).toBeUndefined();
    expect(periodOn(list, '2025-06-01')?.electricity).toEqual({ type: 'single', perKwh: 0.25 });
    expect(periodOn(list, '2026-01-01')?.electricity).toEqual({ type: 'single', perKwh: 0.3 });
  });
});
