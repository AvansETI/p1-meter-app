import { BatterySettingsSchema } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import { physicsOf } from './executor';
import { MIN_SPREAD, planDay, planSelf, type SelfQuarter } from './plan';

// 2 kWh usable (capacity 2.5, DoD 80 %), 8 kW both ways = 2 kWh per quarter, no losses.
const lossless = physicsOf(
  BatterySettingsSchema.parse({
    capacityKwh: 2.5,
    depthOfDischargePercent: 80,
    purchaseEur: 1,
    roundTripEfficiencyPercent: 100,
    maxChargeW: 8000,
    maxDischargeW: 8000,
  }),
);
const lossy = physicsOf(
  BatterySettingsSchema.parse({
    capacityKwh: 2.5,
    depthOfDischargePercent: 80,
    purchaseEur: 1,
    roundTripEfficiencyPercent: 81,
    maxChargeW: 8000,
    maxDischargeW: 8000,
  }),
);

describe('planDay', () => {
  it('stays idle on flat prices', () => {
    const plan = planDay(lossless, 0, [0.2, 0.2, 0.2, 0.2], 4);
    expect(plan.actions).toEqual(['idle', 'idle', 'idle', 'idle']);
    expect(plan.threshold).toBeUndefined();
  });

  it('charges in the cheap quarter and delivers in the expensive one', () => {
    const plan = planDay(lossless, 0, [0.1, 0.3], 2);
    expect(plan.actions).toEqual(['charge', 'deliver']);
    expect(plan.energyKwh[0]).toBeCloseTo(2);
    expect(plan.energyKwh[1]).toBeCloseTo(2);
    expect(plan.threshold).toBeCloseTo(0.1);
  });

  it('does not trade for less than the minimum spread', () => {
    expect(planDay(lossless, 0, [0.1, 0.1 + MIN_SPREAD / 2], 2).actions).toEqual(['idle', 'idle']);
    expect(planDay(lossless, 0, [0.1, 0.1 + MIN_SPREAD * 2], 2).actions).toEqual([
      'charge',
      'deliver',
    ]);
  });

  it('makes the cycle pay for its losses', () => {
    // 81 % round trip: delivering at 0.14 earns 0.1134 per kWh charged at 0.10 + 0.02.
    expect(planDay(lossy, 0, [0.1, 0.14], 2).actions).toEqual(['idle', 'idle']);
    expect(planDay(lossy, 0, [0.1, 0.2], 2).actions).toEqual(['charge', 'deliver']);
  });

  it('waits for the cheapest and most expensive quarters', () => {
    const plan = planDay(lossless, 0, [0.2, 0.1, 0.25, 0.4, 0.3], 5);
    expect(plan.actions).toEqual(['idle', 'charge', 'idle', 'deliver', 'idle']);
  });

  it('plans today for tomorrow when tomorrow is dear', () => {
    const plan = planDay(lossless, 0, [0.1, 0.1, 0.4], 2);
    expect(plan.actions).toContain('charge');
    expect(plan.actions).not.toContain('deliver');
    expect(plan.actions).toHaveLength(2);
  });

  it('starts from the real state of charge', () => {
    expect(planDay(lossless, 2, [0.4, 0.1], 2).actions).toEqual(['deliver', 'idle']);
    expect(planDay(lossless, 0, [0.4, 0.1], 2).actions).toEqual(['idle', 'idle']);
  });

  it('does not trade in a quarter without a price, but can hold energy through it', () => {
    const plan = planDay(lossless, 0, [0.1, undefined, 0.4], 3);
    expect(plan.actions).toEqual(['charge', 'idle', 'deliver']);
    expect(planDay(lossless, 0, [undefined, 0.4], 2).actions).toEqual(['idle', 'idle']);
  });

  it('charges at a negative price and holds the energy when delivering earns nothing', () => {
    expect(planDay(lossless, 0, [-0.05, 0.0], 2).actions).toEqual(['charge', 'idle']);
    expect(planDay(lossless, 0, [-0.05, 0.3], 2).actions).toEqual(['charge', 'deliver']);
  });

  it('respects the power limits within one step', () => {
    const slow = physicsOf(
      BatterySettingsSchema.parse({
        capacityKwh: 10,
        purchaseEur: 1,
        maxChargeW: 2000,
        maxDischargeW: 800,
      }),
    );
    const prices = [
      ...Array.from({ length: 8 }, () => 0.05),
      ...Array.from({ length: 8 }, () => 0.5),
    ];
    const plan = planDay(slow, 0, prices, prices.length);
    for (const [i, action] of plan.actions.entries()) {
      const limit = action === 'charge' ? slow.chargeMaxKwh : slow.dischargeMaxKwh;
      if (action !== 'idle') expect(plan.energyKwh[i]!).toBeLessThanOrEqual(limit * 1.2);
    }
    expect(plan.actions).toContain('charge');
    expect(plan.actions).toContain('deliver');
  });

  it('copes with no capacity and an empty day', () => {
    expect(planDay({ ...lossless, usableKwh: 0 }, 0, [0.1, 0.4], 2).actions).toEqual([
      'idle',
      'idle',
    ]);
    expect(planDay(lossless, 0, [], 0)).toEqual({ actions: [], energyKwh: [] });
  });

  it('is deterministic', () => {
    const prices = Array.from({ length: 192 }, (_, i) => 0.2 + 0.1 * Math.sin(i / 7));
    expect(planDay(lossy, 1, prices, 96)).toEqual(planDay(lossy, 1, prices, 96));
  });

  it('plans a full day of 96 quarters well within a few milliseconds', () => {
    const prices = Array.from({ length: 192 }, (_, i) => 0.2 + 0.1 * Math.sin(i / 7));
    const start = performance.now();
    for (let i = 0; i < 20; i++) planDay(lossy, 1, prices, 96);
    expect((performance.now() - start) / 20).toBeLessThan(50);
  });
});

