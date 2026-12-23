import { z } from 'zod';
import { HouseholdProfileSchema, type HouseholdProfile } from '../profile/household';

/**
 * The fields an app group is formed on: the profile without its heating and details, plus
 * whether it has a full heat pump (derived from `heating`).
 */
export const ElectricityGroupSchema = HouseholdProfileSchema.omit({
  heating: true,
  hotWater: true,
}).extend({ heatPump: z.boolean().optional() });
export type ElectricityGroup = z.infer<typeof ElectricityGroupSchema>;
type GroupField = keyof ElectricityGroup;

/**
 * Fields dropped one by one when an app group is too small (design §6.3): the flags without a
 * CBS class first, then the CBS classes. Heating is no electricity class; only a full heat pump
 * forms a group step.
 */
export const ELECTRICITY_GROUP_FALLBACK: readonly GroupField[] = [
  'battery',
  'ev',
  'heatPump',
  'solar',
  'residents',
  'period',
  'area',
  'type',
];

/** The profile as an electricity group: heating and hot water out, full heat pump as a flag. */
export function electricityGroupOf(profile: HouseholdProfile): ElectricityGroup {
  const { heating, hotWater, ...rest } = HouseholdProfileSchema.parse(profile);
  void hotWater;
  return heating === undefined ? rest : { ...rest, heatPump: heating === 'heatpump' };
}

/** The profile without its heating and details, and its broader groups, narrowest first. */
export function electricityGroupCandidates(profile: HouseholdProfile): ElectricityGroup[] {
  const result: ElectricityGroup[] = [];
  let current: ElectricityGroup = electricityGroupOf(profile);
  for (const field of [undefined, ...ELECTRICITY_GROUP_FALLBACK]) {
    if (field) {
      if (current[field] === undefined) continue;
      current = { ...current };
      delete current[field];
    }
    if (Object.keys(current).length > 0) result.push(current);
  }
  return result;
}

/** Whether `profile` has the same value as `group` for every field the group sets. */
export function matchesElectricityGroup(
  profile: HouseholdProfile,
  group: ElectricityGroup,
): boolean {
  const own = electricityGroupOf(profile);
  return (Object.keys(group) as GroupField[]).every((f) => own[f] === group[f]);
}
