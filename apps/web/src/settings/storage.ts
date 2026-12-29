import {
  DEFAULT_BASE_TEMPERATURE,
  GasSharedSettingsSchema,
  HouseholdProfileSchema,
  ProfileDetailsSchema,
  type GasSharedSettings,
  type HouseholdProfile,
  type ProfileDetails,
} from '@p1/shared';
import { z } from 'zod';

/** localStorage key; public/theme-init.js reads the theme from it before first paint. */
export const SETTINGS_KEY = 'p1meter.settings';

export const ThemeSchema = z.enum(['system', 'light', 'dark']);
export type Theme = z.infer<typeof ThemeSchema>;

/** 'system' follows the device language (docs/design/2026-11-12-language.md). */
export const LanguageSchema = z.enum(['system', 'nl', 'en']);
export type Language = z.infer<typeof LanguageSchema>;

/** Gas analysis settings live on the server, per household (docs/design/2026-12-29-server-side-settings.md). */
export type GasSettings = GasSharedSettings;

/**
 * Analyse area (docs/design/2026-12-11-electricity-analysis.md §3.3): a device preference,
 * not shared per EMON. Replaces the former `gas.enabled`.
 */
const AnalysisSettingsSchema = z.object({
  /** Show the Analyse menu and load its data at start-up. */
  enabled: z.boolean().catch(true),
});
export type AnalysisSettings = z.infer<typeof AnalysisSettingsSchema>;
export const DEFAULT_ANALYSIS_SETTINGS: AnalysisSettings = { enabled: true };

export const DEFAULT_GAS_SETTINGS: GasSettings = {
  base: DEFAULT_BASE_TEMPERATURE,
  method: 'weighted',
  cooking: true,
  years: 'calendar',
};

/** At most this many EMONs per device (docs/design/2026-12-08-multiple-emons.md §4). */
export const MAX_EMONS = 10;

export type { ProfileDetails };

/** Only the id is stored; the name comes from the server and is held in memory (`EmonEntry`). */
const EmonEntrySchema = z.object({ id: z.string().min(1) });
export type StoredEmon = z.infer<typeof EmonEntrySchema>;
/** An EMON in the list; `name` is the server's, learned this visit, never stored. */
export type EmonEntry = StoredEmon & { name?: string };

const BaseSettingsShape = {
  theme: ThemeSchema.catch('system'),
  language: LanguageSchema.catch('system'),
  /** When the install banner was last dismissed (ISO); it returns after 30 days. */
  installHintDismissedAt: z.string().optional(),
  /** The user chose to never see the "fill in your tariffs" hint again. */
  tariffHintOff: z.boolean().optional(),
  /** Holiday decoration in the title bar (docs/design/2026-11-14-festive-decoration.md). */
  festive: z.boolean().catch(true),
  analysis: AnalysisSettingsSchema.catch(DEFAULT_ANALYSIS_SETTINGS),
};

const SettingsV2Schema = z.object({
  version: z.literal(2),
  emons: z.array(EmonEntrySchema).catch([]),
  /** Id of the active entry in `emons`. */
  activeEmon: z.string().optional().catch(undefined),
  ...BaseSettingsShape,
});

const SettingsV1Schema = z.object({
  version: z.literal(1),
  emonId: z.string().optional(),
  ...BaseSettingsShape,
});

type StoredV2 = z.infer<typeof SettingsV2Schema>;

/** Dedupes, caps the list and makes `activeEmon` point at an entry (the first when it does not). */
function repairEmons(settings: StoredV2): StoredV2 {
  const emons = settings.emons
    .filter((emon, index) => settings.emons.findIndex((other) => other.id === emon.id) === index)
    .slice(0, MAX_EMONS);
  const activeEmon = emons.some((emon) => emon.id === settings.activeEmon)
    ? settings.activeEmon
    : emons[0]?.id;
  return { ...settings, emons, activeEmon };
}

const SettingsSchema = z.union([
  SettingsV2Schema.transform(repairEmons),
  SettingsV1Schema.transform(({ version, emonId, ...rest }): StoredV2 => {
    void version;
    return repairEmons({
      ...rest,
      version: 2,
      emons: emonId ? [{ id: emonId }] : [],
      activeEmon: emonId,
    });
  }),
]);

/** What is persisted. */
export type StoredSettings = StoredV2;

/** Stored settings plus the derived id of the active EMON; never persisted. */
export type Settings = Omit<StoredSettings, 'emons'> & {
  emons: EmonEntry[];
  emonId?: string;
};

export const DEFAULT_SETTINGS: Settings = {
  version: 2,
  emons: [],
  theme: 'system',
  language: 'system',
  festive: true,
  analysis: DEFAULT_ANALYSIS_SETTINGS,
};

