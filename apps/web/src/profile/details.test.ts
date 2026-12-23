import { describe, expect, it } from 'vitest';
import { estimateHomeKwh, homeCharging, kwpOf } from './details';

describe('home charging', () => {
  it('estimates 19 kWh per 100 km', () => {
    expect(estimateHomeKwh(10000)).toBe(1900);
    expect(estimateHomeKwh(0)).toBe(0);
  });

  it('uses the entered kWh over the estimate, and the estimate once a distance is known', () => {
    expect(homeCharging({ ev: true }, { evKm: 12000 })).toEqual({ kwh: 2280, estimated: true });
    expect(homeCharging({ ev: true }, { evKm: 12000, evHomeKwh: 1500 })).toEqual({
      kwh: 1500,
      estimated: false,
    });
    expect(homeCharging({ ev: true }, {})).toBeUndefined();
  });

  it('is nothing without a car', () => {
    expect(homeCharging({ ev: false }, { evKm: 12000, evHomeKwh: 1500 })).toBeUndefined();
    expect(homeCharging({}, { evKm: 12000 })).toBeUndefined();
  });
});

describe('kwpOf', () => {
  it('multiplies panels and Wp per panel', () => {
    expect(kwpOf(10, 400)).toBe(4);
    expect(kwpOf(7, 375)).toBe(2.63);
    expect(kwpOf(undefined, 400)).toBeUndefined();
  });
});
