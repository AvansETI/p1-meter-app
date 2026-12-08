import { describe, expect, it } from 'vitest';
import { plausibleIncrease } from './steps';

const W = 5 * 60_000;
const series = (values: number[]) => values.map((value, i) => ({ time: i * W, value }));

describe('plausibleIncrease', () => {
  it('sums the steps of a normal counter', () => {
    expect(plausibleIncrease('energy_consumed', series([100, 100.5, 101, 101.2]))).toBeCloseTo(1.2);
  });

  it('skips a jump up and continues from the new value', () => {
    expect(plausibleIncrease('energy_consumed', series([10, 10.2, 54_000, 54_000.3]))).toBeCloseTo(
      0.5,
    );
  });

  it('skips a jump down and continues from the new value', () => {
    expect(plausibleIncrease('energy_produced', series([54_000, 54_000.2, 20, 20.3]))).toBeCloseTo(
      0.5,
    );
  });

  it('keeps real use after a pause: the limit grows with the elapsed time', () => {
    const points = [
      { time: 0, value: 10 },
      { time: 4 * 3_600_000, value: 110 }, // 100 kWh in 4 h is below 55 kW
    ];
    expect(plausibleIncrease('energy_consumed', points)).toBe(100);
  });

  it('uses the gas limit for gas', () => {
    expect(plausibleIncrease('gas_delivered', series([5, 5.1, 15]))).toBeCloseTo(0.1);
  });

  it('is 0 for fewer than two points', () => {
    expect(plausibleIncrease('energy_consumed', series([5]))).toBe(0);
    expect(plausibleIncrease('energy_consumed', [])).toBe(0);
  });
});
