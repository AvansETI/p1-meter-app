/** Sun position and the irradiation on a tilted plane (docs/design/2026-12-23-solar-panels.md §4). */

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

export interface Sun {
  /** Height above the horizon in radians; at or below 0 the sun is down. */
  elevation: number;
  /** Compass direction in radians: 0 = north, π/2 = east, π = south. */
  azimuth: number;
  /** Day of the year, 1 to 366 (UTC). */
  dayOfYear: number;
}

const dayOfYear = (date: Date) =>
  Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 0)) / DAY_MS);

/** Position of the sun at an instant for a place (NOAA approximation, good to a fraction of a degree). */
export function solarPosition(instantMs: number, lat: number, lon: number): Sun {
  const date = new Date(instantMs);
  const n = dayOfYear(date);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (n - 1 + (hours - 12) / 24);
  const equationOfTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const declination =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const solarMinutes = hours * 60 + equationOfTime + 4 * lon;
  const hourAngle = (solarMinutes / 4 - 180) * RAD;
  const phi = lat * RAD;
  const sinElevation =
    Math.sin(phi) * Math.sin(declination) +
    Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle);
  const elevation = Math.asin(Math.max(-1, Math.min(1, sinElevation)));
  const azimuth =
    Math.atan2(
      Math.sin(hourAngle),
      Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi),
    ) + Math.PI;
  return { elevation, azimuth, dayOfYear: n };
}

/** Solar constant corrected for the distance to the sun, in kW/m². */
const extraterrestrial = (day: number) => 1.367 * (1 + 0.033 * Math.cos((2 * Math.PI * day) / 365));

/** Share of diffuse light in the global radiation for a clearness index (Erbs). */
function diffuseFraction(kt: number): number {
  if (kt <= 0.22) return 1 - 0.09 * kt;
  if (kt <= 0.8)
    return 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
  return 0.165;
}

const ALBEDO = 0.2;
/** Below this height the ratio beam-on-plane to beam-on-horizontal is capped (5 degrees). */
const MIN_ELEVATION_FOR_BEAM = 5 * RAD;

/**
 * Energy on a tilted plane in kWh/m² for `ghiKwh` of global horizontal radiation over `hours`,
 * with the sun at `sun`: Erbs splits beam and diffuse, the diffuse part is isotropic, plus the
 * light reflected from the ground. Azimuth and tilt are in degrees (0 = north, 180 = south).
 */
export function planeEnergy(
  ghiKwh: number,
  hours: number,
  sun: Sun,
  azimuthDegrees: number,
  tiltDegrees: number,
): number {
  if (ghiKwh <= 0 || sun.elevation <= 0) return 0;
  const sinE = Math.sin(sun.elevation);
  const kt = Math.min(1, ghiKwh / hours / (extraterrestrial(sun.dayOfYear) * sinE));
  const diffuse = diffuseFraction(kt) * ghiKwh;
  const beam = ghiKwh - diffuse;
  const tilt = tiltDegrees * RAD;
  const cosIncidence =
    sinE * Math.cos(tilt) +
    Math.cos(sun.elevation) * Math.sin(tilt) * Math.cos(sun.azimuth - azimuthDegrees * RAD);
  const beamRatio = Math.max(0, cosIncidence) / Math.max(sinE, Math.sin(MIN_ELEVATION_FOR_BEAM));
  return (
    beam * beamRatio +
    (diffuse * (1 + Math.cos(tilt))) / 2 +
    (ghiKwh * ALBEDO * (1 - Math.cos(tilt))) / 2
  );
}
