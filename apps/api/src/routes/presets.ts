import { AdminHouseholdsQuerySchema, type AdminHousehold, type ErrorResponse } from '@p1/shared';
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ADMIN_COOKIE, ADMIN_SESSION_MS, readCookie, sessionCookie } from '../admin/sessions';
import type { AdminSessions } from '../admin/sessions';
import { verifyPassword } from '../admin/password';
import {
  PRESET_KINDS,
  PresetInUseError,
  presetSchema,
  type PresetKind,
  type PresetRepository,
} from '../db/presets';
import type { HouseholdStore } from '../db/household';
import type { AttemptCounter } from '../sessions';
import { fail } from './household';

export const LOGIN_ATTEMPTS = 5;
export const ADMIN_WRITES_PER_HOUR = 60;

/** Public read endpoint (design §4). */
export const presetRoutes: FastifyPluginCallback<{ presets: PresetRepository }> = (
  app,
  { presets },
  done,
) => {
  app.get('/presets', async (_request, reply) => {
    reply.header('cache-control', 'no-cache');
    return presets.all();
  });
  done();
};

export interface AdminRouteOptions {
  presets: PresetRepository;
  /** Households selected by profile (docs/design/2026-12-29-server-side-settings.md §4). */
  households: HouseholdStore;
  sessions: AdminSessions;
  /** Stored hash; admin is off (every login fails) without one. */
  passwordHash: string | undefined;
  loginAttempts: AttemptCounter;
  writes: AttemptCounter;
  writesPerHour?: number;
}

const LoginSchema = z.object({ password: z.string().min(1).max(256) });
const deny = (reply: FastifyReply) => fail(reply, 401, 'unauthorized');
const tokenOf = (request: FastifyRequest) => readCookie(request.headers.cookie, ADMIN_COOKIE);

export const adminRoutes: FastifyPluginCallback<AdminRouteOptions> = (app, options, done) => {
  const { presets, households, sessions, passwordHash, loginAttempts, writes } = options;
  const writeLimit = options.writesPerHour ?? ADMIN_WRITES_PER_HOUR;

  // Only JSON bodies: together with SameSite=Strict this covers CSRF.
  app.addHook('preHandler', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'DELETE') return;
    if (!request.headers['content-type']?.startsWith('application/json')) {
      return reply.code(415).send({ error: 'invalid_format' } satisfies ErrorResponse);
    }
  });

  app.post('/login', async (request, reply) => {
    const ip = request.ip;
    if (loginAttempts.add(ip) > LOGIN_ATTEMPTS) {
      reply.header('retry-after', loginAttempts.retryAfterSec(ip));
      return fail(reply, 429, 'rate_limited');
    }
    const body = LoginSchema.safeParse(request.body);
    // Wrong password, malformed body and admin off all give the same answer.
    if (!body.success || !verifyPassword(body.data.password, passwordHash)) return deny(reply);
    const token = sessions.create();
    reply.header(
      'set-cookie',
      sessionCookie(token, request.protocol === 'https', ADMIN_SESSION_MS / 1000),
    );
    return reply.code(204).send();
  });

  // Everything below needs an admin session.
  app.register((guarded, _opts, guardedDone) => {
    guarded.addHook('preHandler', async (request, reply) => {
      if (!sessions.isValid(tokenOf(request))) return deny(reply);
    });

    guarded.get('/session', async (_request, reply) => reply.code(204).send());

    guarded.get('/households', async (request, reply) => {
      const query = AdminHouseholdsQuerySchema.safeParse(request.query);
      if (!query.success) return fail(reply, 400, 'invalid_format');
      return households.list(query.data) satisfies AdminHousehold[];
    });

    guarded.post('/logout', async (request, reply) => {
      sessions.delete(tokenOf(request));
      reply.header('set-cookie', sessionCookie('', request.protocol === 'https', 0));
      return reply.code(204).send();
    });

    const params = z.object({ kind: z.enum(PRESET_KINDS as [PresetKind, ...PresetKind[]]) });

    guarded.put('/presets/:kind/:id', async (request, reply) => {
      const route = params.safeParse(request.params);
      if (!route.success) return fail(reply, 404, 'not_found');
      const { kind } = route.data;
      const id = (request.params as { id: string }).id;
      if (writes.add(tokenOf(request)!) > writeLimit) {
        reply.header('retry-after', writes.retryAfterSec(tokenOf(request)!));
        return fail(reply, 429, 'rate_limited');
      }
      const parsed = presetSchema(kind).safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      const item = parsed.data as Record<string, string | number>;
      if (String(item[kind === 'national' ? 'year' : 'id']) !== id) {
        return invalid(reply, [
          { path: [kind === 'national' ? 'year' : 'id'], message: 'must match the URL' },
        ]);
      }
      if (kind === 'suppliers' && !presets.all().national.some((n) => n.year === item.year)) {
        return invalid(reply, [{ path: ['year'], message: 'no national values for this year' }]);
      }
      presets.put(kind, item);
      app.log.info({ kind, id }, 'preset saved');
      return reply.code(204).send();
    });

    guarded.delete('/presets/:kind/:id', async (request, reply) => {
      const route = params.safeParse(request.params);
      if (!route.success) return fail(reply, 404, 'not_found');
      if (writes.add(tokenOf(request)!) > writeLimit) {
        reply.header('retry-after', writes.retryAfterSec(tokenOf(request)!));
        return fail(reply, 429, 'rate_limited');
      }
      try {
        const existed = presets.delete(route.data.kind, (request.params as { id: string }).id);
        if (!existed) return fail(reply, 404, 'not_found');
      } catch (error) {
        if (error instanceof PresetInUseError) {
          return reply.code(409).send({ error: 'conflict', usedBy: error.ids });
        }
        throw error;
      }
      app.log.info(
        { kind: route.data.kind, id: (request.params as { id: string }).id },
        'preset deleted',
      );
      return reply.code(204).send();
    });

    guardedDone();
  });

  done();
};

function invalid(
  reply: FastifyReply,
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
) {
  return reply.code(400).send({
    error: 'invalid_format',
    fields: issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
}
