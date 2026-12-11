/**
 * Pure calculations of the electricity analysis (docs/design/2026-12-11-electricity-analysis.md §5).
 * The API builds the quarter rows (local date and hour included); nothing here knows time zones.
 */
import { parsePlainDate, weekday } from '../calendar';
import { isDutchHoliday } from './holidays';

/** Use in one clock quarter; null when unknown. */
export interface QuarterRow {
  /** Quarter start, ms. */
  start: number;
  /** Local date YYYY-MM-DD. */
  date: string;
  /** Local hour of the day, 0-23. */
  hour: number;
  importKwh: number | null;
  exportKwh: number | null;
}

export const NIGHT_HOURS = 5;
export const MIN_NIGHTS = 30;
export const MIN_HOUR_SAMPLES = 5;
/** Daytime for the share of hours with feed-in. */
export const DAY_FIRST_HOUR = 8;
export const DAY_LAST_HOUR = 17;
export const DEFAULT_THRESHOLD_KW = 3;

const round = (value: number, digits = 3) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** One full local hour: net import in kWh (≥ 0); only when all four quarters are known. */
export interface HourRow {
  date: string;
  hour: number;
  importKwh: number;
  exportKwh: number;
  netKwh: number;
}

/** Groups quarters into hours; hours with an unknown or missing quarter are left out. */
export function toHours(rows: QuarterRow[]): HourRow[] {
  const groups = new Map<string, QuarterRow[]>();
  for (const row of rows) {
    const key = `${row.date}|${row.hour}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const hours: HourRow[] = [];
  for (const group of groups.values()) {
    if (group.length !== 4 || group.some((q) => q.importKwh === null)) continue;
    const importKwh = group.reduce((a, q) => a + q.importKwh!, 0);
    const exportKwh = group.reduce((a, q) => a + (q.exportKwh ?? 0), 0);
    hours.push({
      date: group[0]!.date,
      hour: group[0]!.hour,
      importKwh,
      exportKwh,
      netKwh: Math.max(0, importKwh - exportKwh),
    });
  }
  return hours;
}

export interface BaseLoad {
  /** Median of the lowest night-time hourly mean, W. */
  watts: number;
  kwhPerYear: number;
  /** Nights used. */
  nights: number;
}

/**
 * Base load (§5.1): per night (00:00-05:00) the lowest hourly mean of net import; the median of
 * those minimums. Nights with an hour above 3× that median (charging, battery) are excluded and
 * the median is recomputed. Null with fewer than 30 valid nights.
 */
export function baseLoad(rows: QuarterRow[]): BaseLoad | null {
  const nights = new Map<string, number[]>();
  for (const h of toHours(rows)) {
    if (h.hour >= NIGHT_HOURS) continue;
    const list = nights.get(h.date);
    if (list) list.push(h.netKwh * 1000);
    else nights.set(h.date, [h.netKwh * 1000]);
  }
  const complete = [...nights.values()].filter((list) => list.length >= NIGHT_HOURS - 1);
  if (complete.length === 0) return null;
  const first = median(complete.map((list) => Math.min(...list)));
  const valid = complete.filter((list) => Math.max(...list) <= 3 * Math.max(first, 1));
  if (valid.length < MIN_NIGHTS) return null;
  const watts = median(valid.map((list) => Math.min(...list)));
  return { watts: round(watts, 1), kwhPerYear: round(watts * 8.76, 0), nights: valid.length };
}

export type DayKind = 'weekday' | 'weekend' | 'holiday';
export type Season = 'all' | 'winter' | 'summer';

export const dayKind = (date: string): DayKind => {
  if (isDutchHoliday(date)) return 'holiday';
  const plain = parsePlainDate(date);
  return plain && weekday(plain) >= 5 ? 'weekend' : 'weekday';
};

const seasonOf = (date: string): 'winter' | 'summer' | null => {
  const month = Number(date.slice(5, 7));
  if (month >= 11 || month <= 2) return 'winter';
  if (month >= 5 && month <= 8) return 'summer';
  return null;
};

/** Mean net use per hour of the day in W; null for hours with fewer than 5 samples. */
export type HourlyLine = Array<number | null>;
export type DayProfile = Record<DayKind, HourlyLine>;

/** Day profile (§5.2): mean use per hour of the day for weekdays, weekends and holidays. */
export function electricityDayProfiles(rows: QuarterRow[]): Record<Season, DayProfile> {
  const hours = toHours(rows);
  const build = (season: Season): DayProfile => {
    const result = {} as DayProfile;
    for (const kind of ['weekday', 'weekend', 'holiday'] as const) {
      const sums = Array.from({ length: 24 }, () => ({ total: 0, n: 0 }));
      for (const h of hours) {
        if (dayKind(h.date) !== kind) continue;
        if (season !== 'all' && seasonOf(h.date) !== season) continue;
        const cell = sums[h.hour]!;
        cell.total += h.netKwh * 1000;
        cell.n += 1;
      }
      result[kind] = sums.map((c) => (c.n < MIN_HOUR_SAMPLES ? null : round(c.total / c.n, 0)));
    }
    return result;
  };
  return { all: build('all'), winter: build('winter'), summer: build('summer') };
}

export interface MonthTotal {
  year: number;
  /** 1-12. */
  month: number;
  importKwh: number | null;
  exportKwh: number | null;
}

export interface YearForecast {
  /** Expected import of the whole year, kWh. */
  kwh: number;
  /** Earlier years the monthly pattern comes from. */
  basisYears: number;
}

/**
 * Forecast of the current year (§5.3): actual completed months plus, for the current and later
 * months, the mean of the same month in earlier full years scaled by this year's ratio to those
 * years over the completed months. Null without a full earlier year.
 */
export function electricityForecast(
  months: MonthTotal[],
  year: number,
  currentMonth: number,
  field: 'importKwh' | 'exportKwh' = 'importKwh',
): YearForecast | null {
  const value = (y: number, m: number) =>
    months.find((x) => x.year === y && x.month === m)?.[field] ?? null;
  const full = [...new Set(months.map((m) => m.year))].filter(
    (y) =>
      y < year && Array.from({ length: 12 }, (_, i) => value(y, i + 1)).every((v) => v !== null),
  );
  if (full.length === 0) return null;
  const mean = (m: number) => full.reduce((a, y) => a + value(y, m)!, 0) / full.length;
  let actual = 0;
  let earlier = 0;
  for (let m = 1; m < currentMonth; m++) {
    const v = value(year, m);
    if (v === null) return null;
    actual += v;
    earlier += mean(m);
  }
  const ratio = currentMonth > 1 && earlier > 0 ? actual / earlier : 1;
  let total = actual;
  for (let m = currentMonth; m <= 12; m++) {
    const expected = mean(m) * ratio;
    total += m === currentMonth ? Math.max(expected, value(year, m) ?? 0) : expected;
  }
  return { kwh: round(total, 0), basisYears: full.length };
}

export interface SolarMonth {
  /** YYYY-MM. */
  month: string;
  importKwh: number;
  exportKwh: number;
  /** Hours with net export. */
  exportHours: number;
  /** Lower-bound estimate of self-consumption, kWh. */
  selfUseKwh: number;
}

export interface SolarSummary {
  months: SolarMonth[];
  importKwh: number;
  exportKwh: number;
  selfUseKwh: number;
  /** Feed-in as a share of import; null without import. */
  exportToImport: number | null;
  /** Share of daytime hours (08-18) with net export, 0-1. */
  daytimeExportShare: number | null;
  /** Days on which the household exported. */
  exportDays: number;
}

/** Whether the household exports enough to show the solar part (§5.4): 30+ days with export. */
export const exportsEnough = (summary: Pick<SolarSummary, 'exportDays'>) =>
  summary.exportDays >= 30;

/**
 * Feed-in and estimated self-consumption (§5.4). In every hour with net export the household
 * consumes at least its base load from its own generation, so self-use ≥ base load × export hours.
 */
export function solarSummary(rows: QuarterRow[], baseLoadWatts: number): SolarSummary {
  const hours = toHours(rows);
  const baseHourKwh = baseLoadWatts / 1000;
  const months = new Map<string, SolarMonth>();
  const exportDays = new Set<string>();
  let daytime = 0;
  let daytimeExport = 0;
  for (const h of hours) {
    const key = h.date.slice(0, 7);
    let m = months.get(key);
    if (!m) {
      m = { month: key, importKwh: 0, exportKwh: 0, exportHours: 0, selfUseKwh: 0 };
      months.set(key, m);
    }
    m.importKwh += h.importKwh;
    m.exportKwh += h.exportKwh;
    const exporting = h.exportKwh > h.importKwh;
    if (exporting) {
      m.exportHours += 1;
      m.selfUseKwh += baseHourKwh;
      exportDays.add(h.date);
    }
    if (h.hour >= DAY_FIRST_HOUR && h.hour <= DAY_LAST_HOUR) {
      daytime += 1;
      if (exporting) daytimeExport += 1;
    }
  }
  const list = [...months.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      ...m,
      importKwh: round(m.importKwh),
      exportKwh: round(m.exportKwh),
      selfUseKwh: round(m.selfUseKwh, 1),
    }));
  const importKwh = list.reduce((a, m) => a + m.importKwh, 0);
  return {
    months: list,
    importKwh: round(importKwh),
    exportKwh: round(list.reduce((a, m) => a + m.exportKwh, 0)),
    selfUseKwh: round(
      list.reduce((a, m) => a + m.selfUseKwh, 0),
      1,
    ),
    exportToImport:
      importKwh > 0 ? round(list.reduce((a, m) => a + m.exportKwh, 0) / importKwh) : null,
    daytimeExportShare: daytime > 0 ? round(daytimeExport / daytime) : null,
    exportDays: exportDays.size,
  };
}

export interface PeakQuarter {
  /** Quarter start, ISO. */
  start: string;
  kw: number;
}

export interface PeakMonth {
  month: string;
  peak: PeakQuarter | null;
  /** Quarters with mean import above the threshold. */
  quartersAbove: number;
}

export interface Peaks {
  thresholdKw: number;
  months: PeakMonth[];
  /** Three highest quarters of the whole range, highest first. */
  top: PeakQuarter[];
}

/** Quarter-hour peaks and quarters above a threshold (§5.5); import power = kWh × 4. */
export function quarterPeaks(
  rows: QuarterRow[],
  thresholdKw = DEFAULT_THRESHOLD_KW,
  start = (ms: number) => new Date(ms).toISOString(),
): Peaks {
  const months = new Map<string, PeakMonth>();
  const all: PeakQuarter[] = [];
  for (const row of rows) {
    if (row.importKwh === null) continue;
    const kw = round(row.importKwh * 4);
    const key = row.date.slice(0, 7);
    let m = months.get(key);
    if (!m) {
      m = { month: key, peak: null, quartersAbove: 0 };
      months.set(key, m);
    }
    const quarter = { start: start(row.start), kw };
    if (!m.peak || kw > m.peak.kw) m.peak = quarter;
    if (kw > thresholdKw) m.quartersAbove += 1;
    all.push(quarter);
  }
  return {
    thresholdKw,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    top: all.sort((a, b) => b.kw - a.kw).slice(0, 3),
  };
}
