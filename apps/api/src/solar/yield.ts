import { installedKwp, type SolarSettings } from '@p1/shared';
import { zonedDate } from '../time';
import { planeEnergy, solarPosition } from './sun';

/**
 * Yield of a solar installation per quarter hour (docs/design/2026-12-23-solar-panels.md §4):
 * from measured radiation of a station, or from the standard profile.
 */

const QUARTER_MS = 900_000;
const HOUR_MS = 3_600_000;

/** Losses of temperature, inverter and cables; applied to the plane irradiation of measured radiation. */
export const PERFORMANCE_RATIO = 0.85;
/** kWh per kWp per year of an installation facing south at 35° in the Netherlands (standard profile). */
export const SPECIFIC_YIELD = 900;
/** Where the standard profile is placed: De Bilt. */
export const STANDARD_PLACE = { lat: 52.1, lon: 5.18 } as const;

/** Mean clearness index (global radiation over extraterrestrial) per month in the Netherlands. */
const MONTHLY_CLEARNESS = [0.3, 0.35, 0.4, 0.43, 0.46, 0.46, 0.46, 0.45, 0.42, 0.36, 0.3, 0.27];

const CLEAR_CLEARNESS = 0.65;
const OVERCAST_CLEARNESS = 0.2;

export interface Place {
  lat: number;
  lon: number;
}

/** Radiation of one hour: global horizontal energy in kWh/m², hour starting at `startMs`. */
export interface RadiationHour {
  startMs: number;
  ghiKwh: number;
}

/** J/cm² per hour (KNMI variable Q) to kWh/m². */
export const joulePerCm2ToKwhPerM2 = (q: number) => q / 360;

/** Sun heights at the middle of the four quarters of an hour, as weights summing to 1 (or 0 at night). */
function quarterWeights(hourStartMs: number, place: Place): number[] {
  const weights = [0, 1, 2, 3].map((i) =>
    Math.max(
      0,
      Math.sin(
        solarPosition(hourStartMs + i * QUARTER_MS + QUARTER_MS / 2, place.lat, place.lon)
          .elevation,
      ),
    ),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  return total > 0 ? weights.map((w) => w / total) : [0, 0, 0, 0];
}

/**
 * Plane irradiation (kWh/m²) of the four quarters of a measured hour: the hour is transposed to
 * the panel plane with the sun in the middle of the hour, then spread over the quarters by the
 * height of the sun, so the quarters add up to the hour.
 */
export function measuredQuarters(
  hour: RadiationHour,
  place: Place,
  azimuthDegrees: number,
  tiltDegrees: number,
): number[] {
  const sun = solarPosition(hour.startMs + HOUR_MS / 2, place.lat, place.lon);
  const plane = planeEnergy(hour.ghiKwh, 1, sun, azimuthDegrees, tiltDegrees);
  return quarterWeights(hour.startMs, place).map((w) => plane * w);
}

/** Plane irradiation (kWh/m²) of one quarter on a typical day of its month (clearness of the month). */
function standardQuarter(
  startMs: number,
  place: Place,
  azimuthDegrees: number,
  tiltDegrees: number,
): number {
  const sun = solarPosition(startMs + QUARTER_MS / 2, place.lat, place.lon);
  if (sun.elevation <= 0) return 0;
  const month = zonedDate(new Date(startMs)).month;
  const extra = 1.367 * (1 + 0.033 * Math.cos((2 * Math.PI * sun.dayOfYear) / 365));
  const mean = MONTHLY_CLEARNESS[month - 1]!;
  // A month mixes clear and dull hours; Erbs on the monthly mean would make everything diffuse.
  // So the quarter is a blend of a clear and an overcast state with the same mean clearness.
  const clear = Math.min(
    1,
    Math.max(0, (mean - OVERCAST_CLEARNESS) / (CLEAR_CLEARNESS - OVERCAST_CLEARNESS)),
  );
  const ghi = (kt: number) => kt * extra * Math.sin(sun.elevation) * 0.25;
  return (
    clear * planeEnergy(ghi(CLEAR_CLEARNESS), 0.25, sun, azimuthDegrees, tiltDegrees) +
    (1 - clear) * planeEnergy(ghi(OVERCAST_CLEARNESS), 0.25, sun, azimuthDegrees, tiltDegrees)
  );
}

/** Yearly plane irradiation (kWh/m²) of the standard profile for an orientation, over 2026. */
function standardYear(azimuthDegrees: number, tiltDegrees: number): number {
  let total = 0;
  const first = Date.UTC(2026, 0, 1);
  for (let day = 0; day < 365; day++) {
    for (let q = 0; q < 96; q++) {
      total += standardQuarter(
        first + day * 86_400_000 + q * QUARTER_MS,
        STANDARD_PLACE,
        azimuthDegrees,
        tiltDegrees,
      );
    }
  }
  return total;
}

const yearCache = new Map<string, number>();
const cachedYear = (azimuthDegrees: number, tiltDegrees: number) => {
  const key = `${azimuthDegrees}|${tiltDegrees}`;
  let value = yearCache.get(key);
  if (value === undefined) {
    value = standardYear(azimuthDegrees, tiltDegrees);
    yearCache.set(key, value);
  }
  return value;
};

/** Yield of an orientation relative to the same installation facing south at 35° (the correction shown to the user). */
export const orientationFactor = (azimuthDegrees: number, tiltDegrees: number): number =>
  cachedYear(azimuthDegrees, tiltDegrees) / cachedYear(180, 35);

/**
 * kWh per kWp of one quarter in the standard profile: the plane irradiation of a typical day,
 * scaled so that south at 35° adds up to `SPECIFIC_YIELD` a year. Orientation, the daily shape
 * (east early, west late) and the seasons follow from the same transposition as measured radiation.
 */
export function standardKwhPerKwp(
  startMs: number,
  azimuthDegrees: number,
  tiltDegrees: number,
): number {
  return (
    (standardQuarter(startMs, STANDARD_PLACE, azimuthDegrees, tiltDegrees) * SPECIFIC_YIELD) /
    cachedYear(180, 35)
  );
}

/** Energy in kWh of an installation for a quarter, from the plane irradiation of measured radiation. */
export const measuredProductionKwh = (
  planeKwhPerM2: number,
  settings: Pick<SolarSettings, 'panels' | 'wattPeakPerPanel' | 'shadingPercent'>,
): number =>
  planeKwhPerM2 * installedKwp(settings) * PERFORMANCE_RATIO * (1 - settings.shadingPercent / 100);

/** Energy in kWh of an installation for a quarter of the standard profile. */
export const standardProductionKwh = (
  startMs: number,
  settings: Pick<
    SolarSettings,
    'panels' | 'wattPeakPerPanel' | 'shadingPercent' | 'azimuthDegrees' | 'tiltDegrees'
  >,
): number =>
  standardKwhPerKwp(startMs, settings.azimuthDegrees, settings.tiltDegrees) *
  installedKwp(settings) *
  (1 - settings.shadingPercent / 100);
