import type { BatteryPayback } from '@p1/shared';
import type { TFunction } from 'i18next';

export const MAX_PAYBACK_YEARS = 30;

/** Payback as text; `short` for table cells. */
export function paybackText(t: TFunction, payback: BatteryPayback, short = false): string {
  if (payback.state === 'never')
    return short ? t('battery.neverShort') : t('battery.summary.never');
  if (payback.state === 'not-enough-data') {
    return short ? t('battery.noDataShort') : t('battery.summary.notEnough');
  }
  if (payback.years > MAX_PAYBACK_YEARS) {
    return short ? t('battery.over30Short') : t('battery.summary.over30');
  }
  const years = payback.years.toLocaleString('nl-NL', { maximumFractionDigits: 1 });
  return short ? t('battery.yearsShort', { years }) : t('battery.summary.years', { years });
}

/** Parses a number typed with a comma or a point; null for empty or nonsense. */
export function parseNumber(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (clean === '') return null;
  const value = Number(clean);
  return Number.isFinite(value) ? value : null;
}
