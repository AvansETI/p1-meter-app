import { InfluxDB, type QueryApi } from '@influxdata/influxdb-client';
import {
  EMON_LOG_MEASUREMENT,
  EMON_MEASUREMENT,
  LOG_LEVELS,
  LogLevelSchema,
  SIGNATURE_PATTERN,
  profileFor,
  type Capabilities,
  type LogEntry,
} from '@p1/shared';
import { dayKey } from '../usage/tracker';
import { decideOrientation, type DayStats } from './orientation';
import { plausibleIncrease } from './steps';
import {
  UpstreamError,
  type CounterDeltas,
  type CounterField,
  type GasData,
  type GasDayEnd,
  type HouseholdDataSource,
  type LogQuery,
  type PowerPoint,
  type PowerWindow,
} from './source';

export interface InfluxOptions {
  url: string;
  org: string;
  bucket: string;
  token: string;
  timeoutMs: number;
}

const DETECTION_WINDOW = '-30d';
/** Max signatures per regex filter, to keep queries a sane size. */
const LATEST_BATCH = 200;

const num = (value: unknown) => (typeof value === 'number' ? value : null);

/** Groups rows of power fields into one PowerPoint per signature (latest time wins). */
function toPowerPoints(rows: Record<string, unknown>[]): Map<string, PowerPoint> {
  const points = new Map<string, PowerPoint>();
  for (const row of rows) {
    const { signature, _field, _time } = row;
    const value = num(row._value);
    if (typeof signature !== 'string' || typeof _time !== 'string' || value === null) continue;
    const point = points.get(signature) ?? { time: _time, importKw: 0, exportKw: 0 };
    if (_time > point.time) point.time = _time;
    if (_field === 'power_consumed') point.importKw = value;
    if (_field === 'power_produced') point.exportKw = value;
    points.set(signature, point);
  }
  return points;
}

/** Max log entries per poll for all households together. */
const LOGS_SINCE_LIMIT = 500;

/** Pivoted `kit_log` row → entry; rows without a valid time or level are dropped. */
function toLogEntry(row: Record<string, unknown>): LogEntry | null {
  const level = LogLevelSchema.safeParse(row.level);
  if (typeof row._time !== 'string' || !level.success) return null;
  return {
    time: row._time,
    level: level.data,
    message: typeof row.message === 'string' ? row.message : '',
    fw: typeof row.fw === 'string' ? row.fw : '',
    uptimeMs: num(row.uptime_ms) ?? 0,
  };
}

/** Flux string literal; JSON escaping is a valid subset of Flux string escaping. */
const literal = (value: string) => JSON.stringify(value);

/**
 * Short, log-safe description of a query error: name, HTTP status and message, plus the
 * underlying cause (e.g. ECONNREFUSED, certificate errors). Never the query text, which
 * contains the signature; any signature in a message is masked by the logger as well.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const status = (error as { statusCode?: unknown }).statusCode;
  const cause = error.cause instanceof Error ? error.cause : undefined;
  const causeCode = (cause as { code?: unknown } | undefined)?.code;
  const parts = [
    error.name,
    typeof status === 'number' ? `HTTP ${status}` : undefined,
    error.message.slice(0, 200),
    cause
      ? `cause: ${typeof causeCode === 'string' ? causeCode + ' ' : ''}${cause.message.slice(0, 200)}`
      : undefined,
  ];
  return parts.filter(Boolean).join(' — ');
}

/** Values are inlined into Flux (OSS has no query parameters), so only normalized IDs pass. */
function assertNormalized(signature: string): void {
  if (!SIGNATURE_PATTERN.test(signature)) throw new Error('signature must be normalized');
}

export class InfluxDataSource implements HouseholdDataSource {
  private readonly queryApi: QueryApi;

  constructor(private readonly options: InfluxOptions) {
    this.queryApi = new InfluxDB({
      url: options.url,
      token: options.token,
      timeout: options.timeoutMs,
    }).getQueryApi(options.org);
  }

