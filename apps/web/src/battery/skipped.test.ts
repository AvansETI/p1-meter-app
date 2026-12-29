import { describe, expect, it } from 'vitest';
import { groupSkipped } from './skipped';

describe('groupSkipped', () => {
  it('joins consecutive days with the same reason, in any order', () => {
    const ranges = groupSkipped([
      { day: '2023-03-03', reason: 'no-price' },
      { day: '2023-03-01', reason: 'no-price' },
      { day: '2023-03-02', reason: 'no-price' },
      { day: '2023-03-04', reason: 'no-tariff' },
      { day: '2023-03-06', reason: 'no-tariff' },
    ]);
    expect(ranges).toEqual([
      { from: '2023-03-01', to: '2023-03-03', reason: 'no-price', days: 3 },
      { from: '2023-03-04', to: '2023-03-04', reason: 'no-tariff', days: 1 },
      { from: '2023-03-06', to: '2023-03-06', reason: 'no-tariff', days: 1 },
    ]);
  });

  it('crosses month and year ends', () => {
    expect(
      groupSkipped([
        { day: '2023-12-31', reason: 'no-usage' },
        { day: '2024-01-01', reason: 'no-usage' },
      ]),
    ).toHaveLength(1);
  });
});
