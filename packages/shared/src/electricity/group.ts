import { HouseholdProfileSchema, type HouseholdProfile } from '../profile/household';

type GroupField = Exclude<keyof HouseholdProfile, 'heating'>;

/**
 * Fields dropped one by one when an app group is too small (design §6.3): the flags without a
 * CBS class first, then the CBS classes. Heating is no electricity class and never forms a group.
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

/** The profile without its heating and details, and its broader groups, narrowest first. */
export function electricityGroupCandidates(profile: HouseholdProfile): HouseholdProfile[] {
  const result: HouseholdProfile[] = [];
  let current: HouseholdProfile = { ...HouseholdProfileSchema.parse(profile) };
  delete current.heating;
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
  group: HouseholdProfile,
): boolean {
  return (Object.keys(group) as GroupField[]).every((f) => profile[f] === group[f]);
}