  async detect(signature: string): Promise<Capabilities | null> {
    assertNormalized(signature);

    const rows = await this.query(this.detectionFlux(signature));
    const summary = rows.filter((row) => row.result === 'summary');
    const lastSeen = summary.find((row) => row.key === 'last')?._time;
    if (typeof lastSeen !== 'string') return null;

    const max = (field: string) => {
      const value = summary.find((row) => row.key === field)?._value;
      return typeof value === 'number' ? value : 0;
    };

    // Daily rows are keyed by window end time; assemble one DayStats per day.
    const days = new Map<string, DayStats>();
    const day = (time: string) => {
      let stats = days.get(time);
      if (!stats) {
        stats = { points: 0, importKwh: null, deltaConsumed: null, deltaProduced: null };
        days.set(time, stats);
      }
      return stats;
    };
    for (const row of rows) {
      if (typeof row._time !== 'string' || typeof row._value !== 'number') continue;
      if (row.result === 'count') day(row._time).points = row._value;
      if (row.result === 'integral') day(row._time).importKwh = row._value;
      if (row.result === 'spread' && row._field === 'energy_consumed') {
        day(row._time).deltaConsumed = row._value;
      }
      if (row.result === 'spread' && row._field === 'energy_produced') {
        day(row._time).deltaProduced = row._value;
      }
    }

    return {
      hasGas: max('gas_delivered') > 0,
      hasExport: max('power_produced') > 0,
      hasLogs: profileFor(signature)?.supportsLogs ?? false,
      lastSeen,
      ...decideOrientation([...days.values()]),
    };
  }

