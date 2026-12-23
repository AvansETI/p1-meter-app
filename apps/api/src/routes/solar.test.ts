import type { Capabilities } from '@p1/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { buildServer } from '../server';
import { SOLAR_RUNS_PER_HOUR, SOLAR_WRITES_PER_HOUR } from './solar';

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS: Capabilities = {
  hasGas: true,
  hasExport: true,
  hasLogs: false,
  lastSeen: '2026-12-23T10:00:00Z',
};
const settings = { panels: 10, priceEur: 6000 };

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
  const call = (
    method: 'GET' | 'PUT',
    payload?: unknown,
    version?: number,
    session = sessionId,
    path = 'settings',
  ) =>
    app.inject({
      method,
      url: `/api/v1/solar/${path}`,
      payload: payload as object | undefined,
      headers: {
        'x-session': session,
        ...(version !== undefined && { 'if-match': String(version) }),
      },
    });
  return Object.assign(call, {
    simulation: (query = '', session = sessionId) =>
      call('GET', undefined, undefined, session, `simulation${query}`),
  });
}

describe('solar settings routes', () => {
  it('start empty, save with defaults and reject stale saves', async () => {
    const call = await setup();
    expect((await call('GET')).json()).toEqual({ settings: null, version: 0, updatedAt: null });

    const saved = await call('PUT', settings, 0);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      version: 1,
      settings: {
        ...settings,
        wattPeakPerPanel: 400,
        azimuthDegrees: 180,
        tiltDegrees: 35,
        shadingPercent: 0,
        yieldSource: 'station',
      },
    });
    expect((await call('GET')).json()).toMatchObject({ version: 1 });

    const stale = await call('PUT', { ...settings, panels: 12 }, 0);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({ error: 'conflict' });
    expect((await call('PUT', { ...settings, panels: 12 }, 1)).json()).toMatchObject({
      version: 2,
    });
  });

  it('saves an optional battery with the same defaults as the battery analysis', async () => {
    const call = await setup();
    const saved = await call(
      'PUT',
      { ...settings, battery: { capacityKwh: 5, purchaseEur: 3000 } },
      0,
    );
    expect(saved.json()).toMatchObject({
      settings: {
        battery: {
          capacityKwh: 5,
          depthOfDischargePercent: 90,
          roundTripEfficiencyPercent: 85,
          maxChargeW: 2000,
          maxDischargeW: 800,
        },
      },
    });
  });

  it('rejects invalid input, unknown keys and a missing If-Match', async () => {
    const call = await setup();
    for (const [body, version] of [
      [{ ...settings, panels: 0 }, 0],
      [{ ...settings, panels: 1.5 }, 0],
      [{ ...settings, panels: 201 }, 0],
      [{ ...settings, wattPeakPerPanel: 10 }, 0],
      [{ ...settings, azimuthDegrees: 360 }, 0],
      [{ ...settings, tiltDegrees: 91 }, 0],
      [{ ...settings, shadingPercent: 101 }, 0],
      [{ ...settings, yieldSource: 'guess' }, 0],
      [{ ...settings, priceEur: -1 }, 0],
      [{ ...settings, battery: { capacityKwh: 0, purchaseEur: 1 } }, 0],
      [{ ...settings, extra: true }, 0],
      [settings, undefined],
    ] as const) {
      const response = await call('PUT', body, version);
      expect(response.statusCode, JSON.stringify(body)).toBe(400);
      expect(response.json()).toEqual({ error: 'invalid_format' });
    }
    expect((await call('GET')).json()).toMatchObject({ version: 0 });
  });

  it('needs a valid session', async () => {
    const call = await setup();
    expect((await call('GET', undefined, undefined, 'nope')).statusCode).toBe(401);
  });

  it('rate-limits saves per household', async () => {
    const call = await setup();
    for (let i = 0; i < SOLAR_WRITES_PER_HOUR; i++) {
      expect((await call('PUT', settings, i)).statusCode).toBe(200);
    }
    const limited = await call('PUT', settings, SOLAR_WRITES_PER_HOUR);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});

describe('GET /solar/simulation', () => {
  it('needs saved settings', async () => {
    const call = await setup();
    const res = await call.simulation();
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'no_settings' });
  });

  it('returns an empty result for a household without data or tariffs', async () => {
    const call = await setup();
    await call('PUT', settings, 0);
    const res = await call.simulation();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      basis: { settingsVersion: 1, skippedDays: [], yield: { kind: 'standard' } },
      profiles: [{ profile: 'own', unknown: 'no-tariff', scenarios: [] }],
    });
  });

  it('validates the query', async () => {
    const call = await setup();
    await call('PUT', settings, 0);
    for (const query of [
      '?from=2026-02-30',
      '?to=nope',
      '?extra=1',
      '?to=2999-01-01',
      '?station=1',
    ]) {
      expect((await call.simulation(query)).statusCode, query).toBe(400);
    }
  });

  it('needs a valid session and is rate-limited per household', async () => {
    const call = await setup();
    expect((await call.simulation('', 'nope')).statusCode).toBe(401);
    await call('PUT', settings, 0);
    for (let i = 0; i < SOLAR_RUNS_PER_HOUR; i++) {
      expect((await call.simulation()).statusCode).toBe(200);
    }
    const limited = await call.simulation();
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});
