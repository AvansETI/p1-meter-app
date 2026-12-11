/**
 * The household profile shared by the gas and electricity analyses
 * (docs/design/2026-12-11-electricity-analysis.md §4). The classes follow CBS StatLine 85140NED;
 * `ev`, `heatPump` and `battery` have no CBS class and never go into a CBS query.
 */
import { z } from 'zod';

export const DWELLING_TYPES = [
  'apartment',
  'terraced',
  'endTerrace',
  'semiDetached',
  'detached',
] as const;
export const FLOOR_AREAS = ['lt50', '50to75', '75to100', '100to150', '150to250', 'gte250'] as const;
export const BUILD_PERIODS = [
  'lt1946',
  '1946to1964',
  '1965to1974',
  '1975to1991',
  '1992to2005',
  '2006to2014',
  'gte2015',
] as const;
export const RESIDENTS = ['1', '2', '3', '4', '5plus'] as const;
export const HEATINGS = ['boiler', 'hybrid'] as const;

/** Every field is optional: unknown fields count as CBS "Total" and as "unknown" for the flags. */
export const HouseholdProfileSchema = z.object({
  type: z.enum(DWELLING_TYPES).optional(),
  area: z.enum(FLOOR_AREAS).optional(),
  period: z.enum(BUILD_PERIODS).optional(),
  residents: z.enum(RESIDENTS).optional(),
  solar: z.boolean().optional(),
  heating: z.enum(HEATINGS).optional(),
  ev: z.boolean().optional(),
  /** Hybrid stays in `heating`; this flag is a full (electric) heat pump. */
  heatPump: z.boolean().optional(),
  battery: z.boolean().optional(),
});
export type HouseholdProfile = z.infer<typeof HouseholdProfileSchema>;
export type HouseholdProfileField = keyof HouseholdProfile;

/** A full heat pump: no meaningful gas heating, so the gas comparison is skipped (§4.3). */
export function hasFullHeatPump(profile: HouseholdProfile): boolean {
  return profile.heatPump === true && profile.heating !== 'hybrid' && profile.heating !== 'boiler';
}
