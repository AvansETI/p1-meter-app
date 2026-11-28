import { parseAmount } from '../tariffs/draft';

export type Period = 'day' | 'month' | 'year';

/** Length of each period in days: a month is a twelfth of a 365-day year. */
export const PERIOD_DAYS: Record<Period, number> = { day: 1, month: 365 / 12, year: 365 };

export const DEFAULT_VAT_PERCENT = 21;

/** At most 6 decimals, without float noise. */
export const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/** At most 6 decimals, no trailing zeros, decimal comma. */
export const formatAmount = (value: number) => String(round6(value)).replace('.', ',');

/** Applies `convert` to a typed amount; empty or unparsable input stays as it is. */
function mapAmount(value: string, convert: (amount: number) => number): string {
  const parsed = parseAmount(value);
  return Number.isFinite(parsed) ? formatAmount(convert(parsed)) : value;
}

export const exclToIncl = (value: number, vatPercent: number) => value * (1 + vatPercent / 100);

export const inclToExcl = (value: number, vatPercent: number) => value / (1 + vatPercent / 100);

/** Converts a typed amount between excl. and incl. VAT. */
export function convertVat(value: string, vatPercent: number, to: 'incl' | 'excl'): string {
  return mapAmount(value, (amount) =>
    to === 'incl' ? exclToIncl(amount, vatPercent) : inclToExcl(amount, vatPercent),
  );
}

/** Converts a typed amount per `fromDays` days into an amount per `toDays` days. */
export function convertPeriod(value: string, fromDays: number, toDays: number): string {
  return mapAmount(value, (amount) => (amount / fromDays) * toDays);
}
