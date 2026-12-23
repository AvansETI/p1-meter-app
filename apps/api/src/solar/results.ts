import {
  addDays,
  formatPlainDate,
  type PlainDate,
  type SolarOptionResult,
  type SolarPeriodRow,
  type TariffPeriod,
} from '@p1/shared';
import type { DayUsage } from '../costs/engine';
import { dayRows, last12, LAST12_DAYS, payback, type DayRow } from '../battery/results';
import type { SimulatedDay } from '../battery/simulate';

/** Energy sums of one day with the installation (and the battery, if any). */
export interface SolarDayFlows {
  productionKwh: number;
  feedInKwh: number;
  importAfterKwh: number;
}

export interface SolarDayRow extends DayRow, SolarDayFlows {}

/**
 * Meter flows after the installation: `net = import − export − production`, so import and export
 * are what remains (design §5.1). Quarters without usage stay unknown.
 */
export function withProduction(day: DayUsage, production: number[]): DayUsage {
  const quarters = day.quarters.map((q, i) => {
    if (!q) return null;
    const net = q.importKwh - q.exportKwh - (production[i] ?? 0);
    return { ...q, importKwh: Math.max(0, net), exportKwh: Math.max(0, -net) };
  });
  return { ...day, quarters };
}

/**
 * Energy flows of a day: the installation's feed-in is the export that exceeds the household's
 * own export without it (design §5.4), also after a battery.
 */
export function flowsOf(day: DayUsage, production: number[], final: DayUsage): SolarDayFlows {
  const flows: SolarDayFlows = { productionKwh: 0, feedInKwh: 0, importAfterKwh: 0 };
  day.quarters.forEach((q, i) => {
    const f = final.quarters[i];
    if (!q || !f) return;
    flows.productionKwh += production[i] ?? 0;
    flows.feedInKwh += Math.max(0, f.exportKwh - q.exportKwh);
    flows.importAfterKwh += f.importKwh;
  });
  return flows;
}

/** Daily cost rows without and with the installation, with the energy flows of the day. */
export function solarDayRows(
  days: DayUsage[],
  productions: number[][],
  finals: SimulatedDay[],
  periods: TariffPeriod[],
  netMetering: boolean,
  skipped: ReadonlySet<string>,
): SolarDayRow[] {
  const flowsOf_ = new Map(
    days.map((day, i) => [
      formatPlainDate(day.date),
      flowsOf(day, productions[i] ?? [], finals[i]!.usage),
    ]),
  );
  return dayRows(days, finals, periods, netMetering, skipped).map((row) => ({
    ...row,
    ...flowsOf_.get(row.date)!,
  }));
}

const daysIn = (period: string): number => {
  const [year, month] = period.split('-').map(Number) as [number, number | undefined];
  return month === undefined
    ? (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000
    : new Date(Date.UTC(year, month, 0)).getUTCDate();
};

function totals(rows: SolarDayRow[], period: string): SolarPeriodRow {
  const sum = (pick: (r: SolarDayRow) => number) => rows.reduce((t, r) => t + pick(r), 0);
  const baselineEur = sum((r) => r.baselineEur);
  const withPanelsEur = sum((r) => r.batteryEur);
  const productionKwh = sum((r) => r.productionKwh);
  const feedInKwh = sum((r) => r.feedInKwh);
  return {
    period,
    days: rows.length,
    partial: rows.length < daysIn(period),
    baselineEur,
    withPanelsEur,
    yieldEur: baselineEur - withPanelsEur,
    productionKwh,
    selfConsumptionKwh: productionKwh - feedInKwh,
    feedInKwh,
    importAfterKwh: sum((r) => r.importAfterKwh),
    batteryLossKwh: sum((r) => r.chargedKwh - r.deliveredKwh),
  };
}

function groupTotals(rows: SolarDayRow[], length: number): SolarPeriodRow[] {
  const groups = new Map<string, SolarDayRow[]>();
  for (const row of rows) {
    const key = row.date.slice(0, length);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups].map(([period, group]) => totals(group, period));
}

/** Results of an option; `costEur` is the price that has to be earned back (panels, plus battery). */
export function optionResult(
  id: SolarOptionResult['id'],
  rows: SolarDayRow[],
  lastDay: PlainDate,
  costEur: number,
): { option: SolarOptionResult; baselineLast12Eur: number | null } {
  const window = last12(rows, lastDay);
  // The same 365 days as `last12`, scaled up from the valid days in the same way.
  const end = formatPlainDate(lastDay);
  const start = formatPlainDate(addDays(lastDay, -(LAST12_DAYS - 1)));
  const inWindow = rows.filter((r) => r.date >= start && r.date <= end);
  const scale = window ? LAST12_DAYS / window.validDays : 0;
  const sum = (pick: (r: SolarDayRow) => number) =>
    inWindow.reduce((t, r) => t + pick(r), 0) * scale;
  const option: SolarOptionResult = {
    id,
    months: groupTotals(rows, 7),
    years: groupTotals(rows, 4),
    last12:
      window &&
      (() => {
        const productionKwh = sum((r) => r.productionKwh);
        const feedInKwh = sum((r) => r.feedInKwh);
        return {
          yieldEur: window.yieldEur,
          productionKwh,
          selfConsumptionKwh: productionKwh - feedInKwh,
          feedInKwh,
          validDays: window.validDays,
        };
      })(),
    payback: payback(window, costEur),
  };
  return { option, baselineLast12Eur: window?.baselineEur ?? null };
}
