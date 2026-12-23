import type { DayUsage, QuarterUsage } from '../costs/engine';
import { executeQuarter, type BatteryPhysics } from './executor';
import { planDay, planSelf, type SelfAction } from './plan';
import type { StrategyDefinition } from './strategies';

export type SkipReason = 'no-price' | 'no-usage';

/**
 * A day is skipped for every strategy and the baseline when no quarter has usage, or a quarter
 * with usage has no price (design 2026-12-23 §4.4).
 */
export function skipReason(day: DayUsage): SkipReason | undefined {
  const known = day.quarters.filter((q): q is QuarterUsage => q !== null);
  if (known.length === 0) return 'no-usage';
  return known.some((q) => q.price === undefined) ? 'no-price' : undefined;
}

export interface SimulatedDay {
  /** The day with the meter flows after the battery. */
  usage: DayUsage;
  chargedKwh: number;
  deliveredKwh: number;
}

/** Days of past export that set the room kept free for the sun (§5.3). */
const RESERVE_DAYS = 7;

const exportOf = (day: DayUsage) =>
  day.quarters.reduce((total, q) => total + (q?.exportKwh ?? 0), 0);

/**
 * Runs the battery over consecutive days in order, starting empty. Unknown quarters and skipped
 * days leave the state of charge unchanged. A strategy with a price plan gets a new plan every
 * day from the real state of charge, over that day and the next (§5.4); a quarter without a
 * known price is not traded in, and neither is a day whose tariff is not dynamic.
 */
export function simulateDays(
  days: DayUsage[],
  physics: BatteryPhysics,
  strategy: StrategyDefinition,
  skipped: ReadonlySet<string>,
  dayKey: (day: DayUsage) => string,
  /** Whether prices drive the plan on this day: only a dynamic contract rewards trading. */
  priced: (day: DayUsage) => boolean = () => true,
  /** Marginal prices of a quarter for the price-aware self-consumption plan. */
  quote?: (day: DayUsage, quarter: QuarterUsage) => { buy: number; sell: number } | undefined,
): SimulatedDay[] {
  let soc = 0;
  return days.map((day, dayIndex) => {
    if (skipped.has(dayKey(day))) return { usage: day, chargedKwh: 0, deliveredKwh: 0 };

    let plan: ReturnType<typeof planDay> | undefined;
    if (strategy.plan) {
      const tomorrow = days[dayIndex + 1];
      // With a fixed tariff the market price changes nothing on the bill: no spread, no trading.
      const prices = [...day.quarters, ...(tomorrow?.quarters ?? [])].map((q, i) => {
        const owner = i < day.quarters.length ? day : tomorrow;
        return owner && priced(owner) ? q?.price : undefined;
      });
      plan = planDay(physics, soc, prices, day.quarters.length);
    }
    let selfPlan: SelfAction[] | undefined;
    if (strategy.selfPlan && quote) {
      const quotes = (d: DayUsage) => d.quarters.map((q) => (q ? quote(d, q) : undefined));
      const tomorrow = days[dayIndex + 1];
      const next = (tomorrow ? quotes(tomorrow) : []).flatMap((x) => (x ? [x.buy] : []));
      // What is left at the end of the day is worth tomorrow's mean import price.
      const terminal = next.length ? next.reduce((a, b) => a + b, 0) / next.length : 0;
      const today = quotes(day);
      selfPlan = planSelf(
        physics,
        soc,
        day.quarters.map((q, i) => ({
          surplus: q?.exportKwh ?? 0,
          use: q?.importKwh ?? 0,
          ...(today[i] && { buy: today[i].buy, sell: today[i].sell }),
        })),
        terminal,
      );
    }
    const past = days
      .slice(Math.max(0, dayIndex - RESERVE_DAYS), dayIndex)
      .filter((d) => !skipped.has(dayKey(d)));
    const reserveKwh = Math.min(
      physics.usableKwh,
      past.length
        ? (past.reduce((total, d) => total + exportOf(d), 0) / past.length) * physics.eta
        : 0,
    );

    let chargedKwh = 0;
    let deliveredKwh = 0;
    const quarters = day.quarters.map((q, index) => {
      if (!q) return null;
      const request = strategy.run(q, {
        soc,
        index,
        ...(plan && { plan }),
        ...(selfPlan && { selfPlan }),
        reserveKwh,
        usableKwh: physics.usableKwh,
        eta: physics.eta,
      });
      const out = executeQuarter(physics, soc, q.importKwh, q.exportKwh, request);
      soc = out.soc;
      chargedKwh += out.charge;
      deliveredKwh += out.discharge;
      return { ...q, importKwh: out.importKwh, exportKwh: out.exportKwh };
    });
    return { usage: { ...day, quarters }, chargedKwh, deliveredKwh };
  });
}
