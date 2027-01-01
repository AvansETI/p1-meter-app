import type { PriceSeries } from '@p1/shared';

export type PriceKey = 'buy' | 'sell' | 'gas';
export type PricePoints = PriceSeries['points'];

const SPLITS = 5;

export const hasPrice = (points: PricePoints | undefined, key: PriceKey) =>
  points?.some((point) => point[key] !== null) ?? false;

/** The price point that holds at `time` (ms): the last one starting at or before it. */
export function pointAt(points: PricePoints, time: number) {
  return points.findLast((point) => Date.parse(point.t) <= time);
}

/** Smallest "round" interval of at least `value`. */
function niceCeil(value: number): number {
  if (value <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => value <= s * unit * (1 + 1e-9)) ?? 10;
  return step * unit;
}

/** Axis ranges for two sets of values, with the zeros of both axes at the same height. */
export function alignedAxes(left: number[], right: number[]) {
  const extent = (values: number[]) => ({
    up: values.reduce((max, v) => Math.max(max, v), 0),
    down: values.reduce((max, v) => Math.max(max, -v), 0),
  });
  const sides = [extent(left), extent(right)];
  const share = Math.max(...sides.map(({ up, down }) => (down ? down / (up + down) : 0)));
  const below = share ? Math.min(Math.max(Math.round(share * SPLITS), 1), SPLITS - 1) : 0;
  const above = SPLITS - below;
  const [a, b] = sides.map(({ up, down }) => {
    const interval = niceCeil(Math.max(up / above, below ? down / below : 0));
    // Multiplying can leave digits such as 0.6000000000000001 in the labels.
    const clean = (v: number) => Number(v.toPrecision(12));
    return { min: clean(-below * interval), max: clean(above * interval), interval };
  });
  return { left: a!, right: b! };
}
