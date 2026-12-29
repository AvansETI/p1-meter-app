/** Request and response shapes of the home battery simulation (design 2026-12-23 §6, §7). */
import { z } from 'zod';
import { parsePlainDate } from '../calendar';

export const BATTERY_STRATEGIES = ['self', 'trade', 'self-cheap', 'self-price'] as const;
export const BatteryStrategyIdSchema = z.enum(BATTERY_STRATEGIES);
export type BatteryStrategyId = z.infer<typeof BatteryStrategyIdSchema>;

const dateString = z.string().refine((v) => parsePlainDate(v) !== null);

export const BatterySimulationQuerySchema = z
  .object({
    /** Local dates, inclusive; default: first data up to yesterday. */
    from: dateString.optional(),
    to: dateString.optional(),
  })
  .strict();
export type BatterySimulationQuery = z.infer<typeof BatterySimulationQuerySchema>;

/** Totals over a month or a year; amounts in euros, electricity part only. */
export const BatteryPeriodRowSchema = z.object({
  /** `YYYY-MM` for a month, `YYYY` for a year. */
  period: z.string(),
  /** Days that count (valid and priced). A year or month with fewer days than it has is partial. */
  days: z.number().int(),
  partial: z.boolean(),
  baselineEur: z.number(),
  batteryEur: z.number(),
  yieldEur: z.number(),
  chargedKwh: z.number(),
  deliveredKwh: z.number(),
  /** Delivered kWh divided by the usable capacity. */
  cycles: z.number(),
});
export type BatteryPeriodRow = z.infer<typeof BatteryPeriodRowSchema>;

export const BatteryPaybackSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('years'), years: z.number() }),
  /** The yield over the last 12 months is zero or negative. */
  z.object({ state: z.literal('never') }),
  /** Fewer than 300 valid days in the last 365. */
  z.object({ state: z.literal('not-enough-data') }),
]);
export type BatteryPayback = z.infer<typeof BatteryPaybackSchema>;

export const BatteryStrategyResultSchema = z.object({
  id: BatteryStrategyIdSchema,
  months: z.array(BatteryPeriodRowSchema),
  years: z.array(BatteryPeriodRowSchema),
  /** Last 365 days, scaled up from the valid days; null without enough data. */
  last12: z.object({ yieldEur: z.number(), validDays: z.number().int() }).nullable(),
  payback: BatteryPaybackSchema,
});
export type BatteryStrategyResult = z.infer<typeof BatteryStrategyResultSchema>;

export const BatteryScenarioResultSchema = z.object({
  /** Net metering rules applied to every year (true) or the rules from 2027 (false). */
  netMetering: z.boolean(),
  /** Cost without battery over the last 365 days, scaled like the yield; null without data. */
  baselineLast12Eur: z.number().nullable(),
  strategies: z.array(BatteryStrategyResultSchema),
});
export type BatteryScenarioResult = z.infer<typeof BatteryScenarioResultSchema>;

export const BatteryProfileResultSchema = z.object({
  profile: z.enum(['own', 'compare']),
  /** Some period of the profile has a dynamic import tariff: only then do strategies 2 and 3 apply. */
  dynamic: z.boolean(),
  /** Why this profile has no results. */
  unknown: z.literal('no-tariff').optional(),
  scenarios: z.array(BatteryScenarioResultSchema),
});
export type BatteryProfileResult = z.infer<typeof BatteryProfileResultSchema>;

export const BatteryWarningSchema = z.enum(['export-override', 'no-dynamic-profile']);
export type BatteryWarning = z.infer<typeof BatteryWarningSchema>;

export const BatterySimulationSchema = z.object({
  basis: z.object({
    from: z.string(),
    to: z.string(),
    skippedDays: z.array(
      z.object({ day: z.string(), reason: z.enum(['no-price', 'no-usage', 'no-tariff']) }),
    ),
    settingsVersion: z.number().int(),
    tariffVersion: z.number().int(),
  }),
  profiles: z.array(BatteryProfileResultSchema),
  warnings: z.array(BatteryWarningSchema),
});
export type BatterySimulation = z.infer<typeof BatterySimulationSchema>;

export const BATTERY_SCENARIOS = ['net-metering', 'no-net-metering'] as const;

export const BatterySensitivityQuerySchema = z
  .object({
    strategy: BatteryStrategyIdSchema,
    scenario: z.enum(BATTERY_SCENARIOS),
    profile: z.enum(['own', 'compare']),
  })
  .strict();
export type BatterySensitivityQuery = z.infer<typeof BatterySensitivityQuerySchema>;

export const BatterySensitivityCellSchema = z.object({
  capacityKwh: z.number(),
  efficiencyPercent: z.number(),
  /** Scales linearly with the capacity (design §6.2). */
  purchaseEur: z.number(),
  yieldEur: z.number().nullable(),
  payback: BatteryPaybackSchema,
});
export type BatterySensitivityCell = z.infer<typeof BatterySensitivityCellSchema>;

export const BatterySensitivitySchema = z.object({
  strategy: BatteryStrategyIdSchema,
  scenario: z.enum(BATTERY_SCENARIOS),
  profile: z.enum(['own', 'compare']),
  /** The saved settings, to highlight in the grid. */
  own: z.object({ capacityKwh: z.number(), efficiencyPercent: z.number() }),
  capacities: z.array(z.number()),
  efficiencies: z.array(z.number()),
  /** One cell per capacity and efficiency, capacities first (row-major by capacity). */
  cells: z.array(BatterySensitivityCellSchema),
});
export type BatterySensitivity = z.infer<typeof BatterySensitivitySchema>;
