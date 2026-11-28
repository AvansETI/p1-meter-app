import { presetTable } from '@p1/shared';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../admin/password';
import { AdminSessions, readCookie } from '../admin/sessions';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { migrate } from '../db/database';
import { PresetRepository } from '../db/presets';
import { buildServer } from '../server';
import { LOGIN_ATTEMPTS } from './presets';

const PASSWORD = 'correct horse battery';
const HASH = hashPassword(PASSWORD);

const apps: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function setup(hash: string | null = HASH) {
  const app = await buildServer(
    loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      ...(hash && { ADMIN_PASSWORD_HASH: hash }),
    }),
    { source: new FakeDataSource({}) },
  );
  apps.push(app);
  const call = (
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    url: string,
    payload?: unknown,
    cookie?: string,
  ) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      payload: payload as object | undefined,
      headers: cookie ? { cookie } : {},
    });
  const login = async () => {
    const res = await call('POST', '/admin/login', { password: PASSWORD });
    return `p1_admin=${readCookie(res.headers['set-cookie'] as string, 'p1_admin')}`;
  };
  return { app, call, login };
}

describe('password hashing', () => {
  it('verifies the right password only', () => {
    expect(HASH).toMatch(/^scrypt\$\d+\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(verifyPassword(PASSWORD, HASH)).toBe(true);
    expect(verifyPassword('wrong', HASH)).toBe(false);
  });
  it('rejects missing or malformed hashes', () => {
    for (const stored of [undefined, '', 'plain', 'scrypt$1$a$b', 'scrypt$16384$$']) {
      expect(verifyPassword(PASSWORD, stored)).toBe(false);
    }
  });
});

describe('AdminSessions', () => {
  it('expires tokens', () => {
    let now = 0;
    const sessions = new AdminSessions(1000, () => now);
    const token = sessions.create();
    expect(sessions.isValid(token)).toBe(true);
    now = 1000;
    expect(sessions.isValid(token)).toBe(false);
    expect(sessions.isValid(undefined)).toBe(false);
  });
});

describe('admin login', () => {
  it('sets a hardened cookie on success and works for the session check', async () => {
    const { call } = await setup();
    const res = await call('POST', '/admin/login', { password: PASSWORD });
    expect(res.statusCode).toBe(204);
    const cookie = res.headers['set-cookie'] as string;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/api/v1/admin');
    const token = readCookie(cookie, 'p1_admin');
    expect((await call('GET', '/admin/session', undefined, `p1_admin=${token}`)).statusCode).toBe(
      204,
    );
  });

  it('answers a wrong password and a switched-off admin identically', async () => {
    const wrong = await (await setup()).call('POST', '/admin/login', { password: 'nope' });
    const off = await (await setup(null)).call('POST', '/admin/login', { password: PASSWORD });
    const malformed = await (await setup()).call('POST', '/admin/login', { x: 1 });
    for (const res of [wrong, off, malformed]) {
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('rate limits login attempts', async () => {
    const { call } = await setup();
    for (let i = 0; i < LOGIN_ATTEMPTS; i++) {
      expect((await call('POST', '/admin/login', { password: 'nope' })).statusCode).toBe(401);
    }
    const blocked = await call('POST', '/admin/login', { password: PASSWORD });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('logs out', async () => {
    const { call, login } = await setup();
    const cookie = await login();
    expect((await call('POST', '/admin/logout', {}, cookie)).statusCode).toBe(204);
    expect((await call('GET', '/admin/session', undefined, cookie)).statusCode).toBe(401);
  });

  it('only accepts JSON bodies', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/login',
      payload: `password=${PASSWORD}`,
      headers: { 'content-type': 'text/plain' },
    });
    expect(res.statusCode).toBe(415);
  });
});

describe('guard', () => {
  it('returns 401 on every admin route without a session', async () => {
    const { call } = await setup();
    const national = presetTable.national[0]!;
    const requests: Array<['GET' | 'PUT' | 'POST' | 'DELETE', string, unknown?]> = [
      ['GET', '/admin/session'],
      ['POST', '/admin/logout', {}],
      ['PUT', `/admin/presets/national/${national.year}`, national],
      ['DELETE', `/admin/presets/national/${national.year}`],
      ['DELETE', '/admin/presets/grids/x'],
    ];
    for (const [method, url, body] of requests) {
      expect((await call(method, url, body)).statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('presets', () => {
  it('serves the seeded table publicly', async () => {
    const { call } = await setup();
    const res = await call('GET', '/presets');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.json()).toEqual(JSON.parse(JSON.stringify(presetTable)) as object);
  });

  it('creates, replaces and deletes a grid preset', async () => {
    const { call, login } = await setup();
    const cookie = await login();
    const grid = { ...presetTable.grids[0]!, id: 'test-2026', operator: 'Test' };
    expect((await call('PUT', '/admin/presets/grids/test-2026', grid, cookie)).statusCode).toBe(
      204,
    );
    let table = (await call('GET', '/presets')).json<typeof presetTable>();
    expect(table.grids.find((g) => g.id === 'test-2026')?.operator).toBe('Test');

    await call('PUT', '/admin/presets/grids/test-2026', { ...grid, operator: 'Other' }, cookie);
    table = (await call('GET', '/presets')).json<typeof presetTable>();
    expect(table.grids.find((g) => g.id === 'test-2026')?.operator).toBe('Other');

    expect(
      (await call('DELETE', '/admin/presets/grids/test-2026', undefined, cookie)).statusCode,
    ).toBe(204);
    expect(
      (await call('DELETE', '/admin/presets/grids/test-2026', undefined, cookie)).statusCode,
    ).toBe(404);
  });

  it('reports field errors and id mismatches', async () => {
    const { call, login } = await setup();
    const cookie = await login();
    const bad = { ...presetTable.suppliers[0]!, markupPerKwh: -1 };
    const res = await call('PUT', `/admin/presets/suppliers/${bad.id}`, bad, cookie);
    expect(res.statusCode).toBe(400);
    expect(res.json<{ fields: Array<{ path: string }> }>().fields.map((f) => f.path)).toContain(
      'markupPerKwh',
    );

    const mismatch = await call(
      'PUT',
      '/admin/presets/suppliers/other-id',
      presetTable.suppliers[0],
      cookie,
    );
    expect(mismatch.statusCode).toBe(400);
    expect((await call('PUT', '/admin/presets/bogus/x', {}, cookie)).statusCode).toBe(404);
  });

  it('requires national values for a supplier preset year', async () => {
    const { call, login } = await setup();
    const cookie = await login();
    const supplier = { ...presetTable.suppliers[0]!, id: 'far-future', year: 2099 };
    const res = await call('PUT', '/admin/presets/suppliers/far-future', supplier, cookie);
    expect(res.statusCode).toBe(400);
  });

  it('refuses deleting national values that suppliers still use', async () => {
    const { call, login } = await setup();
    const cookie = await login();
    const year = presetTable.suppliers[0]!.year;
    const res = await call('DELETE', `/admin/presets/national/${year}`, undefined, cookie);
    expect(res.statusCode).toBe(409);
    expect(res.json<{ usedBy: string[] }>().usedBy.length).toBeGreaterThan(0);
  });
});

describe('PresetRepository seeding', () => {
  it('seeds once and keeps a table the admin emptied empty', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db);
    const repo = new PresetRepository(db);
    expect(repo.all().grids).toHaveLength(presetTable.grids.length);
    for (const g of repo.all().grids) repo.delete('grids', g.id);
    expect(new PresetRepository(db).all().grids).toEqual([]);
  });
});
