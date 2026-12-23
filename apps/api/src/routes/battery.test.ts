import type { Capabilities } from '@p1/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { buildServer } from '../server';
import { BATTERY_WRITES_PER_HOUR } from './battery';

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
  return { call };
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
