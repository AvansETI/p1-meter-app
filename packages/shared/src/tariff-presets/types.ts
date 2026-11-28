import { z } from 'zod';

const ReferenceSchema = z.object({
  /** Date (ISO) the values were checked against the source. */
  date: z.iso.date(),
  /** Page the values were taken from. */
  url: z.url().startsWith('https://'),
});
export type Reference = z.infer<typeof ReferenceSchema>;

/** National values per year, all amounts excl. VAT. */
export const NationalValuesSchema = z.object({
  year: z.number().int(),
  electricityEnergyTaxPerKwh: z.number().positive().max(1),
  gasEnergyTaxPerM3: z.number().positive().max(2),
  vatPercent: z.number().min(0).max(100),
  taxReductionPerYear: z.number().positive().max(2000),
  reference: ReferenceSchema,
});
export type NationalValues = z.infer<typeof NationalValuesSchema>;

/** A dynamic supplier's contract terms, all amounts excl. VAT. */
export const SupplierPresetSchema = z
  .object({
    id: z.string().min(1),
    supplier: z.string().min(1),
    year: z.number().int(),
    /** Fills the period name, e.g. "Tibber 2026". */
    name: z.string().min(1),
    markupPerKwh: z.number().min(0).max(0.5),
    /** Absent: the supplier has no dynamic gas. */
    markupPerM3: z.number().min(0).max(1).optional(),
    supplierPerMonth: z.number().min(0).max(50),
    /** The supplier's gas fee per month; only together with `markupPerM3` (#95). */
    supplierGasPerMonth: z.number().min(0).max(50).optional(),
    exportFeePerKwh: z.number().min(-0.5).max(0.5),
    refundMarkupOnExport: z.boolean(),
    reference: ReferenceSchema,
  })
  .refine((p) => p.supplierGasPerMonth === undefined || p.markupPerM3 !== undefined, {
    message: 'needs markupPerM3',
    path: ['supplierGasPerMonth'],
  });
export type SupplierPreset = z.infer<typeof SupplierPresetSchema>;

export const GAS_SJV_BANDS = ['<500', '500-4000', '>4000'] as const;
export type GasSjv = (typeof GAS_SJV_BANDS)[number];

/** Grid operator costs per day, excl. VAT, including meter rent. */
export const GridPresetSchema = z.object({
  id: z.string().min(1),
  operator: z.string().min(1),
  year: z.number().int(),
  electricity: z
    .array(z.object({ connection: z.string().min(1), perDay: z.number().positive().max(20) }))
    .min(1),
  /** Absent: no gas tariffs known for this operator. */
  gas: z
    .array(z.object({ sjv: z.enum(GAS_SJV_BANDS), perDay: z.number().positive().max(10) }))
    .optional(),
  reference: ReferenceSchema,
});
export type GridPreset = z.infer<typeof GridPresetSchema>;

export const PresetTableSchema = z.object({
  national: z.array(NationalValuesSchema),
  suppliers: z.array(SupplierPresetSchema),
  grids: z.array(GridPresetSchema),
});
export type PresetTable = z.infer<typeof PresetTableSchema>;
