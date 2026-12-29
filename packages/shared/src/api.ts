import { z } from 'zod';

/** Base path of all API routes. */
export const API_BASE = '/api/v1';

/** Header carrying the session ID on authenticated requests. */
export const SESSION_HEADER = 'x-session';
/** Server version on every API response, so an open app notices a deployment (#64). */
export const VERSION_HEADER = 'x-app-version';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  uptimeSec: z.number(),
  /** Last known InfluxDB status; 'unknown' until the first background check finished. */
  influx: z.enum(['ok', 'unavailable', 'unknown']).optional(),
  /** Price job status per source; absent when the job is disabled. */
  prices: z
    .object({
      electricity: z.enum(['pending', 'ok', 'backoff', 'retrying', 'incomplete']),
      gas: z.enum(['pending', 'ok', 'backoff', 'retrying', 'incomplete']),
    })
    .optional(),
  /** Open-data job status (gas analysis, #68); absent in tests. */
  openData: z
    .object({
      weather: z.enum(['pending', 'ok', 'backoff']),
      cbs: z.enum(['pending', 'ok', 'backoff']),
    })
    .optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export function isHealthResponse(value: unknown): value is HealthResponse {
  return HealthResponseSchema.safeParse(value).success;
}

export const SessionRequestSchema = z.object({
  emonId: z.string().max(64),
});
export type SessionRequest = z.infer<typeof SessionRequestSchema>;

export const CapabilitiesSchema = z.object({
  hasGas: z.boolean(),
  hasExport: z.boolean(),
  /** Whether the kit has an event log (from its device profile). */
  hasLogs: z.boolean(),
  /** ISO timestamp of the most recent data point. */
  lastSeen: z.string(),
});
export type Capabilities = z.infer<typeof CapabilitiesSchema>;

/** Log levels ordered by severity, least severe first. */
export const LOG_LEVELS = ['debug', 'info', 'warning', 'error'] as const;
export const LogLevelSchema = z.enum(LOG_LEVELS);
export type LogLevel = z.infer<typeof LogLevelSchema>;

export const LogEntrySchema = z.object({
  /** ISO timestamp. */
  time: z.string(),
  level: LogLevelSchema,
  message: z.string(),
  fw: z.string(),
  uptimeMs: z.number(),
});
export type LogEntry = z.infer<typeof LogEntrySchema>;

export const LogsResponseSchema = z.object({
  /** Newest first. */
  entries: z.array(LogEntrySchema),
  /** Pass as `before` for the next page; null on the last page. */
  nextBefore: z.string().nullable(),
});
export type LogsResponse = z.infer<typeof LogsResponseSchema>;

export const SessionResponseSchema = z.object({
  sessionId: z.string(),
  signature: z.string(),
  capabilities: CapabilitiesSchema,
  /** The EMON's name, when one is set (docs/design/2026-12-08-multiple-emons.md §4a). */
  name: z.string().optional(),
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

/** Aggregate usage numbers for Settings → About (#63); never per household. */
export const StatsResponseSchema = z.object({
  days: z.number(),
  activeUsers: z.number(),
  /** Absent when InfluxDB could not be queried. */
  activeInstallations: z.number().optional(),
  /** First day of user counting (YYYY-MM-DD) while that is less than `days` days ago. */
  usersSince: z.string().optional(),
});
export type StatsResponse = z.infer<typeof StatsResponseSchema>;

export const API_ERRORS = [
  'invalid_format',
  'not_found',
  /** A 2026 kit that sends log messages but no meter data yet; not a failed lookup (#150). */
  'no_meter_data',
  'rate_limited',
  'session_expired',
  'upstream_unavailable',
  /** The data was changed by someone else since it was loaded. */
  'conflict',
  /** Admin login failed or no admin session (#94); the same answer for every cause. */
  'unauthorized',
  /** Home battery results asked before the battery settings are saved (#125). */
  'no_settings',
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];

export const ErrorResponseSchema = z.object({ error: z.enum(API_ERRORS) });
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
