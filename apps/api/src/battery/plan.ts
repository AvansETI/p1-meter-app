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

/** One quarter for the self-consumption plan (design 2026-12-23 price-aware self-consumption §3). */
export interface SelfQuarter {
  /** Surplus that may be stored, and use that may be covered (kWh at the meter). */
  surplus: number;
  use: number;
  /** What one more imported kWh costs and one more fed-in kWh earns; undefined = no plan here. */
  buy?: number;
  sell?: number;
}

/** Request of one quarter; undefined where the plan has no say (the strategy then self-consumes). */
export type SelfAction = { charge: number; discharge: number } | undefined;

const SELF_LEVELS = 100;

/**
 * Plans one day of price-aware self-consumption: the battery only stores own surplus and only
 * covers own use. In a linear price world the best move per quarter is all or nothing, so each
 * quarter chooses between idling, storing as much surplus as fits, and covering as much use as
 * the battery holds; the value of the rest of the day is a table over the state of charge, read
 * with interpolation. `terminalPrice` values what is left at the end of the day (EUR per kWh
 * delivered); ties go to idling.
 */
export function planSelf(
  physics: BatteryPhysics,
  soc: number,
  quarters: ReadonlyArray<SelfQuarter>,
  terminalPrice: number,
): SelfAction[] {
  const { usableKwh, eta, chargeMaxKwh, dischargeMaxKwh } = physics;
  const n = quarters.length;
  if (usableKwh <= 0 || n === 0) return Array.from({ length: n }, () => undefined);

  const step = usableKwh / SELF_LEVELS;
  const width = SELF_LEVELS + 1;
  const value = (table: Float64Array, s: number) => {
    const x = Math.min(SELF_LEVELS, Math.max(0, s / step));
    const i = Math.min(SELF_LEVELS - 1, Math.floor(x));
    return table[i]! + (table[i + 1]! - table[i]!) * (x - i);
  };
  /** Best move from `s` in quarter `q`, with the value of what follows in `next`. */
  const best = (q: SelfQuarter, s: number, next: Float64Array) => {
    let top = value(next, s);
    let action: SelfAction;
    if (q.buy === undefined || q.sell === undefined) return { top, action };
    const charge = Math.min(q.surplus, chargeMaxKwh, (usableKwh - s) / eta);
    if (charge > 1e-9) {
      const v = -charge * q.sell + value(next, s + charge * eta);
      if (v > top + 1e-12) {
        top = v;
        action = { charge, discharge: 0 };
      }
    }
    const discharge = Math.min(q.use, dischargeMaxKwh, s * eta);
    if (discharge > 1e-9) {
      const v = discharge * q.buy + value(next, s - discharge / eta);
      if (v > top + 1e-12) {
        top = v;
        action = { charge: 0, discharge };
      }
    }
    return { top, action };
  };

  const tables: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(width));
  for (let i = 0; i < width; i++) tables[n]![i] = terminalPrice * i * step * eta;
  for (let t = n - 1; t >= 0; t--) {
    for (let i = 0; i < width; i++) {
      tables[t]![i] = best(quarters[t]!, i * step, tables[t + 1]!).top;
    }
  }

  // Walk the day from the real state of charge.
  let level = Math.min(usableKwh, Math.max(0, soc));
  return quarters.map((q, t) => {
    const { action } = best(q, level, tables[t + 1]!);
    if (action) level += action.charge * eta - action.discharge / eta;
    return action;
  });
}
