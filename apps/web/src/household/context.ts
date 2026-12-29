import type { HouseholdProfile, ProfileDetails } from '@p1/shared';
import { createContext, useContext } from 'react';
import type { GasSettings } from '../settings/storage';

/**
 * Everything that belongs to the active EMON and lives on the server, held in memory only
 * (docs/design/2026-12-29-server-side-settings.md §5).
 */
export interface HouseholdValue {
  /** The values have been read from the server; before that the defaults show. */
  loaded: boolean;
  gas: GasSettings;
  profile: HouseholdProfile;
  details: ProfileDetails;
  /** Publish the profile (without details) under an anonymous code, to compare. */
  share: boolean;
  thresholdKw: number;
  /** A change is on its way to the server. */
  saving: boolean;
  /** The last change did not reach the server; the previous value is back. */
  saveFailed: boolean;
  setGas: (patch: Partial<GasSettings>) => void;
  setProfile: (profile: HouseholdProfile) => void;
  setDetails: (details: ProfileDetails) => void;
  setShare: (share: boolean) => void;
  setThreshold: (kw: number) => void;
}

export const HouseholdContext = createContext<HouseholdValue | null>(null);

export function useHousehold(): HouseholdValue {
  const value = useContext(HouseholdContext);
  if (!value) throw new Error('useHousehold must be used inside <HouseholdProvider>');
  return value;
}
