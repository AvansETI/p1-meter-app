import type { BatteryStrategyId } from '@p1/shared';
import type { QuarterUsage } from '../costs/engine';
import type { BatteryRequest } from './executor';

/** A strategy turns one quarter of household flows into a request (design 2026-12-23 §5). */
export type Strategy = (quarter: QuarterUsage, soc: number) => BatteryRequest;

/** Strategy 1: cover all import, store all export; no prices (§5.1). */
export const selfConsumption: Strategy = (quarter) => ({
  discharge: quarter.importKwh,
  charge: quarter.exportKwh,
});

/** Strategies available in this build; the others follow with the price plan. */
export const STRATEGIES: Partial<Record<BatteryStrategyId, Strategy>> = {
  self: selfConsumption,
};
