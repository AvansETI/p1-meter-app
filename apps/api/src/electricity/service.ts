import {
  addDays,
  baseLoad,
  CBS_CODES,
  cbsElectricityKey,
  electricityDayProfiles,
  electricityForecast,
  formatPlainDate,
  maxCounterStep,
  parsePlainDate,
  quarterPeaks,
  solarSummary,
  DEFAULT_THRESHOLD_KW,
  electricityGroupCandidates,
  matchesElectricityGroup,
  type Capabilities,
  type ElectricityAnalysis,
  type ElectricityAnalysisQuery,
  type ElectricityComparison,
  type ElectricityCosts,
  type HouseholdProfile,
  type MonthTotal,
  type PlainDate,
  type QuarterRow,
} from '@p1/shared';
import { LRUCache } from 'lru-cache';
import type { DatabaseSync } from 'node:sqlite';
import type { CbsElectricityRow } from '../opendata/cbs';
import { dayValues, hourValues } from '../costs/views';
import type { CostService } from '../costs/service';
import { quarterDeltas, quarterStarts, type CounterSeries } from '../costs/usage';
import type { CounterField, HouseholdDataSource } from '../data/source';
import { loadSharedProfiles } from '../db/profiles';
import { distribution } from '../gas/service';
import { bucketDeltas } from '../history/buckets';
import { zonedDate, zonedHour, zonedToUtc } from '../time';
import { dayKey } from '../usage/tracker';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Stored reference values older than this belong to households that stopped sending data. */
export const REFERENCE_MAX_AGE_DAYS = 7;
const CHUNK_DAYS = 31;
const LONG_LOOKBACK_MS = 400 * DAY_MS;
/** Base load and day profile look at the last 90 days (design §5.1, §5.2). */
export const PROFILE_DAYS = 90;
export const DEFAULT_DAYS = 365;
const CBS_FIELDS = ['type', 'area', 'period', 'residents', 'solar'] as const;
const CBS_DROP_ORDER = ['residents', 'period', 'area', 'type', 'solar'] as const;
/** The own reference value needs this many valid days and this much import (design §6.1). */
export const REFERENCE_MIN_DAYS = 300;
export const REFERENCE_MIN_KWH = 500;

/**
 * The profile and its broader versions, narrowest first, ending with all dwellings. Solar is
 * dropped last: the delivery of a household with panels hardly compares with one without.
 */
function cbsCandidates(profile: HouseholdProfile): HouseholdProfile[] {
  const candidates: HouseholdProfile[] = [];
  let current: HouseholdProfile = Object.fromEntries(
    CBS_FIELDS.filter((f) => profile[f] !== undefined).map((f) => [f, profile[f]]),
  );
  candidates.push(current);
  for (const field of CBS_DROP_ORDER) {
    if (current[field] === undefined) continue;
    current = { ...current };
    delete current[field];
    candidates.push(current);
  }
  return candidates;
}

interface YearlyReference {
  importKwh: number;
  exportKwh: number;
}

const round = (value: number) => Math.round(value * 1000) / 1000;
const plain = (value: string): PlainDate => parsePlainDate(value)!;

export class InvalidRange extends Error {
  override name = 'InvalidRange';
}

/** Electricity analysis (docs/design/2026-12-11-electricity-analysis.md §5, §7). */
export class ElectricityService {
  private readonly cache = new LRUCache<string, ElectricityAnalysis>({ max: 500 });
  private readonly referenceCache = new LRUCache<string, { value: YearlyReference | null }>({
    max: 500,
  });

  constructor(
    private readonly source: HouseholdDataSource,
    private readonly costs: CostService,
    private readonly cbsRows: () => Promise<CbsElectricityRow[]>,
    private readonly store: { db: DatabaseSync; hash: (signature: string) => string },
  ) {}

  /**
   * Own reference value, the app households and the CBS row for the profile (design §6). The
   * household's own value is stored right away when it is not in the nightly table yet.
   */
  async comparison(
    signature: string,
    capabilities: Capabilities,
    profile: HouseholdProfile,
    now = Date.now(),
    homeChargingKwh = 0,
  ): Promise<ElectricityComparison> {
    const [yearly, rows] = await Promise.all([
      this.yearly(signature, capabilities, now),
      this.cbsRows(),
    ]);
    const hash = this.store.hash(signature);
    if (yearly) this.save(hash, yearly, now);
    const residents = profile.residents && profile.residents !== '5plus' ? +profile.residents : 0;
    // Home charging is subtracted from the own value only, never from the stored reference.
    const importKwh = yearly ? Math.max(0, yearly.importKwh - homeChargingKwh) : null;
    const own =
      yearly && importKwh !== null
        ? {
            importKwh: Math.round(importKwh),
            perResidentKwh: residents ? Math.round(importKwh / residents) : null,
            netKwh: capabilities.hasExport ? Math.round(importKwh - yearly.exportKwh) : null,
            homeChargingKwh: Math.round(homeChargingKwh),
          }
        : null;
    const app = this.appComparison(hash, importKwh, now);
    return { own, ...app, cbs: this.cbs(rows, profile) };
  }

