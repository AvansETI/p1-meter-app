import {
  addDays,
  baseLoad,
  electricityDayProfiles,
  electricityForecast,
  formatPlainDate,
  maxCounterStep,
  parsePlainDate,
  quarterPeaks,
  solarSummary,
  DEFAULT_THRESHOLD_KW,
  type Capabilities,
  type ElectricityAnalysis,
  type ElectricityAnalysisQuery,
  type ElectricityCosts,
  type MonthTotal,
  type PlainDate,
  type QuarterRow,
} from '@p1/shared';
import { LRUCache } from 'lru-cache';
import { dayValues, hourValues } from '../costs/views';
import type { CostService } from '../costs/service';
import { quarterDeltas, quarterStarts, type CounterSeries } from '../costs/usage';
import type { CounterField, HouseholdDataSource } from '../data/source';
import { bucketDeltas } from '../history/buckets';
import { zonedDate, zonedHour, zonedToUtc } from '../time';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const CHUNK_DAYS = 31;
const LONG_LOOKBACK_MS = 400 * DAY_MS;
/** Base load and day profile look at the last 90 days (design §5.1, §5.2). */
export const PROFILE_DAYS = 90;
export const DEFAULT_DAYS = 365;

const round = (value: number) => Math.round(value * 1000) / 1000;
const plain = (value: string): PlainDate => parsePlainDate(value)!;

export class InvalidRange extends Error {
  override name = 'InvalidRange';
}

/** Electricity analysis (docs/design/2026-12-11-electricity-analysis.md §5, §7). */
export class ElectricityService {
  private readonly cache = new LRUCache<string, ElectricityAnalysis>({ max: 500 });

  constructor(
    private readonly source: HouseholdDataSource,
    private readonly costs: CostService,
  ) {}

  /** Local range of a query: default the last 365 days; `InvalidRange` when it makes no sense. */
  range(query: ElectricityAnalysisQuery, now: number): { from: PlainDate; to: PlainDate } {
    const today = zonedDate(new Date(now));
    const to = query.to ? plain(query.to) : today;
    const from = query.from ? plain(query.from) : addDays(to, -(DEFAULT_DAYS - 1));
    const length = (zonedToUtc(to).getTime() - zonedToUtc(from).getTime()) / DAY_MS + 1;
    if (formatPlainDate(to) > formatPlainDate(today) || length < 1 || length > 366) {
      throw new InvalidRange();
    }
    return { from, to };
  }

  async analysis(
    signature: string,
    capabilities: Capabilities,
    query: ElectricityAnalysisQuery,
    now = Date.now(),
  ): Promise<ElectricityAnalysis> {
    const { from, to } = this.range(query, now);
    const threshold = query.threshold ?? DEFAULT_THRESHOLD_KW;
    const key = `${signature}|${formatPlainDate(from)}|${formatPlainDate(to)}|${threshold}`;
    const hit = this.cache.get(key);
    if (hit) return hit;

    // Quarters of the range, and at least the last 90 days for base load and profile.
    const profileFrom = addDays(to, -(PROFILE_DAYS - 1));
    const loadFrom = formatPlainDate(profileFrom) < formatPlainDate(from) ? profileFrom : from;
    const [rows, months, costs] = await Promise.all([
      this.quarterRows(signature, capabilities, loadFrom, to, now),
      this.monthTotals(signature, capabilities, now),
      this.costDays(signature, capabilities, from, to, now),
    ]);

    const fromKey = formatPlainDate(from);
    const profileKey = formatPlainDate(profileFrom);
    const inRange = rows.filter((r) => r.date >= fromKey);
    const profileRows = rows.filter((r) => r.date >= profileKey);
    const base = baseLoad(profileRows);
    const today = zonedDate(new Date(now));

    const result: ElectricityAnalysis = {
      from: fromKey,
      to: formatPlainDate(to),
      baseLoad: base,
      profiles: electricityDayProfiles(profileRows),
      months,
      forecast: electricityForecast(months, today.year, today.month),
      hasExport: capabilities.hasExport,
      peaks: quarterPeaks(inRange, threshold),
      costs,
    };
    if (capabilities.hasExport) result.solar = solarSummary(inRange, base?.watts ?? 0);

    // Until the next full hour, but at least a minute (the data arrives every few minutes).
    const ttl = Math.max(60_000, HOUR_MS - (now % HOUR_MS));
    this.cache.set(key, result, { ttl });
    return result;
  }

