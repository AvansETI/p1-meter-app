import {
  ElectricitySettingsSchema,
  ProfileBodySchema,
  SESSION_HEADER,
  type ElectricitySettingsResponse,
  type ProfileResponse,
  type ProfileSaved,
} from '@p1/shared';
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { CapabilityService } from '../data/capabilities';
import type { ElectricitySettingsStore } from '../db/electricity-settings';
import type { HouseholdStore } from '../db/household';
import type { AttemptCounter, SessionStore } from '../sessions';
import { fail, resolveHousehold } from './household';

export interface SettingsRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  households: HouseholdStore;
  electricity: ElectricitySettingsStore;
  /** Saves per household per hour. */
  writes: AttemptCounter;
  writesPerHour: number;
}

export const SETTINGS_WRITES_PER_HOUR = 120;

/**
 * Household profile with its details and the electricity settings, per signature
 * (docs/design/2026-12-29-server-side-settings.md §4). Never logged.
 */
export const settingsRoutes: FastifyPluginCallback<SettingsRouteOptions> = (app, options, done) => {
  const { households, electricity, writes, writesPerHour } = options;
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };

  const household = async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers[SESSION_HEADER];
    return resolveHousehold(deps, typeof header === 'string' ? header : undefined, reply);
  };
  const limited = (signature: string, reply: FastifyReply) => {
    if (writes.add(signature) <= writesPerHour) return false;
    reply.header('retry-after', writes.retryAfterSec(signature));
    return true;
  };

  app.get('/profile', async (request, reply) => {
    const found = await household(request, reply);
    if (!found) return reply;
    return households.get(found.signature) satisfies ProfileResponse;
  });

  app.put('/profile', async (request, reply) => {
    const body = ProfileBodySchema.safeParse(request.body);
    if (!body.success) return fail(reply, 400, 'invalid_format');
    const found = await household(request, reply);
    if (!found) return reply;
    if (limited(found.signature, reply)) return fail(reply, 429, 'rate_limited');
    const updatedAt = households.save(found.signature, body.data);
    return { updatedAt } satisfies ProfileSaved;
  });

  app.get('/electricity/settings', async (request, reply) => {
    const found = await household(request, reply);
    if (!found) return reply;
    return electricity.get(found.signature) satisfies ElectricitySettingsResponse;
  });

  app.put('/electricity/settings', async (request, reply) => {
    const body = z.object({ settings: ElectricitySettingsSchema }).strict().safeParse(request.body);
    if (!body.success) return fail(reply, 400, 'invalid_format');
    const found = await household(request, reply);
    if (!found) return reply;
    if (limited(found.signature, reply)) return fail(reply, 429, 'rate_limited');
    return {
      updatedAt: electricity.save(found.signature, body.data.settings),
    } satisfies ProfileSaved;
  });

  done();
};
