import { grids2026, gridsCoteq2026, national2026, suppliers2026 } from './2026';
import { grids2027 } from './2027';
import {
  PresetTableSchema,
  type GridPreset,
  type NationalValues,
  type PresetTable,
  type SupplierPreset,
} from './types';

export * from './types';

// A new year is a new module plus one line here.
export const presetTable: PresetTable = PresetTableSchema.parse({
  national: [...national2026],
  suppliers: [...suppliers2026],
  grids: [...grids2026, ...gridsCoteq2026, ...grids2027],
});

/** Lookup functions over any preset table (the bundled one, or one served by the API). */
export function createPresets(table: PresetTable) {
  const supplierPresets = (year?: number): SupplierPreset[] =>
    table.suppliers
      .filter((p) => year === undefined || p.year === year)
      .sort((a, b) => a.supplier.localeCompare(b.supplier));
  const gridPresets = (year?: number): GridPreset[] =>
    table.grids
      .filter((p) => year === undefined || p.year === year)
      .sort((a, b) => a.operator.localeCompare(b.operator));
  const nationalValues = (year: number): NationalValues | undefined =>
    table.national.find((n) => n.year === year);
  /** Years that have at least one preset, ascending. */
  const presetYears = (): number[] =>
    [...new Set([...table.suppliers, ...table.grids].map((p) => p.year))].sort();
  return { presetYears, supplierPresets, gridPresets, nationalValues };
}

export const { presetYears, supplierPresets, gridPresets, nationalValues } =
  createPresets(presetTable);
