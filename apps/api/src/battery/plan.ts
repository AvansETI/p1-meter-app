import type { BatteryPhysics } from './executor';

/**
 * Price plan of strategies 2 and 3 (docs/design/2026-12-23-home-battery.md §5.4): a dynamic
 * programme over the day-ahead prices only, with the household use left out.
 */

/** A cycle must earn at least this much per charged kWh on top of its losses (EUR, excl. VAT). */
export const MIN_SPREAD = 0.02;

/** Target number of state-of-charge steps, and the most steps the programme will use. */
const TARGET_LEVELS = 40;
const MAX_LEVELS = 400;

export type PlanAction = 'charge' | 'deliver' | 'idle';

export interface DayPlan {
  /** One action per quarter of the planned day. */
  actions: PlanAction[];
  /** AC energy to charge or deliver in that quarter (kWh); 0 when idle. */
  energyKwh: number[];
  /** Highest price of a planned charge quarter; undefined without one (§5.3). */
  threshold?: number;
}

/**
 * Plans the first `todayLength` quarters of `prices` (today followed by the next day, if known).
 * A quarter without a price cannot be traded in. The start state is the real state of charge.
 */
export function planDay(
  physics: BatteryPhysics,
  soc: number,
  prices: ReadonlyArray<number | undefined>,
  todayLength: number,
): DayPlan {
  const idle: DayPlan = {
    actions: Array.from({ length: todayLength }, () => 'idle' as const),
    energyKwh: Array.from({ length: todayLength }, () => 0),
  };
  const { usableKwh, eta, chargeMaxKwh, dischargeMaxKwh } = physics;
  if (usableKwh <= 0 || todayLength === 0) return idle;

  let step = Math.min(
    usableKwh / TARGET_LEVELS,
    dischargeMaxKwh / eta / 2,
    (chargeMaxKwh * eta) / 2,
  );
  step = Math.max(step, usableKwh / MAX_LEVELS);
  const levels = Math.max(1, Math.round(usableKwh / step));
  step = usableKwh / levels;
  // Whole steps a quarter can move up (charging) and down (delivering); at least one.
  const up = Math.max(1, Math.round((chargeMaxKwh * eta) / step));
  const down = Math.max(1, Math.round(dischargeMaxKwh / eta / step));

  const width = levels + 1;
  const n = prices.length;
  const choice = new Int16Array(n * width);
  let next = new Float64Array(width);
  let current = new Float64Array(width);
  for (let t = n - 1; t >= 0; t--) {
    const price = prices[t];
    for (let i = 0; i < width; i++) {
      let best = next[i]!;
      let bestJ = i;
      if (price !== undefined) {
        for (let j = i + 1; j <= Math.min(levels, i + up); j++) {
          const value = -(price + MIN_SPREAD) * (((j - i) * step) / eta) + next[j]!;
          if (value > best + 1e-12) {
            best = value;
            bestJ = j;
          }
        }
        for (let j = i - 1; j >= Math.max(0, i - down); j--) {
          const value = price * (i - j) * step * eta + next[j]!;
          if (value > best + 1e-12) {
            best = value;
            bestJ = j;
          }
        }
      }
      current[i] = best;
      choice[t * width + i] = bestJ;
    }
    [next, current] = [current, next];
  }

  let level = Math.min(levels, Math.max(0, Math.round(soc / step)));
  const plan: DayPlan = { actions: [], energyKwh: [] };
  for (let t = 0; t < todayLength; t++) {
    const j = choice[t * width + level]!;
    if (j > level) {
      plan.actions.push('charge');
      plan.energyKwh.push(((j - level) * step) / eta);
      const price = prices[t]!;
      plan.threshold = plan.threshold === undefined ? price : Math.max(plan.threshold, price);
    } else if (j < level) {
      plan.actions.push('deliver');
      plan.energyKwh.push((level - j) * step * eta);
    } else {
      plan.actions.push('idle');
      plan.energyKwh.push(0);
    }
    level = j;
  }
  return plan;
}
