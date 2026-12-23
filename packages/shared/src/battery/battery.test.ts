import { describe, expect, it } from 'vitest';
import { BATTERY_DEFAULTS, BatterySettingsSchema, usableCapacityKwh } from './settings';

const minimal = { capacityKwh: 5, purchaseEur: 3000 };

describe('BatterySettingsSchema', () => {
  it('fills in the defaults, DoD 90 %', () => {
    expect(BatterySettingsSchema.parse(minimal)).toEqual({
      ...minimal,
      depthOfDischargePercent: 90,
      roundTripEfficiencyPercent: 85,
      maxChargeW: BATTERY_DEFAULTS.maxChargeW,
      maxDischargeW: BATTERY_DEFAULTS.maxDischargeW,
    });
  });

  it('requires capacity and purchase price', () => {
    expect(BatterySettingsSchema.safeParse({ purchaseEur: 1 }).success).toBe(false);
    expect(BatterySettingsSchema.safeParse({ capacityKwh: 5 }).success).toBe(false);
  });

  it.each([
    { capacityKwh: 0.4 },
    { capacityKwh: 101 },
    { depthOfDischargePercent: 9 },
    { depthOfDischargePercent: 101 },
    { roundTripEfficiencyPercent: 49 },
    { roundTripEfficiencyPercent: 101 },
    { maxChargeW: 99 },
    { maxDischargeW: 20_001 },
    { purchaseEur: -1 },
    { capacityKwh: Number.NaN },
    { scenario: { compensationPerKwh: -0.1 } },
    { scenario: { feePerKwh: 1.1 } },
  ])('rejects %j', (bad) => {
    expect(BatterySettingsSchema.safeParse({ ...minimal, ...bad }).success).toBe(false);
  });

  it('rejects unknown keys, also in the scenario', () => {
    expect(BatterySettingsSchema.safeParse({ ...minimal, extra: 1 }).success).toBe(false);
    expect(BatterySettingsSchema.safeParse({ ...minimal, scenario: { x: 1 } }).success).toBe(false);
  });

  it('accepts the scenario overrides, a negative fee included', () => {
    const parsed = BatterySettingsSchema.parse({
      ...minimal,
      scenario: { compensationPerKwh: 0.05, feePerKwh: -0.02 },
    });
    expect(parsed.scenario).toEqual({ compensationPerKwh: 0.05, feePerKwh: -0.02 });
  });
});

describe('usableCapacityKwh', () => {
  it('is the nominal capacity times the depth of discharge', () => {
    const s = BatterySettingsSchema.parse({ ...minimal, capacityKwh: 10 });
    expect(usableCapacityKwh(s)).toBeCloseTo(9);
    expect(usableCapacityKwh({ ...s, depthOfDischargePercent: 100 })).toBeCloseTo(10);
  });
});
