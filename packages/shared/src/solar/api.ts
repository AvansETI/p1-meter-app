/** Request and response shapes of the solar panel simulation (design 2026-12-23-solar-panels §5, §6). */
import { z } from 'zod';
import { BATTERY_STRATEGIES, BatteryPaybackSchema, BatterySimulationQuerySchema } from '../battery';
import { STATION_CODES } from '../gas/stations';

/** Local dates, inclusive; default: first data up to yesterday (same as the battery). */
export const SolarSimulationQuerySchema = BatterySimulationQuerySchema.extend({
  /** Weather station picked by hand on this device; default: the postcode region of the household. */
  station: z.coerce
    .number()
    .int()
    .refine((code) => STATION_CODES.includes(code))
    .optional(),
});
export type SolarSimulationQuery = z.infer<typeof SolarSimulationQuerySchema>;

/** Totals over a month or a year; amounts in euros, electricity part only. */
export const SolarPeriodRowSchema = z.object({
  /** `YYYY-MM` for a month, `YYYY` for a year. */
  period: z.string(),
  /** Days that count (valid and priced). */
  days: z.number().int(),
  partial: z.boolean(),
  baselineEur: z.number(),
  withPanelsEur: z.number(),
  yieldEur: z.number(),
  productionKwh: z.number(),
  /** Production that was not fed in: used in the house (with a battery also what it stores). */
  selfConsumptionKwh: z.number(),
  /** Extra feed-in caused by the installation. */
  feedInKwh: z.number(),
  /** Grid import with the installation. */
  importAfterKwh: z.number(),
  /** Energy lost in the battery (charged minus delivered); 0 without a battery. */
  batteryLossKwh: z.number(),
});
export type SolarPeriodRow = z.infer<typeof SolarPeriodRowSchema>;

export const SolarOptionResultSchema = z.object({
  /** `panels` alone, or the panels combined with the battery strategy of that id. */
  id: z.enum(['panels', ...BATTERY_STRATEGIES]),
  months: z.array(SolarPeriodRowSchema),
  years: z.array(SolarPeriodRowSchema),
  /** Last 365 days, scaled up from the valid days; null without enough data. */
  last12: z
    .object({
      yieldEur: z.number(),
      productionKwh: z.number(),
      selfConsumptionKwh: z.number(),
      feedInKwh: z.number(),
      validDays: z.number().int(),
    })
    .nullable(),
  payback: BatteryPaybackSchema,
});
export type SolarOptionResult = z.infer<typeof SolarOptionResultSchema>;

export const SolarScenarioResultSchema = z.object({
  netMetering: z.boolean(),
  /** Electricity cost without installation over the last 365 days, scaled; null without data. */
  baselineLast12Eur: z.number().nullable(),
  options: z.array(SolarOptionResultSchema),
});
export type SolarScenarioResult = z.infer<typeof SolarScenarioResultSchema>;

export const SolarProfileResultSchema = z.object({
  profile: z.enum(['own', 'compare']),
  dynamic: z.boolean(),
  unknown: z.literal('no-tariff').optional(),
  scenarios: z.array(SolarScenarioResultSchema),
});
export type SolarProfileResult = z.infer<typeof SolarProfileResultSchema>;

/** Where the yield comes from; named on the page (design §3a). */
export const SolarYieldBasisSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('station'),
    station: z.number().int(),
    /** Share of the hours that had no measurement and used the standard profile. */
    standardShare: z.number(),
  }),
  z.object({
    kind: z.literal('standard'),
    /** Why the standard profile is used. */
    reason: z.enum(['chosen', 'no-station', 'no-radiation']),
  }),
]);
export type SolarYieldBasis = z.infer<typeof SolarYieldBasisSchema>;

export const SolarSimulationSchema = z.object({
  basis: z.object({
    from: z.string(),
    to: z.string(),
    skippedDays: z.array(
      z.object({ day: z.string(), reason: z.enum(['no-price', 'no-usage', 'no-tariff']) }),
    ),
    settingsVersion: z.number().int(),
    tariffVersion: z.number().int(),
    yield: SolarYieldBasisSchema,
    /** Yield of the chosen orientation relative to south at 35°, from the standard profile. */
    orientationFactor: z.number(),
  }),
  profiles: z.array(SolarProfileResultSchema),
});
export type SolarSimulation = z.infer<typeof SolarSimulationSchema>;
