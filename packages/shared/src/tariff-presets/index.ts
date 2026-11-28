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

/** Years that have at least one preset, ascending. */
export const presetYears = (): number[] =>
  [...new Set([...presetTable.suppliers, ...presetTable.grids].map((p) => p.year))].sort();

export const supplierPresets = (year?: number): SupplierPreset[] =>
  presetTable.suppliers
    .filter((p) => year === undefined || p.year === year)
    .sort((a, b) => a.supplier.localeCompare(b.supplier));

export const gridPresets = (year?: number): GridPreset[] =>
  presetTable.grids
    .filter((p) => year === undefined || p.year === year)
    .sort((a, b) => a.operator.localeCompare(b.operator));

export const nationalValues = (year: number): NationalValues | undefined =>
  presetTable.national.find((n) => n.year === year);
