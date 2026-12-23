/**
 * The household profile shared by the gas and electricity analyses
 * (docs/design/2026-12-11-electricity-analysis.md §4). The classes follow CBS StatLine 85140NED;
 * `ev`, `hotWater` and `battery` have no CBS class and never go into a CBS query.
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
/** Space heating (docs/design/2026-12-23-heating-choice.md §2). */
export const HEATINGS = ['district', 'boiler', 'hybrid', 'heatpump'] as const;
export const HOT_WATERS = ['electricBoiler', 'heatPumpBoiler', 'gas', 'district'] as const;

/** Every field is optional: unknown fields count as CBS "Total" and as "unknown" for the flags. */
export const HouseholdProfileSchema = z.object({
  type: z.enum(DWELLING_TYPES).optional(),
  area: z.enum(FLOOR_AREAS).optional(),
  period: z.enum(BUILD_PERIODS).optional(),
  residents: z.enum(RESIDENTS).optional(),
  solar: z.boolean().optional(),
  heating: z.enum(HEATINGS).optional(),
  ev: z.boolean().optional(),
  hotWater: z.enum(HOT_WATERS).optional(),
  battery: z.boolean().optional(),
});
export type HouseholdProfile = z.infer<typeof HouseholdProfileSchema>;
export type HouseholdProfileField = keyof HouseholdProfile;

/**
 * Why the gas comparison does not apply, if it does not: a full heat pump burns no gas and with
 * district or block heating there is normally no own gas use (design §3).
 */
export function noGasHeating(profile: HouseholdProfile): 'heatpump' | 'district' | undefined {
  return profile.heating === 'heatpump' || profile.heating === 'district'
    ? profile.heating
    : undefined;
}