describe('planSelf (price-aware self-consumption)', () => {
  const quarter = (
    surplus: number,
    use: number,
    buy: number | undefined,
    sell: number | undefined,
  ): SelfQuarter => ({ surplus, use, ...(buy !== undefined && { buy, sell }) });

  it('feeds in at the good price and stores at the low price', () => {
    const plan = planSelf(
      lossless,
      0,
      [quarter(1, 0, 0.3, 0.2), quarter(1, 0, 0.3, 0.02), quarter(0, 1, 0.3, 0.02)],
      0,
    );
    expect(plan[0]).toBeUndefined();
    expect(plan[1]).toEqual({ charge: 1, discharge: 0 });
    expect(plan[2]).toEqual({ charge: 0, discharge: 1 });
  });

  it('stores everything at equal prices, like strategy 1', () => {
    const plan = planSelf(lossless, 0, [quarter(1, 0, 0.3, 0.1), quarter(0, 1, 0.3, 0.1)], 0);
    expect(plan[0]).toEqual({ charge: 1, discharge: 0 });
    expect(plan[1]).toEqual({ charge: 0, discharge: 1 });
  });

  it('stores at a negative sell price, because feeding in costs money', () => {
    const plan = planSelf(lossless, 0, [quarter(1, 0, 0.3, -0.05)], 0);
    expect(plan[0]).toEqual({ charge: 1, discharge: 0 });
  });

  it('does nothing without a price in that quarter and respects the limits', () => {
    const plan = planSelf(
      lossy,
      0,
      [quarter(5, 0, undefined, undefined), quarter(5, 0, 0.3, 0)],
      0.3,
    );
    expect(plan[0]).toBeUndefined();
    expect(plan[1]!.charge).toBeLessThanOrEqual(lossy.chargeMaxKwh);
    expect(plan[1]!.charge * lossy.eta).toBeLessThanOrEqual(lossy.usableKwh + 1e-9);
  });

  it('values what is left at the end of the day', () => {
    const none = planSelf(lossless, 0, [quarter(1, 0, 0.3, 0.1)], 0);
    expect(none[0]).toBeUndefined();
    const kept = planSelf(lossless, 0, [quarter(1, 0, 0.3, 0.1)], 0.3);
    expect(kept[0]).toEqual({ charge: 1, discharge: 0 });
  });
});
