/** Request and response shapes of the electricity analysis endpoints (design §7). */
import { z } from 'zod';
import { parsePlainDate } from '../calendar';
import { ElectricityGroupSchema } from './group';
import { CbsFiguresSchema, DistributionSchema } from '../gas/api';
import {
  BUILD_PERIODS,
  DWELLING_TYPES,
  FLOOR_AREAS,
  HEATINGS,
  HOT_WATERS,
  HouseholdProfileSchema,
  RESIDENTS,
} from '../profile/household';
import type {
  BaseLoad,
  DayProfile,
  MonthTotal,
  Peaks,
  Season,
  SolarSummary,
  YearForecast,
} from './analysis';

const dateString = z.string().refine((v) => parsePlainDate(v) !== null);

/** Longest analysed range, days. */
export const MAX_ANALYSIS_DAYS = 366;

export const ElectricityAnalysisQuerySchema = z.object({
  /** Local dates, inclusive; default: the last 365 days. */
  from: dateString.optional(),
  to: dateString.optional(),
  /** Threshold for quarters above a power, kW. */
  threshold: z.coerce.number().min(0.5).max(25).optional(),
});
export type ElectricityAnalysisQuery = z.infer<typeof ElectricityAnalysisQuerySchema>;

export interface ElectricityCostDay {
  date: string;
  /** Euros; null when unknown (no tariff, price or usage). */
  eur: number | null;
  estimated?: true;
}

export interface ElectricityCosts {
  /** False when the household has no tariff: the page prompts to fill them in. */
  configured: boolean;
  days: ElectricityCostDay[];
  /** Hours of the last day in the range. */
  hours: Array<{ start: string; eur: number | null }>;
  /** Sum of the known days; the total is a lower bound when `complete` is false. */
  totalEur: number | null;
  complete: boolean;
}

export interface ElectricityAnalysis {
  from: string;
  to: string;
  /** Null: not enough data (design §5.1). */
  baseLoad: BaseLoad | null;
  profiles: Record<Season, DayProfile>;
  months: MonthTotal[];
  forecast: YearForecast | null;
  hasExport: boolean;
  /** Feed-in and estimated self-consumption; only for households that export. */
  solar?: SolarSummary;
  peaks: Peaks;
  costs: ElectricityCosts;
}

const num = z.number();
const nullable = z.number().nullable();
const line = z.array(nullable);
const profile = z.object({ weekday: line, weekend: line, holiday: line });
const peakQuarter = z.object({ start: z.string(), kw: num });

/** What the web app accepts from GET /electricity/analysis. */
export const ElectricityAnalysisSchema: z.ZodType<ElectricityAnalysis> = z.object({
  from: z.string(),
  to: z.string(),
  baseLoad: z.object({ watts: num, kwhPerYear: num, nights: num }).nullable(),
  profiles: z.object({ all: profile, winter: profile, summer: profile }),
  months: z.array(z.object({ year: num, month: num, importKwh: nullable, exportKwh: nullable })),
  forecast: z.object({ kwh: num, basisYears: num }).nullable(),
  hasExport: z.boolean(),
  solar: z
    .object({
      months: z.array(
        z.object({
          month: z.string(),
          importKwh: num,
          exportKwh: num,
          exportHours: num,
          selfUseKwh: num,
        }),
      ),
      importKwh: num,
      exportKwh: num,
      selfUseKwh: num,
      exportToImport: nullable,
      daytimeExportShare: nullable,
      exportDays: num,
    })
    .optional(),
  peaks: z.object({
    thresholdKw: num,
    months: z.array(
      z.object({ month: z.string(), peak: peakQuarter.nullable(), quartersAbove: num }),
    ),
    top: z.array(peakQuarter),
  }),
  costs: z.object({
    configured: z.boolean(),
    days: z.array(
      z.object({ date: z.string(), eur: nullable, estimated: z.literal(true).optional() }),
    ),
    hours: z.array(z.object({ start: z.string(), eur: nullable })),
    totalEur: nullable,
    complete: z.boolean(),
  }),
});

const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

/** The household profile as query parameters (all optional); flags are "true"/"false". */
export const ElectricityComparisonQuerySchema = z.object({
  type: z.enum(DWELLING_TYPES).optional(),
  area: z.enum(FLOOR_AREAS).optional(),
  period: z.enum(BUILD_PERIODS).optional(),
  residents: z.enum(RESIDENTS).optional(),
  solar: flag.optional(),
  heating: z.enum(HEATINGS).optional(),
  ev: flag.optional(),
  hotWater: z.enum(HOT_WATERS).optional(),
  battery: flag.optional(),
  /** Home charging kWh per year, subtracted from the own yearly import (design: profile blocks §4). */
  homeChargingKwh: z.coerce.number().min(0).max(100_000).optional(),
});

export const ElectricityComparisonSchema = z.object({
  /** Import kWh per year over the last 365 days (design §6.1); null without enough data. */
  own: z
    .object({
      importKwh: z.number(),
      /** Per resident; null when the number of residents is unknown or "5 or more". */
      perResidentKwh: z.number().nullable(),
      /** Import minus export; only for households that export. */
      netKwh: z.number().nullable(),
      /** Home charging kWh subtracted from the import and net values above; 0 when none. */
      homeChargingKwh: z.number(),
    })
    .nullable(),
  /** Whether this household currently shares its profile. */
  shared: z.boolean(),
  /** Yearly import of all app households (design §6.3); null below 5 households. */
  all: DistributionSchema.nullable(),
  /** The narrowest shared-profile group with at least 5 households. */
  group: DistributionSchema.extend({ profile: ElectricityGroupSchema }).nullable(),
  /** The CBS row for the profile (possibly broadened), design §6.2; null when none. */
  cbs: z
    .object({
      year: z.number(),
      /** The (possibly broadened) profile CBS publishes figures for. */
      profile: HouseholdProfileSchema,
      /** Delivered kWh per dwelling per year. */
      delivery: CbsFiguresSchema,
      perResident: CbsFiguresSchema.nullable(),
      /** Delivery minus feed-in; published for dwellings with solar panels. */
      net: CbsFiguresSchema.nullable(),
      /** CBS median delivery per year for the same profile. */
      medians: z.array(z.object({ year: z.number(), p50: z.number() })),
    })
    .nullable(),
});
export type ElectricityComparison = z.infer<typeof ElectricityComparisonSchema>;
