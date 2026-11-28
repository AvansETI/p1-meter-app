import { describe, expect, it } from 'vitest';
import {
  convertPeriod,
  convertVat,
  exclToIncl,
  formatAmount,
  inclToExcl,
  PERIOD_DAYS,
} from './units';

describe('formatAmount', () => {
  it('shows at most 6 decimals with a decimal comma and no trailing zeros', () => {
    expect(formatAmount(0.1 + 0.2)).toBe('0,3');
    expect(formatAmount(1 / 3)).toBe('0,333333');
    expect(formatAmount(12)).toBe('12');
    expect(formatAmount(0)).toBe('0');
  });
});

describe('convertVat', () => {
  it('converts both ways', () => {
    expect(convertVat('1,21', 21, 'excl')).toBe('1');
    expect(convertVat('1', 21, 'incl')).toBe('1,21');
    expect(convertVat('0.5', 9, 'incl')).toBe('0,545');
  });

  it('round-trips', () => {
    expect(convertVat(convertVat('0,123456', 21, 'incl'), 21, 'excl')).toBe('0,123456');
  });

  it('keeps empty and unparsable input and zero', () => {
    expect(convertVat('', 21, 'incl')).toBe('');
    expect(convertVat('abc', 21, 'excl')).toBe('abc');
    expect(convertVat('0', 21, 'incl')).toBe('0');
  });

  it('exposes the number conversions', () => {
    expect(inclToExcl(exclToIncl(2, 21), 21)).toBeCloseTo(2, 10);
  });
});

describe('convertPeriod', () => {
  const { day, month, year } = PERIOD_DAYS;

  it('converts a day amount to month and year', () => {
    expect(convertPeriod('1', day, year)).toBe('365');
    expect(convertPeriod('0,365', day, month)).toBe('11,102083');
    expect(convertPeriod('365', year, day)).toBe('1');
    expect(convertPeriod('12', year, month)).toBe('1');
  });

  it('round-trips', () => {
    const perYear = convertPeriod('1,08', day, year);
    expect(convertPeriod(perYear, year, day)).toBe('1,08');
  });

  it('keeps empty and unparsable input and zero', () => {
    expect(convertPeriod('', day, year)).toBe('');
    expect(convertPeriod('x', day, year)).toBe('x');
    expect(convertPeriod('0', day, year)).toBe('0');
  });
});
