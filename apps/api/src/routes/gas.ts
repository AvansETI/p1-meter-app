import {
  GasAnalysisQuerySchema,
  GasComparisonQuerySchema,
  GasHourlyQuerySchema,
  HouseholdProfileSchema,
  GasSettingsBodySchema,
  SESSION_HEADER,
  type GasAnalysis,
  type GasComparison,
  type GasHourly,
  type GasSettingsResponse,
  type GasSettingsSaved,
} from '@p1/shared';
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import type { CapabilityService } from '../data/capabilities';
import type { GasService } from '../gas/service';
import type { SessionStore } from '../sessions';
import { fail, resolveHousehold, upstream } from './household';

export interface GasRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  gas: GasService;
}

/**
 * Gas analysis, comparison, profile sharing (docs/design/2026-11-15-gas-analysis.md §6) and
 * shared settings (docs/design/2026-11-15-shared-gas-settings.md §5).
 */
export const gasRoutes: FastifyPluginCallback<GasRouteOptions> = (app, options, done) => {
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };

  /**
   * The household behind the session, only when it has gas unless `gasOnly` is false (profile
   * and settings serve the electricity analysis too); otherwise the error is sent.
   */
  async function household(request: FastifyRequest, reply: FastifyReply, gasOnly = true) {
    const header = request.headers[SESSION_HEADER];
    const found = await resolveHousehold(
      deps,
      typeof header === 'string' ? header : undefined,
      reply,
    );
    if (found && gasOnly && !found.capabilities.hasGas) {
      await fail(reply, 404, 'not_found');
      return undefined;
    }
    return found;
  }

  app.get('/gas/analysis', async (request, reply) => {
    const query = GasAnalysisQuerySchema.safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    const found = await household(request, reply);
    if (!found) return reply;
    const result = await upstream(app.log, reply, () =>
      options.gas.analysis(found.signature, query.data),
    );
    return result === undefined ? reply : (result satisfies GasAnalysis);
  });

  app.get('/gas/hourly', async (request, reply) => {
    const query = GasHourlyQuerySchema.safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    const found = await household(request, reply);
    if (!found) return reply;
    const result = await upstream(app.log, reply, () =>
      options.gas.hourly(found.signature, query.data.station),
    );
    return result === undefined ? reply : (result satisfies GasHourly);
  });

  app.get('/gas/comparison', async (request, reply) => {
    const query = GasComparisonQuerySchema.safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    const found = await household(request, reply);
    if (!found) return reply;
    const result = await upstream(app.log, reply, () =>
      options.gas.comparison(found.signature, query.data),
    );
    return result === undefined ? reply : (result satisfies GasComparison);
  });

  // `/profile` serves both analyses; `/gas/profile` stays as an alias for one release so
  // installed clients keep working (docs/design/2026-12-11-electricity-analysis.md §4.4).
  for (const path of ['/profile', '/gas/profile']) {
    app.put(path, async (request, reply) => {
      const body = HouseholdProfileSchema.strict().safeParse(request.body);
      if (!body.success) return fail(reply, 400, 'invalid_format');
      const found = await household(request, reply, false);
      if (!found) return reply;
      options.gas.setSharedProfile(found.signature, body.data);
      return reply.code(204).send();
    });

    app.delete(path, async (request, reply) => {
      const found = await household(request, reply, false);
      if (!found) return reply;
      options.gas.setSharedProfile(found.signature, null);
      return reply.code(204).send();
    });
  }

  /** Settings shared by every device of the household (shared settings design §5). */
  app.get('/gas/settings', async (request, reply) => {
    const found = await household(request, reply, false);
    if (!found) return reply;
    return options.gas.settings(found.signature) satisfies GasSettingsResponse;
  });

  app.put('/gas/settings', async (request, reply) => {
    const body = GasSettingsBodySchema.safeParse(request.body);
    if (!body.success) return fail(reply, 400, 'invalid_format');
    const found = await household(request, reply, false);
    if (!found) return reply;
    const updatedAt = options.gas.saveSettings(found.signature, body.data.settings);
    return { updatedAt } satisfies GasSettingsSaved;
  });

  done();
};
