import { LogLevelSchema, SESSION_HEADER, type LogLevel, type LogsResponse } from '@p1/shared';
import type { FastifyPluginCallback } from 'fastify';
import type { LogPoller } from '../logs/poller';
import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  MAX_WINDOW_MS,
  resolveWindow,
  supportsLogs,
  type LogService,
} from '../logs/service';
import type { SessionStore } from '../sessions';
import { fail, upstream } from './household';

export interface LogsRouteOptions {
  sessions: SessionStore;
  logs: LogService;
  poller: LogPoller;
  maxStreamsPerSession?: number;
  heartbeatMs?: number;
}

interface LogsQuery {
  minLevel?: string;
  from?: string;
  to?: string;
  before?: string;
  limit?: string;
}

const headerSession = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;

const parseDate = (value: string | undefined): Date | null | undefined => {
  if (value === undefined) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time);
};

export const logsRoutes: FastifyPluginCallback<LogsRouteOptions> = (app, options, done) => {
  const { sessions, logs, poller } = options;
  const maxStreams = options.maxStreamsPerSession ?? 2;
  const heartbeatMs = options.heartbeatMs ?? 25_000;
  const openStreams = new Map<string, number>();

  app.get<{ Querystring: LogsQuery }>('/logs', async (request, reply) => {
    const signature = sessions.get(headerSession(request.headers[SESSION_HEADER]));
    if (!signature) return fail(reply, 401, 'session_expired');

    const { minLevel: level = 'debug' } = request.query;
    const parsedLevel = LogLevelSchema.safeParse(level);
    const from = parseDate(request.query.from);
    const to = parseDate(request.query.to);
    const before = parseDate(request.query.before);
    const limit = request.query.limit === undefined ? DEFAULT_LIMIT : Number(request.query.limit);
    if (
      !parsedLevel.success ||
      from === null ||
      to === null ||
      before === null ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      !resolveWindow(from, to)
    ) {
      return fail(reply, 400, 'invalid_format');
    }

    const page = await upstream(app.log, reply, () =>
      logs.page(signature, {
        minLevel: parsedLevel.data satisfies LogLevel,
        from,
        to,
        before,
        limit: Math.min(limit, MAX_LIMIT),
      }),
    );
    return page === undefined ? reply : (page satisfies LogsResponse);
  });

  // EventSource cannot send headers, so the session comes as query parameter here.
  app.get<{ Querystring: { session?: string; after?: string } }>(
    '/logs/stream',
    async (request, reply) => {
      const sessionId = request.query.session;
      const signature = sessions.get(sessionId);
      if (!signature || !sessionId) return fail(reply, 401, 'session_expired');
      const requested = parseDate(request.query.after);
      if (requested === null) return fail(reply, 400, 'invalid_format');
      // A stale `after` must not make every poll scan the whole history.
      const oldest = Date.now() - MAX_WINDOW_MS;
      const after = requested && requested.getTime() < oldest ? new Date(oldest) : requested;
      // No log for this kit: nothing to stream, and 204 stops EventSource from reconnecting.
      if (!supportsLogs(signature)) return reply.code(204).send();
      if ((openStreams.get(sessionId) ?? 0) >= maxStreams) return fail(reply, 429, 'rate_limited');
      openStreams.set(sessionId, (openStreams.get(sessionId) ?? 0) + 1);

      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 5000\n\n');

      const unsubscribe = poller.subscribe(
        signature,
        (entries) => {
          res.write(`event: log\ndata: ${JSON.stringify(entries)}\n\n`);
        },
        after?.getTime(),
      );
      const heartbeat = setInterval(() => res.write(': ping\n\n'), heartbeatMs);

      request.raw.once('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
        const remaining = (openStreams.get(sessionId) ?? 1) - 1;
        if (remaining > 0) openStreams.set(sessionId, remaining);
        else openStreams.delete(sessionId);
      });
    },
  );

  done();
};
