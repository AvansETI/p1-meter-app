import { describe, expect, it } from 'vitest';
import { SolarSettingsSchema, installedKwp } from './settings';

describe('installedKwp', () => {
  it('multiplies the panels by their power', () => {
    expect(installedKwp({ panels: 10, wattPeakPerPanel: 400 })).toBe(4);
    expect(installedKwp({ panels: 7, wattPeakPerPanel: 435 })).toBeCloseTo(3.045);
  });
});

describe('SolarSettingsSchema', () => {
  it('fills in the defaults', () => {
    expect(SolarSettingsSchema.parse({ panels: 8, priceEur: 0 })).toEqual({
      panels: 8,
      priceEur: 0,
      wattPeakPerPanel: 400,
      azimuthDegrees: 180,
      tiltDegrees: 35,
      shadingPercent: 0,
      yieldSource: 'station',
    });
  });
});
