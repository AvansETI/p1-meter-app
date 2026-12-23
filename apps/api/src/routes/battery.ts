import {
  BatterySettingsSchema,
  BatterySensitivityQuerySchema,
  BatterySimulationQuerySchema,
  SESSION_HEADER,
  type BatterySensitivity,
  type BatterySimulation,
} from '@p1/shared';
import type { FastifyPluginCallback, FastifyRequest } from 'fastify';
import { InvalidRange, NoSettings, ProfileNotFound, type BatteryService } from '../battery/service';
import type { CapabilityService } from '../data/capabilities';
import type { BatteryRepository } from '../db/battery';
import { VersionConflictError } from '../db/tariffs';
import type { AttemptCounter, SessionStore } from '../sessions';
import { fail, resolveHousehold } from './household';

export interface BatteryRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  battery: BatteryRepository;
  simulation: BatteryService;
  /** Simulation runs per household per hour. */
  runs: AttemptCounter;
  runsPerHour: number;
  /** Sensitivity runs per household per hour. */
  sensitivityRuns: AttemptCounter;
  /** Saves per household per hour. */
  writes: AttemptCounter;
  writesPerHour: number;
}

/** Same allowance as the tariffs: every change in the form is a save. */
export const BATTERY_WRITES_PER_HOUR = 30;
/** A simulation reads all history, so allow fewer runs than saves. */
export const BATTERY_RUNS_PER_HOUR = 10;

/** Home battery settings per household (docs/design/2026-12-23-home-battery.md §3, §7). */
export const batteryRoutes: FastifyPluginCallback<BatteryRouteOptions> = (app, options, done) => {
  const { battery, writes, writesPerHour } = options;
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };
  const household = (request: FastifyRequest, reply: Parameters<typeof fail>[0]) => {
    const header = request.headers[SESSION_HEADER];
    return resolveHousehold(deps, typeof header === 'string' ? header : undefined, reply);
  };

  app.get('/battery/settings', async (request, reply) => {
    const h = await household(request, reply);
    if (!h) return reply;
    return battery.get(h.signature);
  });

  app.put('/battery/settings', async (request, reply) => {
    const h = await household(request, reply);
    if (!h) return reply;
    const body = BatterySettingsSchema.safeParse(request.body);
    const expected = Number(request.headers['if-match']);
    if (!body.success || !Number.isInteger(expected)) return fail(reply, 400, 'invalid_format');
    if (writes.add(h.signature) > writesPerHour) {
      reply.header('retry-after', writes.retryAfterSec(h.signature));
      return fail(reply, 429, 'rate_limited');
    }
    try {
      const saved = battery.save(h.signature, body.data, expected);
      app.log.info({ signature: h.signature, version: saved.version }, 'battery settings saved');
      return saved;
    } catch (error) {
      if (error instanceof VersionConflictError) return fail(reply, 409, 'conflict');
      throw error;
    }
  });

  app.get('/battery/simulation', async (request, reply) => {
    const query = BatterySimulationQuerySchema.safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    const h = await household(request, reply);
    if (!h) return reply;
    if (options.runs.add(h.signature) > options.runsPerHour) {
      reply.header('retry-after', options.runs.retryAfterSec(h.signature));
      return fail(reply, 429, 'rate_limited');
    }
    try {
      return (await options.simulation.simulation(
        h.signature,
        h.capabilities,
        query.data,
      )) satisfies BatterySimulation;
    } catch (error) {
      if (error instanceof InvalidRange) return fail(reply, 400, 'invalid_format');
      if (error instanceof NoSettings) return fail(reply, 404, 'no_settings');
      throw error;
    }
  });

  app.get('/battery/sensitivity', async (request, reply) => {
    const query = BatterySensitivityQuerySchema.safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    const h = await household(request, reply);
    if (!h) return reply;
    if (options.sensitivityRuns.add(h.signature) > options.runsPerHour) {
      reply.header('retry-after', options.sensitivityRuns.retryAfterSec(h.signature));
      return fail(reply, 429, 'rate_limited');
    }
    try {
      return (await options.simulation.sensitivity(
        h.signature,
        h.capabilities,
        query.data,
      )) satisfies BatterySensitivity;
    } catch (error) {
      if (error instanceof NoSettings) return fail(reply, 404, 'no_settings');
      if (error instanceof ProfileNotFound) return fail(reply, 404, 'not_found');
      throw error;
    }
  });

  done();
};
