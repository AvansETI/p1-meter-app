import {
  addDays,
  formatPlainDate,
  periodOn,
  type Capabilities,
  type PlainDate,
  type PriceSeries,
  type TariffPeriod,
} from '@p1/shared';
import type { PriceReader } from '../prices/store';
import { zonedDate, zonedToUtc } from '../time';
import { isOffPeak, LAST_NET_METERING_YEAR, marginalPrices } from './engine';

const QUARTER_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const round = (value: number) => Math.round(value * 100_000) / 100_000;

/**
 * All-in price of one more kWh (bought, fed in) and m³ in the quarter starting at `start`
 * (docs/design/2027-01-01-live-price-lines.md §2). Fixed fees and tax reduction are left out.
 */
export function quarterPrice(
  period: TariffPeriod,
  start: number,
  price: number | undefined,
  gasPrice: number | undefined,
  capabilities: Pick<Capabilities, 'hasExport' | 'hasGas'>,
): { buy: number | null; sell: number | null; gas: number | null } {
  const netMetering = zonedDate(new Date(start)).year <= LAST_NET_METERING_YEAR;
  const e = period.electricity;
  let buy: number | null = null;
  let sell: number | null = null;
  if (e.type === 'dynamic') {
    const marginal = price === undefined ? undefined : marginalPrices(period, price, netMetering);
    if (marginal) ({ buy, sell } = marginal);
  } else {
    buy = e.type === 'single' ? e.perKwh : isOffPeak(start) ? e.offPeakPerKwh : e.normalPerKwh;
    // Under net metering a fed-in kWh is worth what a bought one costs.
    sell = (netMetering ? buy : period.export.compensationPerKwh) - period.export.feePerKwh;
  }

  let gas: number | null = null;
  const g = period.gas;
  if (capabilities.hasGas && g) {
    if (g.type === 'fixed') gas = g.perM3;
    else if (gasPrice !== undefined) {
      gas = (gasPrice + g.markupPerM3 + g.energyTaxPerM3) * (1 + g.vatPercent / 100);
    }
  }
  return {
    buy: buy === null ? null : round(buy),
    sell: sell === null || !capabilities.hasExport ? null : round(sell),
    gas: gas === null ? null : round(gas),
  };
}

/** Prices over the window of a Live chart: the last 24 hours, or a local day. */
export async function priceSeries(
  reader: PriceReader | undefined,
  periods: TariffPeriod[],
  capabilities: Capabilities,
  day: PlainDate | undefined,
  now = Date.now(),
): Promise<PriceSeries> {
  if (periods.length === 0) return { points: [] };
  const from = day ? zonedToUtc(day).getTime() : now - DAY_MS;
  const to = day ? zonedToUtc(addDays(day, 1)).getTime() : now;

  // Whole local days: the dynamic gas price is the mean of the day, as on the bill.
  const first = zonedToUtc(zonedDate(new Date(from)));
  const last = zonedToUtc(addDays(zonedDate(new Date(to - 1)), 1));
  const [electricity, gas] = await Promise.all([
    reader?.electricityPrices(first, last),
    capabilities.hasGas ? reader?.gasPrices(first, last) : undefined,
  ]);
  const gasByDay = new Map<string, { sum: number; count: number }>();
  for (const [time, value] of gas ?? []) {
    const date = formatPlainDate(zonedDate(new Date(time)));
    const mean = gasByDay.get(date) ?? { sum: 0, count: 0 };
    gasByDay.set(date, { sum: mean.sum + value, count: mean.count + 1 });
  }

  const points: PriceSeries['points'] = [];
  for (let start = from - (from % QUARTER_MS); start < to; start += QUARTER_MS) {
    const date = formatPlainDate(zonedDate(new Date(start)));
    const period = periodOn(periods, date);
    const mean = gasByDay.get(date);
    const values = period
      ? quarterPrice(
          period,
          start,
          electricity?.get(start),
          mean && mean.sum / mean.count,
          capabilities,
        )
      : { buy: null, sell: null, gas: null };
    points.push({ t: new Date(Math.max(start, from)).toISOString(), ...values });
  }
  // A closing point, so the last step is drawn up to the end of the window.
  const end = points.at(-1);
  if (end) points.push({ ...end, t: new Date(to).toISOString() });
  return { points };
}
