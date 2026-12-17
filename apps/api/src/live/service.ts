import {
  liveStatus,
  netKw,
  formatPlainDate,
  addDays,
  type Capabilities,
  type GasSeries,
  type PlainDate,
  type LiveSnapshot,
  type RecentSeries,
  type TodayTotals,
} from '@p1/shared';
import { LRUCache } from 'lru-cache';
import type { CounterField, HouseholdDataSource, PowerPoint } from '../data/source';
import { localMidnight, zonedDate, zonedToUtc } from '../time';
import { HOUR_MS, detectHourlyUpdates, hourStart, hourlyGas } from './gas';

const MINUTE_MS = 60_000;
/** Past days are final (late points aside), so they are cached much longer than today. */
const PAST_DAY_TTL_MS = 60 * MINUTE_MS;
const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

/** Turns a raw point into what the client shows; status is judged by age, not by count. */
export function toSnapshot(point: PowerPoint, now = Date.now()): LiveSnapshot {
  const ageSec = Math.max(0, Math.round((now - Date.parse(point.time)) / 1000));
  return {
    time: point.time,
    ageSec,
    status: liveStatus(ageSec),
    importKw: point.importKw,
    exportKw: point.exportKw,
    netKw: netKw(point.importKw, point.exportKw),
  };
}

/**
 * Live, today and recent data for one household, with short caches. Applies the household's
 * counter orientation, so callers never deal with raw (possibly swapped) field names.
 */
export class LiveService {
  private readonly points = new LRUCache<string, { point: PowerPoint | null }>({
    max: 10_000,
    ttl: 5_000,
  });
  private readonly lastPoints = new LRUCache<string, { point: PowerPoint | null }>({
    max: 10_000,
    ttl: MINUTE_MS,
  });
  private readonly today = new LRUCache<string, TodayTotals>({ max: 10_000, ttl: MINUTE_MS });
  private readonly recent = new LRUCache<string, RecentSeries>({ max: 10_000, ttl: MINUTE_MS });
  private readonly gas = new LRUCache<string, GasSeries>({ max: 10_000, ttl: MINUTE_MS });
  private readonly first = new LRUCache<string, { day: string | null }>({
    max: 10_000,
    ttl: 24 * 60 * MINUTE_MS,
  });
  // Past days (#119): key `signature|YYYY-MM-DD`, long TTL, small max.
  private readonly pastToday = new LRUCache<string, TodayTotals>({
    max: 500,
    ttl: PAST_DAY_TTL_MS,
  });
  private readonly pastRecent = new LRUCache<string, RecentSeries>({
    max: 500,
    ttl: PAST_DAY_TTL_MS,
  });
  private readonly pastGas = new LRUCache<string, GasSeries>({ max: 500, ttl: PAST_DAY_TTL_MS });

  constructor(private readonly source: HouseholdDataSource) {}

  /** Stores fresh points from the poller, so request handlers share them. */
  remember(points: Map<string, PowerPoint>): void {
    for (const [signature, point] of points) this.points.set(signature, { point });
  }

  async snapshot(signature: string): Promise<LiveSnapshot | null> {
    let cached = this.points.get(signature);
    if (!cached) {
      cached = { point: (await this.source.latest([signature])).get(signature) ?? null };
      this.points.set(signature, cached);
    }
    const point = cached.point ?? (await this.lastPoint(signature));
    return point ? toSnapshot(point) : null;
  }

  /** Most recent point within 30 days; used when nothing arrived in the last 10 minutes. */
  async lastPoint(signature: string): Promise<PowerPoint | null> {
    let cached = this.lastPoints.get(signature);
    if (!cached) {
      cached = { point: await this.source.lastPoint(signature) };
      this.lastPoints.set(signature, cached);
    }
    return cached.point;
  }

  /** Totals of today so far, or of the whole local `day` when given (#119). */
  async todayTotals(
    signature: string,
    capabilities: Capabilities,
    day?: PlainDate,
  ): Promise<TodayTotals> {
    const key = day ? `${signature}|${formatPlainDate(day)}` : signature;
    const cache = day ? this.pastToday : this.today;
    const cached = cache.get(key);
    if (cached) return cached;

    const importField: CounterField = 'energy_consumed';
    const exportField: CounterField = 'energy_produced';
    const fields: CounterField[] = [importField];
    if (capabilities.hasExport) fields.push(exportField);
    if (capabilities.hasGas) fields.push('gas_delivered');

    const since = day ? zonedToUtc(day) : localMidnight();
    const until = day ? zonedToUtc(addDays(day, 1)) : undefined;
    const deltas = await this.source.counterDeltas(signature, since, fields, until);
    const importKwh = deltas[importField] ?? 0;
    const totals: TodayTotals = { since: since.toISOString(), importKwh: round(importKwh, 3) };
    if (capabilities.hasExport) {
      const exportKwh = deltas[exportField] ?? 0;
      totals.exportKwh = round(exportKwh, 3);
      totals.netKwh = round(importKwh - exportKwh, 3);
    }
    if (capabilities.hasGas) totals.gasM3 = round(deltas.gas_delivered ?? 0, 3);

    cache.set(key, totals);
    return totals;
  }

  /** Gas use per hour for the last 24 hours (docs/design/2026-11-09-gas-chart.md). */
  async gasSeries(signature: string, now = Date.now(), day?: PlainDate): Promise<GasSeries> {
    const key = day ? `${signature}|${formatPlainDate(day)}` : signature;
    const cache = day ? this.pastGas : this.gas;
    const cached = cache.get(key);
    if (cached) return cached;
    let hours = 24;
    let last = now;
    let to: Date | undefined;
    if (day) {
      // The whole local day: 23, 24 or 25 hours around a DST change.
      const start = zonedToUtc(day).getTime();
      const end = zonedToUtc(addDays(day, 1)).getTime();
      hours = Math.round((end - start) / HOUR_MS);
      last = end - HOUR_MS;
      to = new Date(end);
    }
    // One extra hour before the first displayed hour as baseline.
    const from = new Date(hourStart(last) - hours * HOUR_MS);
    const data = await this.source.gasHourly(signature, from, to);
    const series: GasSeries = {
      hourlyUpdates: detectHourlyUpdates(data.increaseTimes),
      hours: hourlyGas(data.lastPerHour, last, hours),
    };
    cache.set(key, series);
    return series;
  }

  /** Local date (YYYY-MM-DD) of the household's first data point, or null. */
  async firstDay(signature: string): Promise<string | null> {
    const cached = this.first.get(signature);
    if (cached) return cached.day;
    const first = await this.source.firstPoint(signature);
    const day = first ? formatPlainDate(zonedDate(first)) : null;
    this.first.set(signature, { day });
    return day;
  }

  async recentSeries(signature: string, day?: PlainDate): Promise<RecentSeries> {
    const key = day ? `${signature}|${formatPlainDate(day)}` : signature;
    const cache = day ? this.pastRecent : this.recent;
    const cached = cache.get(key);
    if (cached) return cached;
    const windows = day
      ? await this.source.recentPower(signature, zonedToUtc(day), zonedToUtc(addDays(day, 1)))
      : await this.source.recentPower(signature);
    const series: RecentSeries = {
      stepSec: 300,
      points: windows.map(({ t, importKw, exportKw }) => ({
        t,
        // No import value means the logger sent nothing in this window: a gap.
        netKw: importKw === null ? null : netKw(importKw, exportKw ?? 0),
      })),
    };
    cache.set(key, series);
    return series;
  }
}
