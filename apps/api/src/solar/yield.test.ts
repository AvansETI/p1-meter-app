import { describe, expect, it } from 'vitest';
import { planeEnergy, solarPosition } from './sun';
import {
  PERFORMANCE_RATIO,
  SPECIFIC_YIELD,
  STANDARD_PLACE,
  joulePerCm2ToKwhPerM2,
  measuredProductionKwh,
  measuredQuarters,
  orientationFactor,
  standardKwhPerKwp,
  standardProductionKwh,
} from './yield';

const DEG = 180 / Math.PI;
const { lat, lon } = STANDARD_PLACE;
const DAY = 86_400_000;
const QUARTER = 900_000;

/** Sum of the standard profile over 2026, kWh per kWp. */
function yearTotal(azimuth: number, tilt: number): number {
  let total = 0;
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += QUARTER) {
    total += standardKwhPerKwp(t, azimuth, tilt);
  }
  return total;
}

describe('solarPosition', () => {
  it('stands highest at the summer solstice, due south, about 61° high', () => {
    // Solar noon at 5.18°E on 21 June is about 11:15 UTC.
    const sun = solarPosition(Date.UTC(2026, 5, 21, 11, 40), lat, lon);
    expect(sun.elevation * DEG).toBeGreaterThan(60);
    expect(sun.elevation * DEG).toBeLessThan(62);
    expect(Math.abs(sun.azimuth * DEG - 180)).toBeLessThan(3);
  });

  it('is only about 14° high at the winter solstice and below the horizon at midnight', () => {
    const noon = solarPosition(Date.UTC(2026, 11, 21, 11, 40), lat, lon);
    expect(noon.elevation * DEG).toBeGreaterThan(13);
    expect(noon.elevation * DEG).toBeLessThan(15.5);
    expect(solarPosition(Date.UTC(2026, 11, 21, 23, 0), lat, lon).elevation).toBeLessThan(0);
  });

  it('is in the east in the morning and in the west in the afternoon', () => {
    expect(solarPosition(Date.UTC(2026, 5, 21, 6, 0), lat, lon).azimuth * DEG).toBeLessThan(120);
    expect(solarPosition(Date.UTC(2026, 5, 21, 17, 0), lat, lon).azimuth * DEG).toBeGreaterThan(
      240,
    );
  });
});

describe('planeEnergy', () => {
  const noon = solarPosition(Date.UTC(2026, 2, 21, 11, 15), lat, lon);

  it('gives nothing without radiation or with the sun down', () => {
    expect(planeEnergy(0, 1, noon, 180, 35)).toBe(0);
    const night = solarPosition(Date.UTC(2026, 2, 21, 23, 0), lat, lon);
    expect(planeEnergy(0.5, 1, night, 180, 35)).toBe(0);
  });

  it('a flat plane receives the horizontal radiation plus nothing from the ground', () => {
    expect(planeEnergy(0.6, 1, noon, 180, 0)).toBeCloseTo(0.6, 6);
  });

  it('at the equinox a south plane tilted to the latitude beats a flat one at noon', () => {
    expect(planeEnergy(0.6, 1, noon, 180, 38)).toBeGreaterThan(planeEnergy(0.6, 1, noon, 180, 0));
  });

  it('a north-facing plane gets less than a south-facing one', () => {
    expect(planeEnergy(0.6, 1, noon, 0, 35)).toBeLessThan(planeEnergy(0.6, 1, noon, 180, 35));
  });
});

describe('measured radiation', () => {
  const hourStart = Date.UTC(2026, 5, 21, 10, 0);

  it('spreads an hour over its quarters, adding up to the plane energy of the hour', () => {
    const quarters = measuredQuarters({ startMs: hourStart, ghiKwh: 0.8 }, STANDARD_PLACE, 180, 35);
    expect(quarters).toHaveLength(4);
    const sun = solarPosition(hourStart + 1_800_000, lat, lon);
    expect(quarters.reduce((a, b) => a + b, 0)).toBeCloseTo(planeEnergy(0.8, 1, sun, 180, 35), 9);
  });

  it('gives zero at night', () => {
    const night = measuredQuarters(
      { startMs: Date.UTC(2026, 5, 21, 23, 0), ghiKwh: 0 },
      STANDARD_PLACE,
      180,
      35,
    );
    expect(night).toEqual([0, 0, 0, 0]);
  });

  it('converts KNMI J/cm² to kWh/m²', () => {
    expect(joulePerCm2ToKwhPerM2(360)).toBe(1);
  });

  it('scales with the installed power, the performance ratio and the shading', () => {
    const base = { panels: 10, wattPeakPerPanel: 400, shadingPercent: 0 };
    expect(measuredProductionKwh(0.5, base)).toBeCloseTo(0.5 * 4 * PERFORMANCE_RATIO);
    expect(measuredProductionKwh(0.5, { ...base, shadingPercent: 25 })).toBeCloseTo(
      0.5 * 4 * PERFORMANCE_RATIO * 0.75,
    );
  });
});

describe('standard profile', () => {
  it('adds up to the specific yield for south at 35°', () => {
    expect(yearTotal(180, 35)).toBeCloseTo(SPECIFIC_YIELD, 3);
  });

  it('has its yield in summer and little in winter', () => {
    const month = (m: number) => {
      let total = 0;
      for (let t = Date.UTC(2026, m, 1); t < Date.UTC(2026, m + 1, 1); t += QUARTER) {
        total += standardKwhPerKwp(t, 180, 35);
      }
      return total;
    };
    expect(month(5) / SPECIFIC_YIELD).toBeGreaterThan(0.11);
    expect(month(5) / SPECIFIC_YIELD).toBeLessThan(0.16);
    expect(month(11) / SPECIFIC_YIELD).toBeLessThan(0.04);
  });

  it('east and west of the same tilt give the same yearly yield and mirrored days', () => {
    expect(orientationFactor(90, 35)).toBeCloseTo(orientationFactor(270, 35), 2);
    const day = Date.UTC(2026, 5, 21);
    const morning = (az: number) => {
      let total = 0;
      for (let t = day; t < day + DAY / 2 - 3_600_000; t += QUARTER) {
        total += standardKwhPerKwp(t, az, 35);
      }
      return total;
    };
    expect(morning(90)).toBeGreaterThan(morning(270));
  });

  it('south at 35° is the best, with plausible factors for other roofs', () => {
    expect(orientationFactor(180, 35)).toBe(1);
    expect(orientationFactor(90, 35)).toBeGreaterThan(0.78);
    expect(orientationFactor(90, 35)).toBeLessThan(0.92);
    expect(orientationFactor(180, 0)).toBeGreaterThan(0.82);
    expect(orientationFactor(180, 0)).toBeLessThan(0.95);
    expect(orientationFactor(0, 35)).toBeLessThan(0.7);
  });

  it('scales with installed power and shading, and is 0 at night', () => {
    const settings = {
      panels: 10,
      wattPeakPerPanel: 400,
      shadingPercent: 0,
      azimuthDegrees: 180,
      tiltDegrees: 35,
    };
    const noon = Date.UTC(2026, 5, 21, 11, 0);
    expect(standardProductionKwh(noon, settings)).toBeCloseTo(standardKwhPerKwp(noon, 180, 35) * 4);
    expect(standardProductionKwh(noon, { ...settings, shadingPercent: 50 })).toBeCloseTo(
      standardProductionKwh(noon, settings) / 2,
    );
    expect(standardProductionKwh(Date.UTC(2026, 5, 21, 23, 0), settings)).toBe(0);
  });
});
