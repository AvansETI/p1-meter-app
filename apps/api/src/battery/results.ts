import {
  addDays,
  formatPlainDate,
  type BatteryPayback,
  type BatteryPeriodRow,
  type BatteryStrategyResult,
  type PlainDate,
  type TariffPeriod,
} from '@p1/shared';
import { dayCost, emptyBalance, type DayUsage } from '../costs/engine';
import type { SimulatedDay } from './simulate';

/** Days in the payback window and the least that must be valid (design 2026-12-23 §6.1). */
export const LAST12_DAYS = 365;
export const MIN_VALID_DAYS = 300;

export interface DayRow {
  date: string;
  baselineEur: number;
  batteryEur: number;
  chargedKwh: number;
  deliveredKwh: number;
}

/**
 * Electricity cost per day without and with the battery for one tariff profile and one net
 * metering regime, each with its own running year balance (design §4.5). Skipped days and days
 * without a cost (no tariff yet) are left out, but still move the balances.
 */
export function dayRows(
  days: DayUsage[],
  simulated: SimulatedDay[],
  periods: TariffPeriod[],
  netMetering: boolean,
  skipped: ReadonlySet<string>,
): DayRow[] {
  const first = days[0];
  if (!first) return [];
  let base = emptyBalance(first.date.year);
  let battery = emptyBalance(first.date.year);
  const rows: DayRow[] = [];
  days.forEach((day, i) => {
    const sim = simulated[i]!;
    const a = dayCost(day, periods, base, netMetering);
    const b = dayCost(sim.usage, periods, battery, netMetering);
    base = a.balance;
    battery = b.balance;
    const date = formatPlainDate(day.date);
    if (skipped.has(date) || typeof a.cost === 'string' || typeof b.cost === 'string') return;
    rows.push({
      date,
      baselineEur: a.cost.electricityEur,
      batteryEur: b.cost.electricityEur,
      chargedKwh: sim.chargedKwh,
      deliveredKwh: sim.deliveredKwh,
    });
  });
  return rows;
}

const daysIn = (period: string): number => {
  const [year, month] = period.split('-').map(Number) as [number, number | undefined];
  return month === undefined
    ? (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000
    : new Date(Date.UTC(year, month, 0)).getUTCDate();
};

function totals(rows: DayRow[], period: string, usableKwh: number): BatteryPeriodRow {
  const sum = (pick: (r: DayRow) => number) => rows.reduce((total, r) => total + pick(r), 0);
  const baselineEur = sum((r) => r.baselineEur);
  const batteryEur = sum((r) => r.batteryEur);
  const deliveredKwh = sum((r) => r.deliveredKwh);
  return {
    period,
    days: rows.length,
    partial: rows.length < daysIn(period),
    baselineEur,
    batteryEur,
    yieldEur: baselineEur - batteryEur,
    chargedKwh: sum((r) => r.chargedKwh),
    deliveredKwh,
    cycles: usableKwh > 0 ? deliveredKwh / usableKwh : 0,
  };
}

function groupBy(rows: DayRow[], length: number): Map<string, DayRow[]> {
  const groups = new Map<string, DayRow[]>();
  for (const row of rows) {
    const key = row.date.slice(0, length);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export interface Last12 {
  yieldEur: number;
  baselineEur: number;
  validDays: number;
}

/** The last 365 days up to `lastDay`, scaled up from the valid days; null below 300 valid days. */
export function last12(rows: DayRow[], lastDay: PlainDate): Last12 | null {
  const end = formatPlainDate(lastDay);
  const start = formatPlainDate(addDays(lastDay, -(LAST12_DAYS - 1)));
  const window = rows.filter((r) => r.date >= start && r.date <= end);
  if (window.length < MIN_VALID_DAYS) return null;
  const scale = LAST12_DAYS / window.length;
  const baseline = window.reduce((t, r) => t + r.baselineEur, 0);
  const battery = window.reduce((t, r) => t + r.batteryEur, 0);
  return {
    yieldEur: (baseline - battery) * scale,
    baselineEur: baseline * scale,
    validDays: window.length,
  };
}

export function payback(window: Last12 | null, purchaseEur: number): BatteryPayback {
  if (!window) return { state: 'not-enough-data' };
  if (window.yieldEur <= 0) return { state: 'never' };
  return { state: 'years', years: purchaseEur / window.yieldEur };
}

export function strategyResult(
  id: BatteryStrategyResult['id'],
  rows: DayRow[],
  lastDay: PlainDate,
  usableKwh: number,
  purchaseEur: number,
): BatteryStrategyResult & { baselineLast12Eur: number | null } {
  const window = last12(rows, lastDay);
  const rowsOf = (length: number) =>
    [...groupBy(rows, length)].map(([period, group]) => totals(group, period, usableKwh));
  return {
    id,
    months: rowsOf(7),
    years: rowsOf(4),
    last12: window && { yieldEur: window.yieldEur, validDays: window.validDays },
    payback: payback(window, purchaseEur),
    baselineLast12Eur: window?.baselineEur ?? null,
  };
}
