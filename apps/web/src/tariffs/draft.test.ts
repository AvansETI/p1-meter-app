import {
  gridPresets,
  nationalValues,
  presetTable,
  supplierPresets,
  type TariffPeriod,
} from '@p1/shared';
import { describe, expect, it } from 'vitest';
import {
  applyGridPreset,
  applySupplierPreset,
  emptyDraft,
  fromDraft,
  parseAmount,
  sectionSummary,
  summary,
  toDraft,
} from './draft';

const period: TariffPeriod = {
  validFrom: '2026-01-01',
  name: 'Vattenfall vast',
  electricity: { type: 'double', normalPerKwh: 0.32, offPeakPerKwh: 0.28 },
  export: { compensationPerKwh: 0.05, feePerKwh: 0 },
  gas: { type: 'fixed', perM3: 1.42 },
  fixed: { supplierPerMonth: 7.5, gridPerMonth: 41 },
  taxReductionPerYear: 631.39,
};

describe('parseAmount', () => {
  it.each([
    ['0,30', 0.3],
    ['0.30', 0.3],
    [' 1 234,5 ', 1234.5],
    ['-0,02', -0.02],
    ['', Number.NaN],
    ['abc', Number.NaN],
  ])('%j → %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });
});

describe('draft conversion', () => {
  it('round-trips a period through the form', () => {
    const result = fromDraft(toDraft(period));
    expect(result).toEqual({ ok: true, period });
  });

  it('leaves out an empty name and rejects one that is too long', () => {
    const result = fromDraft({ ...toDraft(period), name: '  ' });
    expect(result.ok && result.period).not.toHaveProperty('name');
    expect(fromDraft({ ...toDraft(period), name: 'x'.repeat(41) })).toEqual({
      ok: false,
      fields: ['name'],
    });
  });

  it('shows amounts with a decimal comma', () => {
    expect(toDraft(period).normalPerKwh).toBe('0,32');
  });

  it('reports the fields that are missing or wrong', () => {
    const draft = { ...emptyDraft('2026-01-01', true), perKwh: '0,30' };
    const result = fromDraft(draft);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields.sort()).toEqual(
        ['grid', 'perM3', 'supplierPerMonth', 'taxReductionPerYear'].sort(),
      );
    }
  });

  it('builds a dynamic contract with VAT for gas mapped to its own field', () => {
    const draft = {
      ...emptyDraft('2026-01-01', true),
      electricityType: 'dynamic' as const,
      markupPerKwh: '0,02',
      energyTaxPerKwh: '0,1',
      gasType: 'dynamic' as const,
      markupPerM3: '0,05',
      energyTaxPerM3: '0,6',
      gasVatPercent: '200',
      supplierPerMonth: '6',
      grid: '40',
      taxReductionPerYear: '630',
    };
    const result = fromDraft(draft);
    expect(result).toEqual({ ok: false, fields: ['gasVatPercent'] });
  });

  it('keeps fixed costs as entered: excl. VAT and grid costs per day (#88)', () => {
    const invoice: TariffPeriod = {
      ...period,
      fixed: { supplierPerMonth: 4.95, gridPerDay: 1.08, exclVat: true },
      taxReductionPerYear: 519.8,
    };
    const draft = toDraft(invoice);
    expect(draft).toMatchObject({ grid: '1,08', gridUnit: 'day', fixedExclVat: true });
    expect(fromDraft(draft)).toEqual({ ok: true, period: invoice });
    expect(fromDraft({ ...draft, gridUnit: 'month', fixedExclVat: false })).toMatchObject({
      period: { fixed: { supplierPerMonth: 4.95, gridPerMonth: 1.08 } },
    });
  });

  describe('dynamic export (#88)', () => {
    const dynamic: TariffPeriod = {
      ...period,
      electricity: {
        type: 'dynamic',
        markupPerKwh: 0.0205,
        energyTaxPerKwh: 0.0916,
        vatPercent: 21,
      },
      export: { compensationPerKwh: 0, feePerKwh: 0.0205, refundMarkupOnExport: true },
    };

    it('round-trips the selling fee and the refunded markup', () => {
      expect(fromDraft(toDraft(dynamic))).toEqual({ ok: true, period: dynamic });
    });

    it('ignores a hidden, invalid feed-in compensation', () => {
      const draft = { ...toDraft(dynamic), compensationPerKwh: '' };
      expect(fromDraft(draft)).toEqual({ ok: true, period: dynamic });
    });

    it('drops the refund switch for single and double tariffs', () => {
      const draft = { ...toDraft(period), refundMarkupOnExport: true };
      expect(fromDraft(draft)).toEqual({ ok: true, period });
    });

    it.each([
      [0, { feePerKwh: '0', refundMarkupOnExport: false, dynamicMarkupPerKwh: '' }],
      [0.0205, { feePerKwh: '0', refundMarkupOnExport: true, dynamicMarkupPerKwh: '' }],
      [-0.03, { feePerKwh: '0,03', refundMarkupOnExport: false, dynamicMarkupPerKwh: '' }],
      [0.01, { feePerKwh: '0', refundMarkupOnExport: false, dynamicMarkupPerKwh: '0,01' }],
    ])('converts a legacy export markup of %s', (legacy, expected) => {
      const old: TariffPeriod = {
        ...dynamic,
        export: { compensationPerKwh: 0, feePerKwh: 0, dynamicMarkupPerKwh: legacy },
      };
      expect(toDraft(old)).toMatchObject(expected);
    });

    it('keeps an unconverted legacy markup until it is removed', () => {
      const old: TariffPeriod = {
        ...dynamic,
        export: { compensationPerKwh: 0, feePerKwh: 0, dynamicMarkupPerKwh: 0.01 },
      };
      const draft = toDraft(old);
      expect(fromDraft(draft)).toEqual({ ok: true, period: old });
      expect(fromDraft({ ...draft, dynamicMarkupPerKwh: '' })).toMatchObject({
        period: { export: { compensationPerKwh: 0, feePerKwh: 0 } },
      });
    });
  });

  it('summarises a period', () => {
    expect(summary(period)).toBe('Dubbel tarief · € 0,32 / € 0,28');
  });
});

