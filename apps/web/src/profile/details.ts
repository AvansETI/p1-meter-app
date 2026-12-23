import type { HouseholdProfile } from '@p1/shared';
import type { ProfileDetails } from '../settings/storage';

/** Electricity of an electric car: 19 kWh per 100 km (docs/design/2026-12-23-profile-blocks.md §3). */
export const EV_KWH_PER_KM = 0.19;

/** Estimated home charging per year for a yearly distance. */
export const estimateHomeKwh = (km: number) => Math.round(km * EV_KWH_PER_KM);

export interface HomeCharging {
  kwh: number;
  /** True when it comes from the distance, false when the user entered the kWh. */
  estimated: boolean;
}

/** Home charging in use: the entered kWh, else the estimate; undefined without a car or data. */
export function homeCharging(
  profile: HouseholdProfile,
  details: ProfileDetails,
): HomeCharging | undefined {
  if (profile.ev !== true) return undefined;
  if (details.evHomeKwh !== undefined) return { kwh: details.evHomeKwh, estimated: false };
  if (details.evKm !== undefined) return { kwh: estimateHomeKwh(details.evKm), estimated: true };
  return undefined;
}

/** Total kWp from panels and Wp per panel, rounded to 0.01; undefined unless both are known. */
export function kwpOf(panels: number | undefined, wp: number | undefined): number | undefined {
  return panels === undefined || wp === undefined
    ? undefined
    : Math.round((panels * wp) / 10) / 100;
}
