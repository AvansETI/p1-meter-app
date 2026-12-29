import type { Capabilities, LogEntry, LogLevel } from '@p1/shared';

/** Latest instantaneous power of one household. */
export interface PowerPoint {
  time: string;
  /** `power_consumed`, kW. */
  importKw: number;
  /** `power_produced`, kW. */
  exportKw: number;
}

/** Raw counter increases since a moment, per Influx field name. */
export type CounterDeltas = Partial<Record<CounterField, number>>;
export type CounterField = 'energy_consumed' | 'energy_produced' | 'gas_delivered';

/** One 5-minute window of mean power; null when the logger sent nothing. */
export interface PowerWindow {
  t: string;
  importKw: number | null;
  exportKw: number | null;
}

/** Gas counter per hour and the moments it increased (for the hourly-update check). */
export interface GasData {
  /** Start of hour (ms) → last `gas_delivered` value in that hour. */
  lastPerHour: Map<number, number>;
  /** Times (ms) at which the counter increased. */
  increaseTimes: number[];
}

/** Last gas counter reading of one local day (design gas analysis §3). */
export interface GasDayEnd {
  /** YYYY-MM-DD, Europe/Amsterdam. */
  day: string;
  /** Time (ms) of the reading and the end of its day (next local midnight). */
  time: number;
  dayEnd: number;
  value: number;
}

/** Selection of kit log entries; `from` is inclusive, `to` exclusive. */
export interface LogQuery {
  /** Entries at this level or more severe. */
  minLevel: LogLevel;
  from: Date;
  to: Date;
  limit: number;
}

/** Read access to household data; InfluxDB in production, a fake in tests. */
export interface HouseholdDataSource {
  /** Capabilities of a household, or `null` when it has no data in the last 30 days. */
  detect(signature: string): Promise<Capabilities | null>;
  /** Whether the kit sent any log message in the last 30 days (kits that send logs only). */
  hasKitLogs(signature: string): Promise<boolean>;
  /** Latest point in the last 10 minutes for each of the given households (one query). */
  latest(signatures: string[]): Promise<Map<string, PowerPoint>>;
  /** Most recent point in the last 30 days, for "last seen" when not live. */
  lastPoint(signature: string): Promise<PowerPoint | null>;
  /** Increase of the given counters since `since` (until `until`, default now). */
  counterDeltas(
    signature: string,
    since: Date,
    fields: CounterField[],
    until?: Date,
  ): Promise<CounterDeltas>;
  /** Last counter value at or before each instant, looking back at most `lookbackMs`. */
  countersAt(
    signature: string,
    fields: CounterField[],
    instants: Date[],
    lookbackMs: number,
  ): Promise<Array<Partial<Record<CounterField, number>>>>;
  /** Last value per quarter hour (key: quarter start ms) of each counter in [from, to). */
  quarterCounters(
    signature: string,
    fields: CounterField[],
    from: Date,
    to: Date,
  ): Promise<Map<CounterField, Map<number, number>>>;
  /** Last value and its time (ms) of each counter before `before`, within `lookbackMs`. */
  lastBefore(
    signature: string,
    fields: CounterField[],
    before: Date,
    lookbackMs: number,
  ): Promise<Map<CounterField, { time: number; value: number }>>;
  /** Time of the household's first data point, or null. */
  firstPoint(signature: string): Promise<Date | null>;
  /** Gas counter per hour since `from` (until `to`, default now), and its increase times. */
  gasHourly(signature: string, from: Date, to?: Date): Promise<GasData>;
  /** Last gas reading per local day in [from, to) (gas analysis, #68); `to` defaults to now. */
  gasDayEnds(signature: string, from: Date, to?: Date): Promise<GasDayEnd[]>;
  /** Households with gas data since `from`; internal use only, never sent to a client. */
  gasSignatures(from: Date): Promise<string[]>;
  /** Households with electricity data since `from`; internal use only, never sent to a client. */
  signatures(from: Date): Promise<string[]>;
  /** 5-minute mean power over the last 24 hours. */
  recentPower(signature: string, from?: Date, to?: Date): Promise<PowerWindow[]>;
  /** Number of distinct households (signatures) with data in the last `days` days. */
  activeSignatureCount(days: number): Promise<number>;
  /** Kit log entries of one household, newest first, at most `query.limit`. */
  logs(signature: string, query: LogQuery): Promise<LogEntry[]>;
  /** Log entries strictly newer than the given time (ms) per household, oldest first (one query). */
  logsSince(
    signatures: string[],
    afterBySignature: Map<string, number>,
  ): Promise<Map<string, LogEntry[]>>;
  ping(): Promise<boolean>;
}

/** The data store could not be reached or failed; details are logged, never returned. */
export class UpstreamError extends Error {
  override name = 'UpstreamError';
}