  /** Stored yearly import per household (hash) that is recent enough. */
  private references(now: number): Map<string, number> {
    const since = dayKey(new Date(now - REFERENCE_MAX_AGE_DAYS * DAY_MS));
    const rows = this.store.db
      .prepare('SELECT hash, import_kwh FROM electricity_reference WHERE updated_day >= ?')
      .all(since) as Array<{ hash: string; import_kwh: number }>;
    return new Map(rows.map((row) => [row.hash, row.import_kwh]));
  }

  /**
   * Percentiles of all app households and of the narrowest shared-profile group with at least
   * 5 households (design §6.3). Aggregates only; never individual values or hashes.
   */
  private appComparison(
    hash: string,
    own: number | null,
    now: number,
  ): Pick<ElectricityComparison, 'shared' | 'all' | 'group'> {
    const references = this.references(now);
    const profiles = loadSharedProfiles(this.store.db);
    const ownShared = profiles.get(hash);
    let group: ElectricityComparison['group'] = null;
    if (ownShared) {
      for (const candidate of electricityGroupCandidates(ownShared)) {
        const values = [...profiles]
          .filter(([h, p]) => references.has(h) && matchesElectricityGroup(p, candidate))
          .map(([h]) => references.get(h)!);
        const result = distribution(values, own);
        if (result) {
          group = { ...result, profile: candidate };
          break;
        }
      }
    }
    return {
      shared: ownShared !== undefined,
      all: distribution([...references.values()], own),
      group,
    };
  }

  private save(hash: string, yearly: YearlyReference, now: number): void {
    this.store.db
      .prepare(
        'INSERT OR REPLACE INTO electricity_reference (hash, import_kwh, export_kwh, updated_day) VALUES (?, ?, ?, ?)',
      )
      .run(hash, yearly.importKwh, yearly.exportKwh, dayKey(new Date(now)));
  }

  /** Nightly job: computes and stores one household's reference value; false without enough data. */
  async updateReference(
    signature: string,
    capabilities: Capabilities,
    now = Date.now(),
  ): Promise<boolean> {
    const yearly = await this.yearly(signature, capabilities, now);
    if (yearly) this.save(this.store.hash(signature), yearly, now);
    return yearly !== null;
  }

  /** Import and export per year over the last 365 complete days, scaled up from the valid days. */
  private async yearly(
    signature: string,
    capabilities: Capabilities,
    now: number,
  ): Promise<YearlyReference | null> {
    const cached = this.referenceCache.get(signature);
    if (cached) return cached.value;

    const to = addDays(zonedDate(new Date(now)), -1);
    const from = addDays(to, -(DEFAULT_DAYS - 1));
    const rows = await this.quarterRows(signature, capabilities, from, to, now);
    const days = new Map<string, { imp: number; exp: number; valid: boolean }>();
    for (const row of rows) {
      const day = days.get(row.date) ?? { imp: 0, exp: 0, valid: true };
      if (row.importKwh === null || row.exportKwh === null) day.valid = false;
      else {
        day.imp += row.importKwh;
        day.exp += row.exportKwh;
      }
      days.set(row.date, day);
    }
    const valid = [...days.values()].filter((d) => d.valid);
    const scale = DEFAULT_DAYS / (valid.length || 1);
    const importKwh = valid.reduce((sum, d) => sum + d.imp, 0) * scale;
    const exportKwh = valid.reduce((sum, d) => sum + d.exp, 0) * scale;
    const result =
      valid.length >= REFERENCE_MIN_DAYS && importKwh >= REFERENCE_MIN_KWH
        ? { importKwh, exportKwh }
        : null;
    this.referenceCache.set(
      signature,
      { value: result },
      {
        ttl: Math.max(60_000, HOUR_MS - (now % HOUR_MS)),
      },
    );
    return result;
  }

  /** CBS figures for the profile, broadening it until CBS publishes a row (design §6.2). */
  private cbs(rows: CbsElectricityRow[], profile: HouseholdProfile): ElectricityComparison['cbs'] {
    const year = Math.max(...rows.map((row) => row.year));
    if (!Number.isFinite(year)) return null;
    for (const candidate of cbsCandidates(profile)) {
      const key = cbsElectricityKey(candidate);
      const same = (row: CbsElectricityRow) =>
        row.type === key.type &&
        row.area === key.area &&
        row.period === key.period &&
        row.residents === key.residents &&
        row.heating === key.heating;
      const latest = rows.find((row) => row.year === year && same(row));
      if (!latest) continue;
      return {
        year,
        profile: candidate,
        delivery: latest.delivery,
        perResident: latest.perResident,
        net: key.heating === CBS_CODES.allDwellings.solar ? latest.net : null,
        medians: rows
          .filter(same)
          .map((row) => ({ year: row.year, p50: row.delivery.p50 }))
          .sort((a, b) => a.year - b.year),
      };
    }
    return null;
  }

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