/** Drops the derived `emonId`; a given `emonId` without a list becomes the only entry (and is active). */
export function toStored(settings: Settings): StoredSettings {
  const { emonId, ...rest } = settings;
  if (emonId === undefined || rest.emons.length > 0) return repairEmons(rest);
  return repairEmons({ ...rest, emons: [{ id: emonId }], activeEmon: emonId });
}

/** The id of the active EMON, if any. */
export function activeEmonId(settings: StoredSettings): string | undefined {
  return settings.emons.find((emon) => emon.id === settings.activeEmon)?.id;
}

/** Adds and activates an EMON; a known id is only activated; past the limit nothing changes. */
export function withEmonAdded(settings: StoredSettings, id: string): StoredSettings {
  if (settings.emons.some((emon) => emon.id === id)) return { ...settings, activeEmon: id };
  if (settings.emons.length >= MAX_EMONS) return settings;
  return { ...settings, emons: [...settings.emons, { id }], activeEmon: id };
}

/** Removes an EMON; removing the active one activates the next (or else the previous) entry. */
export function withEmonRemoved(settings: StoredSettings, id: string): StoredSettings {
  const index = settings.emons.findIndex((emon) => emon.id === id);
  if (index < 0) return settings;
  const emons = settings.emons.filter((emon) => emon.id !== id);
  if (settings.activeEmon !== id) return { ...settings, emons };
  return { ...settings, emons, activeEmon: (emons[index] ?? emons[index - 1])?.id };
}

/**
 * Before `analysis` existed the switch was `gas.enabled`: it takes over that value. The old key
 * is dropped by the schema on the next write.
 */
function migrateAnalysis(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || 'analysis' in raw) return raw;
  const gas = (raw as { gas?: unknown }).gas;
  if (typeof gas !== 'object' || gas === null) return raw;
  const enabled = (gas as { enabled?: unknown }).enabled;
  return typeof enabled === 'boolean' ? { ...raw, analysis: { enabled } } : raw;
}

/**
 * Heating is one choice (#138): the old `heatPump` flag becomes `heating: 'heatpump'` unless the
 * household chose a hybrid heat pump. The flag is dropped by the schema.
 */
function migrateHeating(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) return raw;
  const gas = (raw as { gas?: unknown }).gas;
  if (typeof gas !== 'object' || gas === null) return raw;
  const profile = (gas as { profile?: unknown }).profile;
  if (typeof profile !== 'object' || profile === null || !('heatPump' in profile)) return raw;
  const { heatPump, ...rest } = profile as { heatPump?: unknown; heating?: unknown };
  const heating = heatPump === true && rest.heating !== 'hybrid' ? 'heatpump' : rest.heating;
  const next = heating === undefined ? rest : { ...rest, heating };
  return { ...raw, gas: { ...gas, profile: next } };
}

/** localStorage key of the old per-household values waiting to be uploaded once (#152). */
export const LEGACY_KEY = 'p1meter.legacy';
const THRESHOLD_KEY = 'electricity.threshold';

