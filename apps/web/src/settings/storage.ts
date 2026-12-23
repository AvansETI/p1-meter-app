import {
  DEFAULT_BASE_TEMPERATURE,
  DegreeDayMethodSchema,
  HouseholdProfileSchema,
  MonthDaySchema,
  YearDivisionSchema,
  MAX_BASE_TEMPERATURE,
  MIN_BASE_TEMPERATURE,
  type GasSharedSettings,
} from '@p1/shared';
import { z } from 'zod';

/** localStorage key; public/theme-init.js reads the theme from it before first paint. */
export const SETTINGS_KEY = 'p1meter.settings';

export const ThemeSchema = z.enum(['system', 'light', 'dark']);
export type Theme = z.infer<typeof ThemeSchema>;

/** 'system' follows the device language (docs/design/2026-11-12-language.md). */
export const LanguageSchema = z.enum(['system', 'nl', 'en']);
export type Language = z.infer<typeof LanguageSchema>;

/**
 * Gas analysis (docs/design/2026-11-15-gas-analysis.md §7.2): read leniently, field by field.
 * The server keeps the shared part strictly (`GasSharedSettingsSchema`).
 */
const GasSettingsSchema = z.object({
  /** 2-digit postcode region, to pick the nearest KNMI station. */
  postcode: z
    .string()
    .regex(/^[1-9]\d$/)
    .optional()
    .catch(undefined),
  /** Station picked by hand; wins over the postcode. */
  station: z.number().int().optional().catch(undefined),
  base: z
    .number()
    .min(MIN_BASE_TEMPERATURE)
    .max(MAX_BASE_TEMPERATURE)
    .catch(DEFAULT_BASE_TEMPERATURE),
  method: DegreeDayMethodSchema.catch('weighted'),
  /** Cooking and/or hot water on gas: a baseline is subtracted from the heating gas. */
  cooking: z.boolean().catch(true),
  /** Manual baseline in m³/day; absent means automatic. */
  baseline: z.number().min(0).max(20).optional().catch(undefined),
  /** Year division: calendar years, contract years or heating seasons (§11.1). */
  years: YearDivisionSchema.catch('calendar'),
  /** Contract start "MM-DD"; absent means the date from the tariffs. */
  contractStart: MonthDaySchema.optional().catch(undefined),
  /** Expected annual use in m³ from the contract, for the settlement forecast (§11.2). */
  expected: z.number().min(1).max(20000).optional().catch(undefined),
  profile: HouseholdProfileSchema.catch({}),
  /** Share the profile to compare with similar households. */
  share: z.boolean().catch(false),
});
export type GasSettings = z.infer<typeof GasSettingsSchema>;

/** The gas settings are shared by every device of the household as they are. */
export function sharedGas(gas: GasSettings): GasSharedSettings {
  return gas;
}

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
  profile: {},
  share: false,
};

/** At most this many EMONs per device (docs/design/2026-12-08-multiple-emons.md §4). */
export const MAX_EMONS = 10;

/**
 * Optional details of the profile flags (docs/design/2026-12-11-electricity-analysis.md §4.1):
 * for own estimates only, so they stay on this device and never go to the server.
 */
const ProfileDetailsSchema = z.object({
  /** EV charge power in kW. */
  evKw: z.number().min(0.5).max(50).optional().catch(undefined),
  /** EV yearly distance in km. */
  evKm: z.number().min(0).max(200000).optional().catch(undefined),
  /** Electric car: plug-in hybrid or full electric. */
  evType: z.enum(['hybrid', 'electric']).optional().catch(undefined),
  /** Home charging in kWh per year, only when entered (else estimated from `evKm`). */
  evHomeKwh: z.number().min(0).max(100000).optional().catch(undefined),
  /** Solar panels: number, Wp per panel and total kWp (the total follows panels and Wp). */
  solarPanels: z.number().int().min(1).max(500).optional().catch(undefined),
  solarWp: z.number().min(50).max(1000).optional().catch(undefined),
  solarKwp: z.number().min(0.05).max(500).optional().catch(undefined),
  /** Battery capacity in kWh. */
  batteryKwh: z.number().min(0.1).max(500).optional().catch(undefined),
  /** Battery power in kW. */
  batteryKw: z.number().min(0.1).max(100).optional().catch(undefined),
});
export type ProfileDetails = z.infer<typeof ProfileDetailsSchema>;

const EmonEntrySchema = z.object({
  id: z.string().min(1),
  details: ProfileDetailsSchema.optional().catch(undefined),
  /** Local cache of the server's name; absent means no name set. */
  name: z.string().optional().catch(undefined),
});
export type EmonEntry = z.infer<typeof EmonEntrySchema>;

const BaseSettingsShape = {
  theme: ThemeSchema.catch('system'),
  language: LanguageSchema.catch('system'),
  /** When the install banner was last dismissed (ISO); it returns after 30 days. */
  installHintDismissedAt: z.string().optional(),
  /** The user chose to never see the "fill in your tariffs" hint again. */
  tariffHintOff: z.boolean().optional(),
  /** Holiday decoration in the title bar (docs/design/2026-11-14-festive-decoration.md). */
  festive: z.boolean().catch(true),
  gas: GasSettingsSchema.catch(DEFAULT_GAS_SETTINGS),
  analysis: AnalysisSettingsSchema.catch(DEFAULT_ANALYSIS_SETTINGS),
  /** Emon id the gas settings were last synced with (docs/design/2026-11-15-shared-gas-settings.md §6). */
  gasSyncedFor: z.string().optional().catch(undefined),
  /** A gas settings change has not reached the server yet. */
  gasDirty: z.boolean().optional().catch(undefined),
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
export type Settings = StoredSettings & { emonId?: string };

export const DEFAULT_SETTINGS: Settings = {
  version: 2,
  emons: [],
  theme: 'system',
  language: 'system',
  festive: true,
  gas: DEFAULT_GAS_SETTINGS,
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

/** Reads settings; falls back to defaults when storage is unavailable or the data is invalid. */
export function loadSettings(
  storage: Storage | undefined = globalThis.localStorage,
): StoredSettings {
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