  /** Quarters of the local days [from, to] with their local date and hour. */
  private async quarterRows(
    signature: string,
    capabilities: Capabilities,
    from: PlainDate,
    to: PlainDate,
    now: number,
  ): Promise<QuarterRow[]> {
    const fields: CounterField[] = ['energy_consumed'];
    if (capabilities.hasExport) fields.push('energy_produced');
    const days: PlainDate[] = [];
    for (let d = from; formatPlainDate(d) <= formatPlainDate(to); d = addDays(d, 1)) days.push(d);
    const starts = days.flatMap(quarterStarts);

    const baseline = await this.source.lastBefore(
      signature,
      fields,
      zonedToUtc(from),
      LONG_LOOKBACK_MS,
    );
    const series = new Map<CounterField, CounterSeries>(
      fields.map((field) => {
        const last = baseline.get(field);
        return [
          field,
          { last: new Map(), ...(last && { baseline: last.value, baselineTime: last.time }) },
        ];
      }),
    );
    for (let i = 0; i < days.length; i += CHUNK_DAYS) {
      const chunk = days.slice(i, i + CHUNK_DAYS);
      const start = zonedToUtc(chunk[0]!);
      if (start.getTime() > now) break;
      const counters = await this.source.quarterCounters(
        signature,
        fields,
        start,
        zonedToUtc(addDays(chunk.at(-1)!, 1)),
      );
      for (const [field, values] of counters) {
        const target = series.get(field)!.last;
        for (const [time, value] of values) target.set(time, value);
      }
    }

    const imports = quarterDeltas(series.get('energy_consumed')!, starts, now);
    const exports = capabilities.hasExport
      ? quarterDeltas(series.get('energy_produced')!, starts, now, 'energy_produced')
      : undefined;

    const rows: QuarterRow[] = [];
    let k = 0;
    for (const day of days) {
      const date = formatPlainDate(day);
      let hour = 0;
      for (const [i, start] of quarterStarts(day).entries()) {
        if (i % 4 === 0) hour = zonedHour(new Date(start));
        const importKwh = imports.values[k] ?? null;
        const exportKwh = exports ? (exports.values[k] ?? null) : 0;
        rows.push({
          start,
          date,
          hour,
          importKwh: importKwh === null || exportKwh === null ? null : importKwh,
          exportKwh: importKwh === null ? null : exportKwh,
        });
        k += 1;
      }
    }
    return rows;
  }

  /** Import and export per calendar month since the first data (design §5.3). */
  private async monthTotals(
    signature: string,
    capabilities: Capabilities,
    now: number,
  ): Promise<MonthTotal[]> {
    const first = await this.source.firstPoint(signature);
    if (!first) return [];
    const start = zonedDate(first);
    const today = zonedDate(new Date(now));
    const months: Array<{ year: number; month: number; start: number }> = [];
    for (
      let y = start.year, m = start.month;
      y < today.year || (y === today.year && m <= today.month);
    ) {
      months.push({
        year: y,
        month: m,
        start: zonedToUtc({ year: y, month: m, day: 1 }).getTime(),
      });
      if (++m > 12) {
        m = 1;
        y += 1;
      }
    }
    const end = zonedToUtc({
      year: today.month === 12 ? today.year + 1 : today.year,
      month: today.month === 12 ? 1 : today.month + 1,
      day: 1,
    }).getTime();
    const fields: CounterField[] = ['energy_consumed'];
    if (capabilities.hasExport) fields.push('energy_produced');
    const boundaries = [...months.map((m) => m.start), end];
    const instants: Date[] = [];
    for (const b of boundaries) {
      instants.push(new Date(Math.min(b, now)));
      if (b >= now) break;
    }
    const at = await this.source.countersAt(signature, fields, instants, 3 * DAY_MS);

    const deltas = (field: CounterField) => {
      const last = new Map<number, number>();
      const baselineStart = months[0]!.start - DAY_MS;
      const baseline = at[0]?.[field];
      if (baseline !== undefined) last.set(baselineStart, baseline);
      months.forEach((m, i) => {
        const value = at[i + 1]?.[field];
        if (value !== undefined) last.set(m.start, value);
      });
      return bucketDeltas(
        last,
        months.map((m) => m.start),
        baselineStart,
        now,
        (hours) => maxCounterStep(field, hours),
      );
    };
    const imports = deltas('energy_consumed');
    const exports = capabilities.hasExport ? deltas('energy_produced') : undefined;
    return months.map((m, i) => ({
      year: m.year,
      month: m.month,
      importKwh: imports[i]!.value,
      exportKwh: exports ? exports[i]!.value : 0,
    }));
  }

  private async costDays(
    signature: string,
    capabilities: Capabilities,
    from: PlainDate,
    to: PlainDate,
    now: number,
  ): Promise<ElectricityCosts> {
    if (!this.costs.configured(signature)) {
      return { configured: false, days: [], hours: [], totalEur: null, complete: false };
    }
    const result = await this.costs.days(signature, capabilities, from, to, now, to);
    const values = dayValues(result.own, now);
    const days = result.own.map((entry) => {
      const v = values.get(entry.date)!;
      return {
        date: entry.date,
        eur: v.eur,
        ...(v.estimated && { estimated: true as const }),
      };
    });
    const known = days.filter((d) => d.eur !== null);
    const detail = result.detail;
    const hours = detail
      ? hourValues(detail.usage, detail.results.own, hourStarts(to), now).map((v, i) => ({
          start: new Date(hourStarts(to)[i]!).toISOString(),
          eur: v.eur,
        }))
      : [];
    return {
      configured: true,
      days,
      hours,
      totalEur: known.length === 0 ? null : round(known.reduce((a, d) => a + d.eur!, 0)),
      complete: known.length === days.length,
    };
  }
}

/** Absolute hour starts of a local day (23 or 25 on DST days). */
function hourStarts(date: PlainDate): number[] {
  const end = zonedToUtc(addDays(date, 1)).getTime();
  const starts: number[] = [];
  for (let t = zonedToUtc(date).getTime(); t < end; t += HOUR_MS) starts.push(t);
  return starts;
}
