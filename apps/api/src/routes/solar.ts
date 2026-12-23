import { SESSION_HEADER, SolarSettingsSchema } from '@p1/shared';
import type { FastifyPluginCallback, FastifyRequest } from 'fastify';
import type { CapabilityService } from '../data/capabilities';
import type { SolarRepository } from '../db/solar';
import { VersionConflictError } from '../db/tariffs';
import type { AttemptCounter, SessionStore } from '../sessions';
import { fail, resolveHousehold } from './household';

export interface SolarRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  solar: SolarRepository;
  /** Saves per household per hour. */
  writes: AttemptCounter;
  writesPerHour: number;
}

/** Same allowance as the battery: every change in the form is a save. */
export const SOLAR_WRITES_PER_HOUR = 30;

/** Solar panel settings per household (docs/design/2026-12-23-solar-panels.md §3, §6). */
export const solarRoutes: FastifyPluginCallback<SolarRouteOptions> = (app, options, done) => {
  const { solar, writes, writesPerHour } = options;
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };
  const household = (request: FastifyRequest, reply: Parameters<typeof fail>[0]) => {
    const header = request.headers[SESSION_HEADER];
    return resolveHousehold(deps, typeof header === 'string' ? header : undefined, reply);
  };

  app.get('/solar/settings', async (request, reply) => {
    const h = await household(request, reply);
    if (!h) return reply;
    return solar.get(h.signature);
  });

  app.put('/solar/settings', async (request, reply) => {
    const h = await household(request, reply);
    if (!h) return reply;
    const body = SolarSettingsSchema.safeParse(request.body);
    const expected = Number(request.headers['if-match']);
    if (!body.success || !Number.isInteger(expected)) return fail(reply, 400, 'invalid_format');
    if (writes.add(h.signature) > writesPerHour) {
      reply.header('retry-after', writes.retryAfterSec(h.signature));
      return fail(reply, 429, 'rate_limited');
    }
    try {
      const saved = solar.save(h.signature, body.data, expected);
      app.log.info({ signature: h.signature, version: saved.version }, 'solar settings saved');
      return saved;
    } catch (error) {
      if (error instanceof VersionConflictError) return fail(reply, 409, 'conflict');
      throw error;
    }
  });

  done();
};
