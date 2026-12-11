import type { GasSharedSettings } from '@p1/shared';
import { createContext, useContext } from 'react';
import type { EmonEntry, GasSettings, Language, ProfileDetails, Settings, Theme } from './storage';

export interface SettingsValue {
  /** `settings.emonId` is derived: the id of the active EMON. */
  settings: Settings;
  emons: EmonEntry[];
  activeEmon: string | undefined;
  /** Replaces the active EMON's id, adds the first one, or (undefined) removes the active one. */
  setEmonId: (emonId: string | undefined) => void;
  /** Adds an EMON and activates it; a known id is only activated; the limit is respected. */
  addEmon: (id: string) => void;
  switchEmon: (id: string) => void;
  removeEmon: (id: string) => void;
  setEmonName: (id: string, name: string | undefined) => void;
  setTheme: (theme: Theme) => void;
  setLanguage: (language: Language) => void;
  setFestive: (festive: boolean) => void;
  /** Merges a change into the gas analysis settings. */
  setGas: (patch: Partial<GasSettings>) => void;
  /** Sets the profile details of an EMON (device only; undefined clears them). */
  setProfileDetails: (id: string, details: ProfileDetails | undefined) => void;
  /** Shows or hides the whole Analyse area on this device. */
  setAnalysisEnabled: (enabled: boolean) => void;
  /** Takes over the household's shared gas settings (null: the defaults);  */
  adoptGas: (shared: GasSharedSettings | null, emonId: string) => void;
  /** The server has `sent`; clears the dirty mark unless the settings changed meanwhile. */
  markGasSynced: (sent: GasSharedSettings, emonId: string) => void;
  dismissInstallHint: () => void;
  turnOffTariffHint: () => void;
}

export const SettingsContext = createContext<SettingsValue | null>(null);

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside <SettingsProvider>');
  return value;
}
