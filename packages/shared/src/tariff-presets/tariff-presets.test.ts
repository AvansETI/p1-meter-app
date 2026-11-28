import { describe, expect, it } from 'vitest';
import { gridPresets, nationalValues, presetTable, presetYears, supplierPresets } from '.';

describe('tariff preset table', () => {
  it('has unique ids', () => {
    const ids = [...presetTable.suppliers, ...presetTable.grids].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has national values for every preset year', () => {
    for (const { year } of presetTable.suppliers) expect(nationalValues(year)).toBeDefined();
  });

  it('sorts by name and filters by year', () => {
    expect(gridPresets(2026).map((g) => g.operator)).toEqual([
      'Coteq',
      'Enexis',
      'Liander',
      'Stedin',
    ]);
    expect(supplierPresets(2025)).toEqual([]);
    expect(supplierPresets().map((s) => s.id)).toContain('tibber-2026');
  });

  it('prices a larger connection higher', () => {
    for (const grid of presetTable.grids) {
      const by = Object.fromEntries(grid.electricity.map((e) => [e.connection, e.perDay]));
      expect(by['3x35A']).toBeGreaterThan(by['3x25A']!);
    }
  });
});

it('lists the years with presets', () => {
  expect(presetYears()).toEqual([2026, 2027]);
  expect(gridPresets(2027).map((g) => g.operator)).toEqual(['Liander', 'Westland']);
});

describe('createPresets', () => {
  it('works over a custom table', async () => {
    const { createPresets, presetTable } = await import('./index');
    const custom = createPresets({ national: [], suppliers: [], grids: [presetTable.grids[0]!] });
    expect(custom.gridPresets()).toHaveLength(1);
    expect(custom.supplierPresets()).toEqual([]);
    expect(custom.nationalValues(2026)).toBeUndefined();
    expect(custom.presetYears()).toEqual([presetTable.grids[0]!.year]);
  });
});

describe('supplier gas fee', () => {
  it('needs a gas markup', async () => {
    const { SupplierPresetSchema, presetTable } = await import('./index');
    const base = presetTable.suppliers.find((s) => s.markupPerM3 !== undefined)!;
    expect(SupplierPresetSchema.safeParse(base).success).toBe(true);
    const noGas: Partial<typeof base> = { ...base };
    delete noGas.markupPerM3;
    expect(SupplierPresetSchema.safeParse(noGas).success).toBe(false);
    expect(
      SupplierPresetSchema.safeParse({ ...noGas, supplierGasPerMonth: undefined }).success,
    ).toBe(true);
  });
});

describe('negative export fee', () => {
  it('is allowed in a supplier preset (extra payment such as a solar bonus)', async () => {
    const { SupplierPresetSchema, presetTable } = await import('./index');
    const base = presetTable.suppliers[0]!;
    expect(SupplierPresetSchema.safeParse({ ...base, exportFeePerKwh: -0.01 }).success).toBe(true);
    expect(SupplierPresetSchema.safeParse({ ...base, exportFeePerKwh: -0.6 }).success).toBe(false);
  });
});
