import type { AdminHousehold, ElectricitySettingsResponse, ProfileResponse } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { openDatabase } from '../db/database';
import { GasSettingsStore } from '../db/gas-settings';
import { HouseholdStore } from '../db/household';
import { buildServer } from '../server';

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS = { hasGas: true, hasExport: false, hasLogs: false, lastSeen: '2026-12-29T09:59:00Z' };
const body = (share: boolean) => ({
  profile: { type: 'terraced', ev: true, solar: false },
  details: { evKw: 11, evKm: 12000, evType: 'electric' },
  share,
});

async function setup(extra: Record<string, string> = {}) {
  const app = await buildServer(loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...extra }), {
    source: new FakeDataSource({ [SIG]: { capabilities: CAPS } }),
  });
  const session = (
    await app.inject({ method: 'POST', url: '/api/v1/session', payload: { emonId: SIG } })
  ).json<{ sessionId: string }>().sessionId;
  const call = (method: 'GET' | 'PUT', url: string, payload?: object) =>
    app.inject({ method, url: `/api/v1${url}`, headers: { 'x-session': session }, payload });
  return { app, call };
}

describe('profile routes', () => {
  it('stores the profile with its details per signature, last write wins', async () => {
    const { app, call } = await setup();
    expect((await call('GET', '/profile')).json<ProfileResponse>()).toEqual({
      settings: null,
      updatedAt: null,
    });
    expect((await call('PUT', '/profile', { ...body(false), extra: 1 })).statusCode).toBe(400);
    expect(
      (await call('PUT', '/profile', { ...body(false), details: { evKw: 500 } })).statusCode,
    ).toBe(400);
    expect((await call('PUT', '/profile', body(false))).statusCode).toBe(200);
    const read = (await call('GET', '/profile')).json<ProfileResponse>();
    expect(read.settings).toEqual(body(false));
    await call('PUT', '/profile', { ...body(false), details: {} });
    expect((await call('GET', '/profile')).json<ProfileResponse>().settings?.details).toEqual({});
    await app.close();
  });

  it('stores the electricity threshold', async () => {
    const { app, call } = await setup();
    expect(
      (await call('PUT', '/electricity/settings', { settings: { thresholdKw: 99 } })).statusCode,
    ).toBe(400);
    expect(
      (await call('PUT', '/electricity/settings', { settings: { thresholdKw: 5 } })).statusCode,
    ).toBe(200);
    expect(
      (await call('GET', '/electricity/settings')).json<ElectricitySettingsResponse>().settings,
    ).toEqual({ thresholdKw: 5 });
    await app.close();
  });

  it('needs a session', async () => {
    const { app } = await setup();
    const res = await app.inject({ method: 'GET', url: '/api/v1/profile' });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    await app.close();
  });
});

describe('household store', () => {
  const hash = (s: string) => `h-${s.length}`;
  const NOW = new Date('2026-12-29T10:00:00Z');

  it('publishes without details only while sharing is on', () => {
    const db = openDatabase(':memory:');
    const store = new HouseholdStore(db, hash, () => NOW);
    store.save(SIG, body(true) as never);
    const published = db.prepare('SELECT * FROM profiles').all();
    expect(published).toHaveLength(1);
    expect(JSON.stringify(published)).not.toContain('evKw');
    expect(JSON.stringify(published)).not.toContain(SIG);
    store.save(SIG, body(false) as never);
    expect(db.prepare('SELECT COUNT(*) AS n FROM profiles').get()).toEqual({ n: 0 });
    expect(store.get(SIG).settings?.details).toEqual({ evKw: 11, evKm: 12000, evType: 'electric' });
  });

  it('selects households by profile', () => {
    const db = openDatabase(':memory:');
    const store = new HouseholdStore(db, hash, () => NOW);
    store.save('a', { profile: { ev: true, heating: 'heatpump' }, details: {}, share: false });
    store.save('b', { profile: { ev: false, solar: true }, details: {}, share: true });
    store.save('c', { profile: { ev: true, solar: true }, details: {}, share: false });
    const ids = (q: Parameters<HouseholdStore['list']>[0]) =>
      store
        .list(q)
        .map((h: AdminHousehold) => h.signature)
        .sort();
    expect(ids({ ev: 'true' })).toEqual(['a', 'c']);
    expect(ids({ ev: 'true', solar: 'true' })).toEqual(['c']);
    expect(ids({ heating: 'heatpump' })).toEqual(['a']);
    expect(ids({})).toEqual(['a', 'b', 'c']);
  });

  it('moves the profile and the gas settings from the hash to the signature', () => {
    const db = openDatabase(':memory:');
    const households = new HouseholdStore(db, hash, () => NOW);
    const gas = new GasSettingsStore(db, hash, households, () => NOW);
    const legacy = {
      base: 18,
      method: 'weighted',
      cooking: true,
      years: 'calendar',
      profile: { type: 'terraced' },
      share: true,
    };
    db.prepare("INSERT INTO gas_settings_legacy VALUES (?, ?, '2026-12-01')").run(
      hash(SIG),
      JSON.stringify(legacy),
    );
    // Gas first: the profile must survive the move.
    expect(gas.get(SIG).settings).toEqual({
      base: 18,
      method: 'weighted',
      cooking: true,
      years: 'calendar',
    });
    expect(households.get(SIG).settings).toEqual({
      profile: { type: 'terraced' },
      details: {},
      share: true,
    });
    expect(db.prepare('SELECT COUNT(*) AS n FROM gas_settings_legacy').get()).toEqual({ n: 0 });
  });

  it('adopts a published profile without gas settings', () => {
    const db = openDatabase(':memory:');
    const store = new HouseholdStore(db, hash, () => NOW);
    db.prepare(
      "INSERT INTO profiles (hash, type, solar, updated) VALUES (?, 'detached', 1, '2026-12-02')",
    ).run(hash(SIG));
    expect(store.get(SIG).settings).toEqual({
      profile: { type: 'detached', solar: true },
      details: {},
      share: true,
    });
  });
});

describe('admin households', () => {
  it('is refused without an admin session', async () => {
    const { app } = await setup();
    const res = await app.inject({ method: 'GET', url: '/api/v1/admin/households?ev=true' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });
});