describe('presets', () => {
  const national = nationalValues(2026)!;
  const tibber = supplierPresets(2026)[0]!;
  const liander = gridPresets(2026).find((g) => g.operator === 'Liander')!;
  const base = { ...emptyDraft('2026-06-01', true), electricityType: 'dynamic' as const };

  it('fills the supplier fields and dynamic gas', () => {
    const d = applySupplierPreset(base, tibber, national, { hasGas: true });
    expect(d).toMatchObject({
      name: 'Tibber 2026',
      markupPerKwh: '0,0149',
      energyTaxPerKwh: '0,0916',
      feePerKwh: '0,0149',
      refundMarkupOnExport: true,
      supplierPerMonth: '5,78',
      taxReductionPerYear: '519,8',
      gasType: 'dynamic',
      markupPerM3: '0,073',
      energyTaxPerM3: '0,6007',
      fixedExclVat: true,
    });
  });

  it('skips gas without a gas contract', () => {
    const d = applySupplierPreset({ ...base, gasType: 'none' }, tibber, national, {
      hasGas: false,
    });
    expect(d.gasType).toBe('none');
    expect(d.markupPerM3).toBe('');
  });

  it('adds the gas part of the grid only with an SJV band', () => {
    const e = applyGridPreset(base, liander, { connection: '3x25A', hasGas: true });
    expect(e).toMatchObject({ grid: '1,0824', gridUnit: 'day', fixedExclVat: true });
    const g = applyGridPreset(base, liander, {
      connection: '3x25A',
      sjv: '500-4000',
      hasGas: true,
    });
    expect(g).toMatchObject({ grid: '1,0824', gridGas: '0,6037' });
    expect(
      applyGridPreset(base, liander, { connection: '3x25A', sjv: '500-4000', hasGas: false }).grid,
    ).toBe('1,0824');
  });

  it('converts untouched fixed amounts when switching to excl. VAT, once', () => {
    const typed = { ...base, supplierPerMonth: '5,99', taxReductionPerYear: '628,96' };
    const d = applyGridPreset(typed, liander, { connection: '3x25A', hasGas: false });
    expect(d.supplierPerMonth).toBe('4,95');
    expect(d.taxReductionPerYear).toBe('519,8');
    const again = applyGridPreset(d, liander, { connection: '3x35A', hasGas: false });
    expect(again.supplierPerMonth).toBe('4,95');
  });

  it('produces a valid period for every shipped preset', () => {
    for (const s of presetTable.suppliers) {
      const d = applySupplierPreset(base, s, nationalValues(s.year)!, { hasGas: true });
      for (const g of presetTable.grids.filter((x) => x.year === s.year)) {
        for (const e of g.electricity) {
          const withGrid = applyGridPreset(d, g, {
            connection: e.connection,
            sjv: g.gas?.[0]?.sjv,
            hasGas: true,
          });
          expect(fromDraft({ ...withGrid, validFrom: `${s.year}-01-01` }).ok).toBe(true);
        }
      }
    }
  });
});

describe('sectionSummary', () => {
  const t = (key: string, o?: Record<string, unknown>) =>
    o ? `${key}:${Object.values(o).join(',')}` : key;
  const dyn = {
    ...emptyDraft('2026-06-01', true),
    electricityType: 'dynamic' as const,
    markupPerKwh: '0,0205',
    energyTaxPerKwh: '0,0916',
  };

  it('summarises electricity per type, with dashes for empty values', () => {
    expect(sectionSummary(dyn, 'electricity', t)).toBe(
      'tariffs.types.dynamic · tariffs.summary.markup:2,05 ct · tariffs.summary.tax:9,16 ct',
    );
    expect(sectionSummary(emptyDraft('2026-06-01', false), 'electricity', t)).toBe(
      'tariffs.types.single · —',
    );
  });

  it('summarises export, gas and fixed costs', () => {
    expect(
      sectionSummary({ ...dyn, refundMarkupOnExport: true, feePerKwh: '0' }, 'export', t),
    ).toBe('tariffs.summary.fee:0 ct · tariffs.summary.refund');
    expect(sectionSummary({ ...dyn, gasType: 'fixed', perM3: '1,2' }, 'gas', t)).toBe(
      'tariffs.gasTypes.fixed · € 1,2/m³',
    );
    expect(
      sectionSummary(
        {
          ...dyn,
          supplierPerMonth: '4,95',
          grid: '1,08',
          gridUnit: 'day',
          taxReductionPerYear: '519,8',
        },
        'fixed',
        t,
      ),
    ).toBe('€ 4,95/mnd · tariffs.summary.grid:€ 1,08/dag · −€ 519,8/tariffs.summary.year');
  });
});
