import { z } from 'zod';
import { BatterySettingsSchema } from '../battery';

/** Defaults of the solar settings (docs/design/2026-12-23-solar-panels.md §3). */
export const SOLAR_DEFAULTS = {
  wattPeakPerPanel: 400,
  azimuthDegrees: 180,
  tiltDegrees: 35,
  shadingPercent: 0,
  yieldSource: 'station',
} as const;

/** Where the yield comes from: measured radiation of the station, or the standard profile. */
export const YIELD_SOURCES = ['station', 'standard'] as const;
export type YieldSource = (typeof YIELD_SOURCES)[number];

export const SolarSettingsSchema = z
  .object({
    panels: z.number().int().min(1).max(200),
    /** Power of one panel in Wp. */
    wattPeakPerPanel: z
      .number()
      .finite()
      .min(50)
      .max(1000)
      .default(SOLAR_DEFAULTS.wattPeakPerPanel),
    /** Compass direction the panels face: 0 = north, 90 = east, 180 = south. */
    azimuthDegrees: z.number().finite().min(0).lt(360).default(SOLAR_DEFAULTS.azimuthDegrees),
    /** 0 = flat, 90 = vertical. */
    tiltDegrees: z.number().finite().min(0).max(90).default(SOLAR_DEFAULTS.tiltDegrees),
    /** Share of the yield lost to shade. */
    shadingPercent: z.number().finite().min(0).max(100).default(SOLAR_DEFAULTS.shadingPercent),
    yieldSource: z.enum(YIELD_SOURCES).default(SOLAR_DEFAULTS.yieldSource),
    /** Price of the installation including VAT. */
    priceEur: z.number().finite().min(0).max(200_000),
    /** Optional battery working together with the panels; same fields as the battery analysis. */
    battery: BatterySettingsSchema.optional(),
  })
  .strict();
export type SolarSettings = z.infer<typeof SolarSettingsSchema>;

/** Total installed power in kWp. */
export const installedKwp = (s: Pick<SolarSettings, 'panels' | 'wattPeakPerPanel'>): number =>
  (s.panels * s.wattPeakPerPanel) / 1000;

export const SolarSettingsResponseSchema = z.object({
  settings: SolarSettingsSchema.nullable(),
  version: z.number().int().min(0),
  updatedAt: z.string().nullable(),
});
export type SolarSettingsResponse = z.infer<typeof SolarSettingsResponseSchema>;
