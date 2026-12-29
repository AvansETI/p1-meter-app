import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/useLanguage';
import { SettingsContext, type SettingsValue } from './context';
import {
  activeEmonId,
  loadSettings,
  saveSettings,
  toStored,
  withEmonAdded,
  withEmonRemoved,
  type Settings,
  type StoredSettings,
} from './storage';

export function SettingsProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Settings;
}) {
  const [settings, setSettings] = useState<StoredSettings>(() =>
    initial ? toStored(initial) : loadSettings(),
  );
  // Names come from the server and are held in memory only (docs/design/2026-12-29-server-side-settings.md §5).
  const [names, setNames] = useState<Record<string, string | undefined>>(() =>
    Object.fromEntries((initial?.emons ?? []).map((emon) => [emon.id, emon.name])),
  );

  const update = useCallback(
    (
      patch:
        | Partial<StoredSettings>
        | ((current: StoredSettings) => Partial<StoredSettings> | StoredSettings),
    ) => {
      setSettings((current) => {
        const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
        saveSettings(next);
        return next;
      });
    },
    [],
  );

  // Here rather than in the shell, so every screen (and test) under the provider follows it.
  useLanguage(settings.language);

  // Stable across changes, so effects that depend on an action do not run on every change.
  const actions = useMemo<Omit<SettingsValue, 'settings' | 'emons' | 'activeEmon'>>(
    () => ({
      setEmonId: (emonId) =>
        update((current) => {
          const active = activeEmonId(current);
          if (emonId === undefined) return active ? withEmonRemoved(current, active) : current;
          if (!active) return withEmonAdded(current, emonId);
          if (emonId === active) return current;
          // Replacing keeps the position; a known id takes over and the old entry goes.
          if (current.emons.some((emon) => emon.id === emonId)) {
            return withEmonAdded(withEmonRemoved(current, active), emonId);
          }
          return {
            ...current,
            emons: current.emons.map((emon) => (emon.id === active ? { id: emonId } : emon)),
            activeEmon: emonId,
          };
        }),
      addEmon: (id) => update((current) => withEmonAdded(current, id)),
      switchEmon: (id) =>
        update((current) =>
          current.emons.some((emon) => emon.id === id) ? { ...current, activeEmon: id } : current,
        ),
      removeEmon: (id) => update((current) => withEmonRemoved(current, id)),
      setEmonName: (id, name) => setNames((current) => ({ ...current, [id]: name })),
      setTheme: (theme) => update({ theme }),
      setLanguage: (language) => update({ language }),
      setFestive: (festive) => update({ festive }),
      setAnalysisEnabled: (enabled) => update({ analysis: { enabled } }),
      dismissInstallHint: () => update({ installHintDismissedAt: new Date().toISOString() }),
      turnOffTariffHint: () => update({ tariffHintOff: true }),
    }),
    [update],
  );
  const value = useMemo<SettingsValue>(() => {
    const emonId = activeEmonId(settings);
    return {
      settings: { ...settings, emonId },
      emons: settings.emons.map((emon) => ({ ...emon, name: names[emon.id] })),
      activeEmon: emonId,
      ...actions,
    };
  }, [settings, names, actions]);

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
