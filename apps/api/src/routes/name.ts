import { NameBodySchema, SESSION_HEADER, type NameResponse } from '@p1/shared';
import type { FastifyPluginCallback } from 'fastify';
import type { CapabilityService } from '../data/capabilities';
import type { NameStore } from '../db/names';
import type { AttemptCounter, SessionStore } from '../sessions';
import { fail, resolveHousehold } from './household';

export interface NameRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  names: NameStore;
  /** Saves per household per hour. */
  writes: AttemptCounter;
  writesPerHour: number;
}

export const NAME_WRITES_PER_HOUR = 30;

/** EMON name per household (docs/design/2026-12-08-multiple-emons.md §4a); never logged. */
export const nameRoutes: FastifyPluginCallback<NameRouteOptions> = (app, options, done) => {
  const { names, writes, writesPerHour } = options;
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };

  app.get('/name', async (request, reply) => {
    const header = request.headers[SESSION_HEADER];
    const found = await resolveHousehold(
      deps,
      typeof header === 'string' ? header : undefined,
      reply,
    );
    if (!found) return reply;
    return { name: names.get(found.signature) } satisfies NameResponse;
  });

  app.put('/name', async (request, reply) => {
    const header = request.headers[SESSION_HEADER];
    const found = await resolveHousehold(
      deps,
      typeof header === 'string' ? header : undefined,
      reply,
    );
    if (!found) return reply;
    const body = NameBodySchema.safeParse(request.body);
    if (!body.success) return fail(reply, 400, 'invalid_format');
    if (writes.add(found.signature) > writesPerHour) {
      reply.header('retry-after', writes.retryAfterSec(found.signature));
      return fail(reply, 429, 'rate_limited');
    }
    names.set(found.signature, body.data.name);
    return { name: names.get(found.signature) } satisfies NameResponse;
  });

  done();
};
