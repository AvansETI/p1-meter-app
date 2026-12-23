import type { Capabilities } from '@p1/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { buildServer } from '../server';
import { BATTERY_RUNS_PER_HOUR, BATTERY_WRITES_PER_HOUR } from './battery';

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS: Capabilities = {
  hasGas: true,
  hasExport: true,
  hasLogs: false,
  lastSeen: '2026-12-23T10:00:00Z',
};
const settings = { capacityKwh: 5, purchaseEur: 3000 };

const apps: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function setup() {
  const app = await buildServer(loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }), {
    source: new FakeDataSource({ [SIG]: CAPS }),
  });
  apps.push(app);
  const { sessionId } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/session',
      payload: { emonId: 'A1B2C3-000000' },
    })
  ).json<{ sessionId: string }>();
  const call = (method: 'GET' | 'PUT', payload?: unknown, version?: number, session = sessionId) =>
    app.inject({
      method,
      url: '/api/v1/battery/settings',
      payload: payload as object | undefined,
      headers: {
        'x-session': session,
        ...(version !== undefined && { 'if-match': String(version) }),
      },
    });
  const get = (url: string, session = sessionId) =>
    app.inject({ method: 'GET', url: `/api/v1${url}`, headers: { 'x-session': session } });
  return { call, get };
}

describe('battery settings routes', () => {
  it('start empty, save with defaults and reject stale saves', async () => {
    const { call } = await setup();
    expect((await call('GET')).json()).toEqual({ settings: null, version: 0, updatedAt: null });

    const saved = await call('PUT', settings, 0);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      version: 1,
      settings: { ...settings, depthOfDischargePercent: 90, maxDischargeW: 800 },
    });
    expect((await call('GET')).json()).toMatchObject({ version: 1 });

    const stale = await call('PUT', { ...settings, capacityKwh: 10 }, 0);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({ error: 'conflict' });
    expect((await call('PUT', { ...settings, capacityKwh: 10 }, 1)).json()).toMatchObject({
      version: 2,
    });
  });

  it('rejects invalid input, unknown keys and a missing If-Match', async () => {
    const { call } = await setup();
    for (const [body, version] of [
      [{ ...settings, capacityKwh: 0 }, 0],
      [{ ...settings, extra: true }, 0],
      [settings, undefined],
    ] as const) {
      const response = await call('PUT', body, version);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'invalid_format' });
    }
    expect((await call('GET')).json()).toMatchObject({ version: 0 });
  });

  it('needs a valid session', async () => {
    const { call } = await setup();
    expect((await call('GET', undefined, undefined, 'nope')).statusCode).toBe(401);
  });

  it('rate-limits saves per household', async () => {
    const { call } = await setup();
    for (let i = 0; i < BATTERY_WRITES_PER_HOUR; i++) {
      expect((await call('PUT', settings, i)).statusCode).toBe(200);
    }
    const limited = await call('PUT', settings, BATTERY_WRITES_PER_HOUR);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});

describe('GET /battery/simulation', () => {
  it('needs saved settings', async () => {
    const { get } = await setup();
    const res = await get('/battery/simulation');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'no_settings' });
  });

  it('returns an empty result for a household without data', async () => {
    const { call, get } = await setup();
    await call('PUT', settings, 0);
    const res = await get('/battery/simulation');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      basis: { settingsVersion: 1, skippedDays: [] },
      profiles: [{ profile: 'own', unknown: 'no-tariff', scenarios: [] }],
    });
  });

  it('validates the query', async () => {
    const { call, get } = await setup();
    await call('PUT', settings, 0);
    for (const query of ['?from=2026-02-30', '?to=nope', '?extra=1', '?to=2999-01-01']) {
      expect((await get(`/battery/simulation${query}`)).statusCode, query).toBe(400);
    }
  });

  it('needs a valid session and is rate-limited per household', async () => {
    const { call, get } = await setup();
    expect((await get('/battery/simulation', 'nope')).statusCode).toBe(401);
    await call('PUT', settings, 0);
    for (let i = 0; i < BATTERY_RUNS_PER_HOUR; i++) {
      expect((await get('/battery/simulation')).statusCode).toBe(200);
    }
    const limited = await get('/battery/simulation');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});

describe('GET /battery/sensitivity', () => {
  const base = '/battery/sensitivity?strategy=self&scenario=no-net-metering&profile=own';

  it('validates the query', async () => {
    const { call, get } = await setup();
    await call('PUT', settings, 0);
    for (const query of [
      '',
      '?strategy=self&scenario=no-net-metering',
      '?strategy=nope&scenario=no-net-metering&profile=own',
      '?strategy=self&scenario=maybe&profile=own',
      `${base.slice(base.indexOf('?'))}&extra=1`,
    ]) {
      expect((await get(`/battery/sensitivity${query}`)).statusCode, query).toBe(400);
    }
  });

  it('needs saved settings and an existing comparison profile', async () => {
    const { call, get } = await setup();
    expect((await get(base)).json()).toEqual({ error: 'no_settings' });
    await call('PUT', settings, 0);
    const res = await get(base.replace('profile=own', 'profile=compare'));
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not_found' });
  });

  it('returns the grid, empty without data', async () => {
    const { call, get } = await setup();
    await call('PUT', settings, 0);
    const res = await get(base);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      strategy: 'self',
      own: { capacityKwh: 5, efficiencyPercent: 85 },
      capacities: [2, 5, 10, 15],
    });
    expect(res.json<{ cells: unknown[] }>().cells).toHaveLength(16);
  });

  it('needs a session and is rate-limited separately from the simulation', async () => {
    const { call, get } = await setup();
    expect((await get(base, 'nope')).statusCode).toBe(401);
    await call('PUT', settings, 0);
    for (let i = 0; i < BATTERY_RUNS_PER_HOUR; i++) {
      expect((await get(base)).statusCode).toBe(200);
    }
    const limited = await get(base);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect((await get('/battery/simulation')).statusCode).toBe(200);
  });
});
