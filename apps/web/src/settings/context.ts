import { createContext, useContext } from 'react';
import type { EmonEntry, Language, Settings, Theme } from './storage';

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
  /** Remembers the server's name of an EMON for this visit only; it is never stored. */
  setEmonName: (id: string, name: string | undefined) => void;
  setTheme: (theme: Theme) => void;
  setLanguage: (language: Language) => void;
  setFestive: (festive: boolean) => void;
  /** Shows or hides the whole Analyse area on this device. */
  setAnalysisEnabled: (enabled: boolean) => void;
  dismissInstallHint: () => void;
  turnOffTariffHint: () => void;
}

export const SettingsContext = createContext<SettingsValue | null>(null);

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside <SettingsProvider>');
  return value;
}
