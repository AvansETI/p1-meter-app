import { profileFor, type LogEntry, type LogLevel, type LogsResponse } from '@p1/shared';
import { LRUCache } from 'lru-cache';
import type { HouseholdDataSource } from '../data/source';

const HOUR_MS = 60 * 60 * 1000;
export const DEFAULT_WINDOW_MS = 24 * HOUR_MS;
export const MAX_WINDOW_MS = 30 * 24 * HOUR_MS;
export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;

export interface LogsOptions {
  minLevel: LogLevel;
  from?: Date;
  to?: Date;
  /** Exclusive upper time bound: the `nextBefore` of the previous page. */
  before?: Date;
  limit: number;
}

const EMPTY: LogsResponse = { entries: [], nextBefore: null };

/**
 * The window of a request: `to` defaults to now, `from` to 24 hours before `to`.
 * Null when it is empty or longer than 30 days.
 */
export function resolveWindow(
  from: Date | undefined,
  to: Date | undefined,
  now = Date.now(),
): { from: Date; to: Date } | null {
  const end = to ?? new Date(now);
  const start = from ?? new Date(end.getTime() - DEFAULT_WINDOW_MS);
  const length = end.getTime() - start.getTime();
  return length > 0 && length <= MAX_WINDOW_MS ? { from: start, to: end } : null;
}

/** Whether a household's kit writes a log; the one rule for API and menu. */
export const supportsLogs = (signature: string) => profileFor(signature)?.supportsLogs === true;

/** Kit log pages with a short cache. Profiles without logs get an empty answer, no query. */
export class LogService {
  private readonly cache = new LRUCache<string, { page: LogsResponse }>({
    max: 1_000,
    ttl: 10_000,
  });

  constructor(private readonly source: HouseholdDataSource) {}

  async page(signature: string, options: LogsOptions, now = Date.now()): Promise<LogsResponse> {
    if (!supportsLogs(signature)) return EMPTY;
    const window = resolveWindow(options.from, options.to, now);
    if (!window) return EMPTY;

    // Defaults are part of the key as "unset", so repeated default requests share an entry.
    const key = [
      signature,
      options.minLevel,
      options.from?.getTime() ?? '',
      options.to?.getTime() ?? '',
      options.before?.getTime() ?? '',
      options.limit,
    ].join('|');
    const cached = this.cache.get(key);
    if (cached) return cached.page;

    const to = options.before && options.before < window.to ? options.before : window.to;
    // One extra row tells whether another page follows.
    const rows =
      to > window.from
        ? await this.source.logs(signature, {
            minLevel: options.minLevel,
            from: window.from,
            to,
            limit: options.limit + 1,
          })
        : [];
    const entries = rows.slice(0, options.limit);
    const last = entries.at(-1);
    const page = {
      entries,
      nextBefore: rows.length > options.limit && last ? last.time : null,
    };
    this.cache.set(key, { page });
    return page;
  }

  /** New entries (oldest first) per supported household; one source query for all. */
  async since(
    signatures: string[],
    afterBySignature: Map<string, number>,
  ): Promise<Map<string, LogEntry[]>> {
    const supported = signatures.filter(supportsLogs);
    if (supported.length === 0) return new Map();
    return this.source.logsSince(supported, afterBySignature);
  }
}