/** What an earlier version kept on this device; uploaded once when the server has no values. */
export interface LegacyHousehold {
  /** Gas settings with the profile and the sharing switch; for the EMON they were synced with. */
  gas?: {
    settings?: GasSharedSettings;
    profile: HouseholdProfile;
    share: boolean;
    emonId?: string;
  };
  /** Profile details per EMON id. */
  details: Record<string, ProfileDetails>;
  /** Electricity threshold (kW), a device-wide value. */
  thresholdKw?: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Valid fields only: an old value that no longer validates is dropped, not uploaded. */
function leniently<T extends Record<string, unknown>>(
  schema: { shape: Record<string, { safeParse: (v: unknown) => { success: boolean } }> },
  raw: unknown,
): T {
  const out: Record<string, unknown> = {};
  if (isObject(raw)) {
    for (const [key, field] of Object.entries(schema.shape)) {
      if (key in raw && field.safeParse(raw[key]).success) out[key] = raw[key];
    }
  }
  return out as T;
}

/**
 * Moves the values that now live on the server (gas settings, profile, details, names, the
 * electricity threshold) out of the settings into `LEGACY_KEY`, so they are not lost before
 * they are uploaded. Safe to call again; without such values it changes nothing.
 */
/** Old gas settings, repaired field by field on top of the defaults. */
function repairGas(gas: Record<string, unknown>): GasSettings {
  let result: GasSettings = { ...DEFAULT_GAS_SETTINGS };
  for (const [key, value] of Object.entries(gas)) {
    if (['profile', 'share', 'enabled'].includes(key)) continue;
    const next = GasSharedSettingsSchema.safeParse({ ...result, [key]: value });
    if (next.success) result = next.data;
  }
  return result;
}

export function takeLegacy(storage: Storage | undefined = globalThis.localStorage): void {
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    const threshold = Number(storage?.getItem(THRESHOLD_KEY));
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    const stale =
      isObject(parsed) &&
      ('gas' in parsed ||
        'gasSyncedFor' in parsed ||
        'gasDirty' in parsed ||
        (Array.isArray(parsed.emons) &&
          parsed.emons.some((e) => isObject(e) && ('details' in e || 'name' in e))));
    const hasThreshold = storage?.getItem(THRESHOLD_KEY) !== null && Number.isFinite(threshold);
    if (!stale && !hasThreshold) return;

    const legacy: LegacyHousehold = { details: {} };
    if (hasThreshold) legacy.thresholdKw = threshold;
    if (isObject(parsed)) {
      const migrated = migrateHeating(migrateAnalysis(parsed)) as Record<string, unknown>;
      if (isObject(migrated.gas)) {
        const gas = migrated.gas;
        const settings = repairGas(gas);
        const profile = HouseholdProfileSchema.strict().safeParse(gas.profile ?? {});
        legacy.gas = {
          settings,
          profile: profile.success ? profile.data : {},
          share: gas.share === true,
          emonId: typeof migrated.gasSyncedFor === 'string' ? migrated.gasSyncedFor : undefined,
        };
      }
      const emons = Array.isArray(migrated.emons) ? migrated.emons : [];
      for (const emon of emons) {
        if (!isObject(emon) || typeof emon.id !== 'string' || !isObject(emon.details)) continue;
        const details = leniently<ProfileDetails>(ProfileDetailsSchema, emon.details);
        if (Object.keys(details).length > 0) legacy.details[emon.id] = details;
      }
      // The old version-1 shape has one id and no list: it keeps the gas copy for that id.
      if (legacy.gas && !legacy.gas.emonId && typeof migrated.emonId === 'string') {
        legacy.gas.emonId = migrated.emonId;
      }
    }
    const previous = storage?.getItem(LEGACY_KEY);
    if (!previous) storage?.setItem(LEGACY_KEY, JSON.stringify(legacy));
    if (isObject(parsed)) {
      const { gas, gasSyncedFor, gasDirty, ...rest } = migrateAnalysis(parsed) as Record<
        string,
        unknown
      >;
      void gas;
      void gasSyncedFor;
      void gasDirty;
      const emons = Array.isArray(rest.emons)
        ? (rest.emons as unknown[]).map((e): unknown => (isObject(e) ? { id: String(e.id) } : e))
        : rest.emons;
      storage?.setItem(SETTINGS_KEY, JSON.stringify({ ...rest, emons }));
    }
    storage?.removeItem(THRESHOLD_KEY);
  } catch {
    // Unavailable storage: nothing to move.
  }
}

/** The waiting old values, if any. */
export function readLegacy(
  storage: Storage | undefined = globalThis.localStorage,
): LegacyHousehold | undefined {
  try {
    const raw = storage?.getItem(LEGACY_KEY);
    return raw ? (JSON.parse(raw) as LegacyHousehold) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Removes what has been handled for an EMON: its details, the gas copy when it was for this EMON
 * (or for none) and, once a threshold is dealt with, that value. The key goes when it is empty.
 */
export function clearLegacy(
  emonId: string,
  parts: { gas?: boolean; threshold?: boolean },
  storage: Storage | undefined = globalThis.localStorage,
): void {
  try {
    const legacy = readLegacy(storage);
    if (!legacy || !storage) return;
    delete legacy.details[emonId];
    if (parts.gas) delete legacy.gas;
    if (parts.threshold) delete legacy.thresholdKw;
    if (
      !legacy.gas &&
      legacy.thresholdKw === undefined &&
      Object.keys(legacy.details).length === 0
    ) {
      storage.removeItem(LEGACY_KEY);
    } else {
      storage.setItem(LEGACY_KEY, JSON.stringify(legacy));
    }
  } catch {
    // ignore
  }
}

/** Reads settings; falls back to defaults when storage is unavailable or the data is invalid. */
export function loadSettings(
  storage: Storage | undefined = globalThis.localStorage,
): StoredSettings {
  takeLegacy(storage);
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (!raw) return toStored(DEFAULT_SETTINGS);
    const parsed = SettingsSchema.safeParse(migrateHeating(migrateAnalysis(JSON.parse(raw))));
    return parsed.success ? parsed.data : toStored(DEFAULT_SETTINGS);
  } catch {
    return toStored(DEFAULT_SETTINGS);
  }
}

/** Persists settings; without storage (private mode, blocked) they last for this visit only. */
export function saveSettings(
  settings: Settings,
  storage: Storage | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(toStored(settings)));
  } catch {
    // Ignore: the in-memory state still works.
  }
}