  async latest(signatures: string[]): Promise<Map<string, PowerPoint>> {
    const result = new Map<string, PowerPoint>();
    for (let i = 0; i < signatures.length; i += LATEST_BATCH) {
      const batch = signatures.slice(i, i + LATEST_BATCH);
      batch.forEach(assertNormalized);
      // A regex on the tag is pushed down to storage; contains() is not.
      const pattern = `/^(${batch.join('|')})$/`;
      const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: -10m)
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature =~ ${pattern})
  |> filter(fn: (r) => r._field == "power_consumed" or r._field == "power_produced")
  |> last()`);
      for (const [sig, point] of toPowerPoints(rows)) result.set(sig, point);
    }
    return result;
  }

  async lastPoint(signature: string): Promise<PowerPoint | null> {
    assertNormalized(signature);
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${DETECTION_WINDOW})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => r._field == "power_consumed" or r._field == "power_produced")
  |> last()`);
    return toPowerPoints(rows).get(signature) ?? null;
  }

  async counterDeltas(
    signature: string,
    since: Date,
    fields: CounterField[],
  ): Promise<CounterDeltas> {
    assertNormalized(signature);
    if (fields.length === 0) return {};
    const fieldFilter = fields.map((f) => `r._field == ${literal(f)}`).join(' or ');
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${since.toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => ${fieldFilter})
  |> aggregateWindow(every: 5m, fn: last, createEmpty: false, timeSrc: "_start")
  |> keep(columns: ["_time", "_field", "_value"])
  |> sort(columns: ["_time"])`);
    // Steps that go down or are impossibly large (re-based counter) do not count.
    const byField = new Map<CounterField, Array<{ time: number; value: number }>>();
    for (const row of rows) {
      const value = num(row._value);
      const field = row._field as CounterField;
      if (value === null || typeof row._time !== 'string' || !fields.includes(field)) continue;
      const points = byField.get(field) ?? [];
      points.push({ time: Date.parse(row._time), value });
      byField.set(field, points);
    }
    const deltas: CounterDeltas = {};
    for (const [field, points] of byField) {
      points.sort((a, b) => a.time - b.time);
      deltas[field] = plausibleIncrease(field, points);
    }
    return deltas;
  }

  async countersAt(
    signature: string,
    fields: CounterField[],
    instants: Date[],
    lookbackMs: number,
  ): Promise<Array<Partial<Record<CounterField, number>>>> {
    assertNormalized(signature);
    if (instants.length === 0) return [];
    const fieldFilter = fields.map((f) => `r._field == ${literal(f)}`).join(' or ');
    const parts = instants.map(
      (instant, i) => `from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${new Date(instant.getTime() - lookbackMs).toISOString()}, stop: ${new Date(instant.getTime() + 1).toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => ${fieldFilter})
  |> last()
  |> yield(name: "at${i}")`,
    );
    const rows = await this.query(parts.join('\n'));
    const result = instants.map((): Partial<Record<CounterField, number>> => ({}));
    for (const row of rows) {
      const index = Number(String(row.result).replace('at', ''));
      const value = num(row._value);
      const target = result[index];
      if (target && value !== null && fields.includes(row._field as CounterField)) {
        target[row._field as CounterField] = value;
      }
    }
    return result;
  }

  async quarterCounters(
    signature: string,
    fields: CounterField[],
    from: Date,
    to: Date,
  ): Promise<Map<CounterField, Map<number, number>>> {
    assertNormalized(signature);
    const fieldFilter = fields.map((f) => `r._field == ${literal(f)}`).join(' or ');
    // Quarter windows in UTC coincide with local quarters (the offset is whole hours).
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${from.toISOString()}, stop: ${to.toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => ${fieldFilter})
  |> aggregateWindow(every: 15m, fn: last, createEmpty: false, timeSrc: "_start")
  |> keep(columns: ["_time", "_field", "_value"])`);
    const result = new Map<CounterField, Map<number, number>>(fields.map((f) => [f, new Map()]));
    for (const row of rows) {
      const value = num(row._value);
      const target = result.get(row._field as CounterField);
      if (target && typeof row._time === 'string' && value !== null) {
        target.set(Date.parse(row._time), value);
      }
    }
    return result;
  }

  async lastBefore(
    signature: string,
    fields: CounterField[],
    before: Date,
    lookbackMs: number,
  ): Promise<Map<CounterField, { time: number; value: number }>> {
    assertNormalized(signature);
    const fieldFilter = fields.map((f) => `r._field == ${literal(f)}`).join(' or ');
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${new Date(before.getTime() - lookbackMs).toISOString()}, stop: ${before.toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => ${fieldFilter})
  |> last()
  |> keep(columns: ["_time", "_field", "_value"])`);
    const result = new Map<CounterField, { time: number; value: number }>();
    for (const row of rows) {
      const value = num(row._value);
      const field = row._field as CounterField;
      if (fields.includes(field) && typeof row._time === 'string' && value !== null) {
        result.set(field, { time: Date.parse(row._time), value });
      }
    }
    return result;
  }

  async firstPoint(signature: string): Promise<Date | null> {
    assertNormalized(signature);
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: 0)
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => r._field == "power_consumed")
  |> first()`);
    const time = rows[0]?._time;
    return typeof time === 'string' ? new Date(time) : null;
  }

  async gasHourly(signature: string, from: Date): Promise<GasData> {
    assertNormalized(signature);
    const rows = await this.query(`
gas = from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${from.toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => r._field == "gas_delivered")
gas
  |> aggregateWindow(every: 1h, fn: last, createEmpty: false, timeSrc: "_start")
  |> yield(name: "hourly")
gas
  |> difference()
  |> filter(fn: (r) => r._value > 0.0)
  |> keep(columns: ["_time", "_value"])
  |> yield(name: "increases")`);
    const lastPerHour = new Map<number, number>();
    const increaseTimes: number[] = [];
    for (const row of rows) {
      const value = num(row._value);
      if (typeof row._time !== 'string' || value === null) continue;
      if (row.result === 'hourly') lastPerHour.set(Date.parse(row._time), value);
      if (row.result === 'increases') increaseTimes.push(Date.parse(row._time));
    }
    return { lastPerHour, increaseTimes };
  }

  async gasDayEnds(signature: string, from: Date, to?: Date): Promise<GasDayEnd[]> {
    assertNormalized(signature);
    const rows = await this.query(`
import "timezone"
option location = timezone.location(name: "Europe/Amsterdam")
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${from.toISOString()}${to ? `, stop: ${to.toISOString()}` : ''})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => r._field == "gas_delivered")
  |> window(every: 1d)
  |> last()
  |> keep(columns: ["_stop", "_time", "_value"])`);
    return rows.flatMap((row) => {
      const value = num(row._value);
      if (typeof row._time !== 'string' || typeof row._stop !== 'string' || value === null) {
        return [];
      }
      const dayEnd = Date.parse(row._stop);
      return [{ day: dayKey(new Date(dayEnd - 1)), time: Date.parse(row._time), dayEnd, value }];
    });
  }

  async gasSignatures(from: Date): Promise<string[]> {
    const rows = await this.query(`import "influxdata/influxdb/schema"
schema.tagValues(
  bucket: ${literal(this.options.bucket)},
  tag: "signature",
  predicate: (r) => r._field == "gas_delivered",
  start: ${from.toISOString()},
)`);
    return rows.flatMap((row) =>
      typeof row._value === 'string' && SIGNATURE_PATTERN.test(row._value) ? [row._value] : [],
    );
  }

  async recentPower(signature: string): Promise<PowerWindow[]> {
    assertNormalized(signature);
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: -24h)
  |> filter(fn: (r) => r._measurement == ${literal(EMON_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => r._field == "power_consumed" or r._field == "power_produced")
  |> aggregateWindow(every: 5m, fn: mean, createEmpty: true)
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> sort(columns: ["_time"])`);
    return rows.flatMap((row) =>
      typeof row._time === 'string'
        ? [{ t: row._time, importKw: num(row.power_consumed), exportKw: num(row.power_produced) }]
        : [],
    );
  }

  async activeSignatureCount(days: number): Promise<number> {
    // tagValues reads the index instead of the data, so 30 days are cheap.
    const rows = await this.query(`import "influxdata/influxdb/schema"
schema.tagValues(bucket: ${literal(this.options.bucket)}, tag: "signature", start: -${Math.round(days)}d)
  |> count()`);
    const value = rows[0]?._value;
    return typeof value === 'number' ? value : 0;
  }

  async logs(signature: string, query: LogQuery): Promise<LogEntry[]> {
    assertNormalized(signature);
    const levels = LOG_LEVELS.slice(LOG_LEVELS.indexOf(query.minLevel))
      .map((level) => `r.level == ${literal(level)}`)
      .join(' or ');
    const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${query.from.toISOString()}, stop: ${query.to.toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_LOG_MEASUREMENT)} and r.signature == ${literal(signature)})
  |> filter(fn: (r) => ${levels})
  |> filter(fn: (r) => r._field == "message" or r._field == "fw" or r._field == "uptime_ms")
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> group()
  |> sort(columns: ["_time"], desc: true)
  |> limit(n: ${Math.trunc(query.limit)})`);
    return rows.flatMap((row) => toLogEntry(row) ?? []);
  }

  async logsSince(
    signatures: string[],
    afterBySignature: Map<string, number>,
  ): Promise<Map<string, LogEntry[]>> {
    const result = new Map<string, LogEntry[]>();
    for (let i = 0; i < signatures.length; i += LATEST_BATCH) {
      const batch = signatures.slice(i, i + LATEST_BATCH);
      batch.forEach(assertNormalized);
      const start = Math.min(...batch.map((signature) => afterBySignature.get(signature) ?? 0));
      const pattern = `/^(${batch.join('|')})$/`;
      const rows = await this.query(`
from(bucket: ${literal(this.options.bucket)})
  |> range(start: ${new Date(start).toISOString()})
  |> filter(fn: (r) => r._measurement == ${literal(EMON_LOG_MEASUREMENT)} and r.signature =~ ${pattern})
  |> filter(fn: (r) => r._field == "message" or r._field == "fw" or r._field == "uptime_ms")
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> group(columns: ["signature"])
  |> sort(columns: ["_time"], desc: true)
  |> limit(n: ${LOGS_SINCE_LIMIT})`);
      for (const row of rows) {
        const entry = toLogEntry(row);
        const { signature } = row;
        if (!entry || typeof signature !== 'string') continue;
        if (Date.parse(entry.time) <= (afterBySignature.get(signature) ?? 0)) continue;
        const list = result.get(signature) ?? [];
        list.push(entry);
        result.set(signature, list);
      }
    }
    // Rows arrive newest first; listeners get oldest first.
    for (const list of result.values()) list.reverse();
    return result;
  }

  async ping(): Promise<boolean> {
    try {
      const res = await fetch(new URL('/ping', this.options.url), {
        // A ping is a quick reachability check; do not wait the full query timeout.
        signal: AbortSignal.timeout(Math.min(this.options.timeoutMs, 3000)),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private detectionFlux(signature: string): string {
    const { bucket } = this.options;
    const measurement = EMON_MEASUREMENT;
    return `
import "timezone"
option location = timezone.location(name: "Europe/Amsterdam")

data = from(bucket: ${literal(bucket)})
  |> range(start: ${DETECTION_WINDOW})
  |> filter(fn: (r) => r._measurement == ${literal(measurement)} and r.signature == ${literal(signature)})
power = data |> filter(fn: (r) => r._field == "power_consumed")

last = power |> last() |> group() |> map(fn: (r) => ({_time: r._time, _value: r._value, key: "last"}))
maxes = data
  |> filter(fn: (r) => r._field == "gas_delivered" or r._field == "power_produced")
  |> max()
  |> group()
  |> map(fn: (r) => ({_time: r._time, _value: r._value, key: r._field}))
union(tables: [last, maxes]) |> yield(name: "summary")

power |> aggregateWindow(every: 1d, fn: count, createEmpty: false) |> yield(name: "count")
power
  |> aggregateWindow(every: 1d, fn: (column, tables=<-) => tables |> integral(unit: 1h, column: column), createEmpty: false)
  |> yield(name: "integral")
data
  |> filter(fn: (r) => r._field == "energy_consumed" or r._field == "energy_produced")
  |> aggregateWindow(every: 1d, fn: spread, createEmpty: false)
  |> yield(name: "spread")
`;
  }

  private async query(flux: string): Promise<Record<string, unknown>[]> {
    try {
      return await this.queryApi.collectRows<Record<string, unknown>>(flux);
    } catch (error) {
      throw new UpstreamError(`InfluxDB query failed: ${describeError(error)}`);
    }
  }
}
