import type { DayUsage, QuarterUsage } from '../costs/engine';
import { executeQuarter, type BatteryPhysics } from './executor';
import type { Strategy } from './strategies';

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

/**
 * Runs the battery over consecutive days in order, starting empty. Unknown quarters and skipped
 * days leave the state of charge unchanged.
 */
export function simulateDays(
  days: DayUsage[],
  physics: BatteryPhysics,
  strategy: Strategy,
  skipped: ReadonlySet<string>,
  dayKey: (day: DayUsage) => string,
): SimulatedDay[] {
  let soc = 0;
  return days.map((day) => {
    if (skipped.has(dayKey(day))) return { usage: day, chargedKwh: 0, deliveredKwh: 0 };
    let chargedKwh = 0;
    let deliveredKwh = 0;
    const quarters = day.quarters.map((q) => {
      if (!q) return null;
      const out = executeQuarter(physics, soc, q.importKwh, q.exportKwh, strategy(q, soc));
      soc = out.soc;
      chargedKwh += out.charge;
      deliveredKwh += out.discharge;
      return { ...q, importKwh: out.importKwh, exportKwh: out.exportKwh };
    });
    return { usage: { ...day, quarters }, chargedKwh, deliveredKwh };
  });
}
