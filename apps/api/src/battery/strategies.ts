import type { BatteryStrategyId } from '@p1/shared';
import type { QuarterUsage } from '../costs/engine';
import type { BatteryRequest } from './executor';
import type { DayPlan, SelfAction } from './plan';

export interface StrategyContext {
  soc: number;
  /** Index of the quarter in its day. */
  index: number;
  /** Price plan of the day; only for strategies that ask for one. */
  plan?: DayPlan;
  /**
   * Stored energy (kWh) that grid charging leaves free for the sun: the mean daily export of the
   * previous 7 days, capped at the usable capacity (§5.3).
   */
  reserveKwh: number;
  /** Price-aware self-consumption plan of the day, per quarter; only for strategies that ask. */
  selfPlan?: SelfAction[];
  usableKwh: number;
  eta: number;
}

/** A strategy turns one quarter of household flows into a request (design 2026-12-23 §5). */
export type Strategy = (quarter: QuarterUsage, context: StrategyContext) => BatteryRequest;

export interface StrategyDefinition {
  /** Whether the day-ahead price plan is made and passed in the context. */
  plan: boolean;
  /** Whether the price-aware self-consumption plan is made (dynamic contracts only). */
  selfPlan?: boolean;
  run: Strategy;
}

/** Strategy 1: cover all import, store all export; no prices (§5.1). */
export const selfConsumption: Strategy = (quarter) => ({
  discharge: quarter.importKwh,
  charge: quarter.exportKwh,
});

/** Strategy 2: follow the price plan and ignore the house (§5.2). */
export const trading: Strategy = (_quarter, { plan, index }) => {
  const energy = plan?.energyKwh[index] ?? 0;
  const action = plan?.actions[index];
  if (action === 'charge') return { charge: energy, discharge: 0 };
  if (action === 'deliver') return { charge: 0, discharge: energy };
  return { charge: 0, discharge: 0 };
};

/**
 * Strategy 3: self-consumption plus grid charging in the planned cheap quarters (§5.3). Grid
 * charging leaves room for the sun, and the battery is not emptied for the house in quarters
 * cheaper than the day's charge threshold.
 */
export const selfConsumptionCheap: Strategy = (quarter, context) => {
  const { plan, index, soc, usableKwh, eta, reserveKwh } = context;
  if (plan?.actions[index] === 'charge') {
    const room = Math.max(0, (usableKwh - reserveKwh - soc) / eta);
    return {
      charge: Math.max(quarter.exportKwh, Math.min(plan.energyKwh[index]!, room)),
      discharge: 0,
    };
  }
  const threshold = plan?.threshold;
  const held = threshold !== undefined && quarter.price !== undefined && quarter.price < threshold;
  return { charge: quarter.exportKwh, discharge: held ? 0 : quarter.importKwh };
};

/**
 * Strategy 4: self-consumption where the plan decides in which quarters surplus is stored and
 * stored energy covers the use; quarters without a plan self-consume as in strategy 1.
 */
export const selfConsumptionPrice: Strategy = (quarter, context) =>
  context.selfPlan?.[context.index] ?? selfConsumption(quarter, context);

export const STRATEGIES: Record<BatteryStrategyId, StrategyDefinition> = {
  self: { plan: false, run: selfConsumption },
  trade: { plan: true, run: trading },
  'self-cheap': { plan: true, run: selfConsumptionCheap },
  'self-price': { plan: false, selfPlan: true, run: selfConsumptionPrice },
};
