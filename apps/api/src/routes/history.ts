import {
  formatPlainDate,
  parsePlainDate,
  PeriodSchema,
  SESSION_HEADER,
  type History,
  type HistoryPrices,
} from '@p1/shared';
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { CapabilityService } from '../data/capabilities';
import { priceBuckets } from '../costs/prices';
import type { CostService } from '../costs/service';
import type { CostViews } from '../costs/views';
import type { TariffRepository } from '../db/tariffs';
import { periodBounds } from '../history/buckets';
import type { HistoryService } from '../history/service';
import type { PriceReader } from '../prices/store';
import type { SessionStore } from '../sessions';
import { zonedDate } from '../time';
import { fail, resolveHousehold, upstream } from './household';

const QuerySchema = z.object({ period: PeriodSchema, date: z.string() });

export interface HistoryRouteOptions {
  sessions: SessionStore;
  capabilities: CapabilityService;
  history: HistoryService;
  /** Adds costs when the household has tariffs (costs phase 4, #49). */
  costs?: CostViews;
  /** Quarter-hour usage, to weigh the prices with. */
  usage: Pick<CostService, 'usage'>;
  tariffs: TariffRepository;
  prices: PriceReader | undefined;
}

export const historyRoutes: FastifyPluginCallback<HistoryRouteOptions> = (app, options, done) => {
  const deps = { sessions: options.sessions, capabilities: options.capabilities, log: app.log };

  /** The requested period and the household, or undefined when the reply has been sent. */
  const parse = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = QuerySchema.safeParse(request.query);
    const date = query.success ? parsePlainDate(query.data.date) : null;
    // Plain dates compare correctly as strings; the future has no data.
    const today = formatPlainDate(zonedDate(new Date()));
    if (!query.success || !date || formatPlainDate(date) > today) {
      void fail(reply, 400, 'invalid_format');
      return undefined;
    }

    const header = request.headers[SESSION_HEADER];
    const household = await resolveHousehold(
      deps,
      typeof header === 'string' ? header : undefined,
      reply,
    );
    return household ? { household, period: query.data.period, date } : undefined;
  };

  app.get('/history', async (request, reply) => {
    const parsed = await parse(request, reply);
    if (!parsed) return reply;
    const { household, period, date } = parsed;

    const result = await upstream(app.log, reply, async () => {
      const { signature, capabilities } = household;
      const [history, costs] = await Promise.all([
        options.history.history(signature, capabilities, period, date),
        options.costs?.history(signature, capabilities, period, date),
      ]);
      return costs ? { ...history, costs } : history;
    });
    return result === undefined ? reply : (result satisfies History);
  });

  // Own contract's realised price per bucket, next to the energy (#161).
  app.get('/history/prices', async (request, reply) => {
    const parsed = await parse(request, reply);
    if (!parsed) return reply;
    const { household, period, date } = parsed;
    const { bucketStarts, end } = periodBounds(date, period);
    const result = await upstream(app.log, reply, () =>
      priceBuckets(
        options.prices,
        options.tariffs.get(household.signature).profiles.own.periods,
        household.capabilities,
        bucketStarts,
        end,
        (days) =>
          options.usage.usage(household.signature, household.capabilities, days, Date.now()),
      ),
    );
    return result === undefined ? reply : (result satisfies HistoryPrices);
  });

  done();
};
