import type { Capabilities, ElectricityAnalysis } from '@p1/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { buildServer } from '../server';

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS: Capabilities = {
  hasGas: false,
  hasExport: false,
  hasLogs: false,
  lastSeen: '2026-11-09T10:00:00Z',
};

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
  const get = (url: string, headers: Record<string, string> = { 'x-session': sessionId }) =>
    app.inject({ method: 'GET', url: `/api/v1${url}`, headers });
  return { app, get };
}

describe('GET /electricity/analysis', () => {
  it('requires a session', async () => {
    const { get } = await setup();
    expect((await get('/electricity/analysis', {})).statusCode).toBe(401);
  });

  it('validates the query', async () => {
    const { get } = await setup();
    for (const query of [
      '?from=2026-02-30',
      '?to=2999-01-01',
      '?from=2020-01-01&to=2026-01-01',
      '?threshold=0',
      '?threshold=abc',
      '?unknown=1',
    ]) {
      expect((await get(`/electricity/analysis${query}`)).statusCode, query).toBe(400);
    }
  });

  it('answers without data with empty results', async () => {
    const { get } = await setup();
    const res = await get('/electricity/analysis');
    expect(res.statusCode).toBe(200);
    const body = res.json<ElectricityAnalysis>();
    expect(body).toMatchObject({
      baseLoad: null,
      forecast: null,
      months: [],
      hasExport: false,
      costs: { configured: false },
    });
    expect(body.peaks.top).toEqual([]);
    expect(body).not.toHaveProperty('solar');
  });
});

describe('GET /electricity/comparison', () => {
  it('requires a session', async () => {
    const { get } = await setup();
    expect((await get('/electricity/comparison', {})).statusCode).toBe(401);
  });

  it('validates the profile', async () => {
    const { get } = await setup();
    for (const query of ['?type=castle', '?solar=maybe', '?ev=1', '?unknown=1']) {
      expect((await get(`/electricity/comparison${query}`)).statusCode, query).toBe(400);
    }
  });

  it('answers without data or CBS rows with empty parts', async () => {
    const { get } = await setup();
    const res = await get('/electricity/comparison?solar=true&ev=true');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ own: null, shared: false, all: null, group: null, cbs: null });
  });
});
