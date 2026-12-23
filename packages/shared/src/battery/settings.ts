import { z } from 'zod';

/** Defaults of the optional battery settings (docs/design/2026-12-23-home-battery.md §3). */
export const BATTERY_DEFAULTS = {
  depthOfDischargePercent: 90,
  roundTripEfficiencyPercent: 85,
  maxChargeW: 2000,
  maxDischargeW: 800,
} as const;

/** Export values for the simulated scenario without net metering; absent = use the tariffs. */
export const BatteryScenarioSchema = z
  .object({
    /** Feed-in compensation per kWh (fixed tariffs only). */
    compensationPerKwh: z.number().finite().min(0).max(1).optional(),
    /** Selling fee per kWh; negative is a bonus. */
    feePerKwh: z.number().finite().min(-1).max(1).optional(),
  })
  .strict();
export type BatteryScenario = z.infer<typeof BatteryScenarioSchema>;

export const BatterySettingsSchema = z
  .object({
    /** Nominal (rated) capacity in kWh. */
    capacityKwh: z.number().finite().min(0.5).max(100),
    /** Share of the nominal capacity that is used, in percent. */
    depthOfDischargePercent: z
      .number()
      .finite()
      .min(10)
      .max(100)
      .default(BATTERY_DEFAULTS.depthOfDischargePercent),
    purchaseEur: z.number().finite().min(0).max(100_000),
    roundTripEfficiencyPercent: z
      .number()
      .finite()
      .min(50)
      .max(100)
      .default(BATTERY_DEFAULTS.roundTripEfficiencyPercent),
    maxChargeW: z.number().finite().min(100).max(20_000).default(BATTERY_DEFAULTS.maxChargeW),
    maxDischargeW: z.number().finite().min(100).max(20_000).default(BATTERY_DEFAULTS.maxDischargeW),
    scenario: BatteryScenarioSchema.optional(),
  })
  .strict();
export type BatterySettings = z.infer<typeof BatterySettingsSchema>;

/** Usable capacity in kWh: nominal capacity × depth of discharge. */
export const usableCapacityKwh = (s: BatterySettings): number =>
  (s.capacityKwh * s.depthOfDischargePercent) / 100;

export const BatterySettingsResponseSchema = z.object({
  settings: BatterySettingsSchema.nullable(),
  version: z.number().int().min(0),
  updatedAt: z.string().nullable(),
});
export type BatterySettingsResponse = z.infer<typeof BatterySettingsResponseSchema>;
