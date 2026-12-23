import { DEFAULT_THRESHOLD_KW, type HouseholdProfile } from '@p1/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { unwrap } from '../api/unwrap';

/** The API caches until the next full hour; asking again within the hour is pointless. */
const STALE_MS = 15 * 60_000;

const KEY = 'electricity.threshold';
export const THRESHOLDS = [1.5, 2, 3, 4, 5, 7, 10] as const;

/** The chosen threshold (kW) is a device preference, kept in the browser when possible. */
export function loadThreshold(): number {
  try {
    const value = Number(localStorage.getItem(KEY));
    return THRESHOLDS.includes(value as (typeof THRESHOLDS)[number]) ? value : DEFAULT_THRESHOLD_KW;
  } catch {
    return DEFAULT_THRESHOLD_KW;
  }
}

export function saveThreshold(value: number): void {
  try {
    localStorage.setItem(KEY, String(value));
  } catch {
    // private window: the choice only lasts for this visit
  }
}

export function useElectricityAnalysis(
  emonId: string | undefined,
  threshold: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['electricity-analysis', emonId, threshold],
    queryFn: () => unwrap(api.getElectricityAnalysis(threshold)),
    enabled,
    staleTime: STALE_MS,
  });
}

export function useElectricityComparison(
  emonId: string | undefined,
  profile: HouseholdProfile,
  enabled: boolean,
  homeChargingKwh?: number,
) {
  return useQuery({
    queryKey: ['electricity-comparison', emonId, profile, homeChargingKwh],
    queryFn: () => unwrap(api.getElectricityComparison(profile, homeChargingKwh)),
    enabled,
    staleTime: STALE_MS,
  });
}
