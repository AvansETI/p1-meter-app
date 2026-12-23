import {
  ElectricityAnalysisQuerySchema,
  ElectricityComparisonQuerySchema,
  SESSION_HEADER,
  type ElectricityAnalysis,
  type ElectricityComparison,
} from '@p1/shared';
import type { FastifyPluginCallback } from 'fastify';
import type { CapabilityService } from '../data/capabilities';
import { InvalidRange, type ElectricityService } from '../electricity/service';
import type { SessionStore } from '../sessions';
import { fail, resolveHousehold, upstream } from './household';

export interface ElectricityRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  electricity: ElectricityService;
}

/** Electricity analysis (docs/design/2026-12-11-electricity-analysis.md §7). */
export const electricityRoutes: FastifyPluginCallback<ElectricityRouteOptions> = (
  app,
  options,
  done,
) => {
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };

  app.get('/electricity/analysis', async (request, reply) => {
    const query = ElectricityAnalysisQuerySchema.strict().safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    try {
      options.electricity.range(query.data, Date.now());
    } catch (error) {
      if (error instanceof InvalidRange) return fail(reply, 400, 'invalid_format');
      throw error;
    }
    const header = request.headers[SESSION_HEADER];
    const found = await resolveHousehold(
      deps,
      typeof header === 'string' ? header : undefined,
      reply,
    );
    if (!found) return reply;
    const result = await upstream(app.log, reply, () =>
      options.electricity.analysis(found.signature, found.capabilities, query.data),
    );
    return result === undefined ? reply : (result satisfies ElectricityAnalysis);
  });

  app.get('/electricity/comparison', async (request, reply) => {
    const query = ElectricityComparisonQuerySchema.strict().safeParse(request.query);
    if (!query.success) return fail(reply, 400, 'invalid_format');
    const header = request.headers[SESSION_HEADER];
    const found = await resolveHousehold(
      deps,
      typeof header === 'string' ? header : undefined,
      reply,
    );
    if (!found) return reply;
    const { homeChargingKwh, ...profile } = query.data;
    const result = await upstream(app.log, reply, () =>
      options.electricity.comparison(
        found.signature,
        found.capabilities,
        profile,
        Date.now(),
        homeChargingKwh,
      ),
    );
    return result === undefined ? reply : (result satisfies ElectricityComparison);
  });

  done();
};
