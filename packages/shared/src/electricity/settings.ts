/** Electricity settings stored per signature (docs/design/2026-12-29-server-side-settings.md §4). */
import { z } from 'zod';

export const ElectricitySettingsSchema = z
  .object({
    /** Threshold for quarters above a power, kW. */
    thresholdKw: z.number().min(0.5).max(25).optional(),
  })
  .strict();
export type ElectricitySettings = z.infer<typeof ElectricitySettingsSchema>;

export const ElectricitySettingsResponseSchema = z.object({
  settings: ElectricitySettingsSchema.nullable(),
  updatedAt: z.string().nullable(),
});
export type ElectricitySettingsResponse = z.infer<typeof ElectricitySettingsResponseSchema>;
