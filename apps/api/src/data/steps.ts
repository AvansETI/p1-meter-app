import { maxCounterStep } from '@p1/shared';

export const STEP_WINDOW_MS = 5 * 60_000;

/**
 * Increase of a counter from its last value per window (`time` = window start, ascending).
 * A step that goes down, or up by more than `maxCounterStep` allows for the elapsed time (a
 * replaced or re-based counter), is skipped; the new value is the baseline for the next step
 * (docs/design/2026-12-08-counter-jumps.md §3).
 */
export function plausibleIncrease(
  field: string,
  points: Array<{ time: number; value: number }>,
  windowMs = STEP_WINDOW_MS,
): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1]!;
    const point = points[i]!;
    const delta = point.value - previous.value;
    // The last values lie anywhere in their windows, so allow one extra window.
    const hours = (point.time - previous.time + windowMs) / 3_600_000;
    if (delta >= 0 && delta <= maxCounterStep(field, hours)) total += delta;
  }
  return total;
}
