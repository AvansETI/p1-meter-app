import { EmonNameSchema, type Capabilities } from '@p1/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { openDatabase } from '../db/database';
import { NameStore } from '../db/names';
import { buildServer } from '../server';
import { NAME_WRITES_PER_HOUR } from './name';

const SIG = '2019-ETI-EMON-V01-A1B2C3-000000';
const CAPS: Capabilities = {
  hasGas: false,
  hasExport: false,
  hasLogs: false,
  lastSeen: '2026-12-08T10:00:00Z',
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
  const open = async () =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/session',
        payload: { emonId: 'A1B2C3-000000' },
      })
    ).json<{ sessionId: string; name?: string }>();
  const { sessionId } = await open();
  const call = (method: 'GET' | 'PUT', payload?: unknown, session: string | null = sessionId) =>
    app.inject({
      method,
      url: '/api/v1/name',
      payload: payload as object | undefined,
      headers: session ? { 'x-session': session } : {},
    });
  return { call, open };
}

describe('name schema', () => {
  it('trims and rejects long names and control characters', () => {
    expect(EmonNameSchema.parse('  Huis  ')).toBe('Huis');
    expect(EmonNameSchema.parse('   ')).toBe('');
    expect(EmonNameSchema.safeParse('x'.repeat(30)).success).toBe(true);
    expect(EmonNameSchema.safeParse('x'.repeat(31)).success).toBe(false);
    expect(EmonNameSchema.safeParse('a\u0000b').success).toBe(false);
    expect(EmonNameSchema.safeParse('a\nb').success).toBe(false);
  });
});

describe('name routes', () => {
  it('start empty, store a trimmed name and remove it with an empty string', async () => {
    const { call } = await setup();
    expect((await call('GET')).json()).toEqual({ name: null });
    const saved = await call('PUT', { name: '  Zomerhuis ' });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ name: 'Zomerhuis' });
    expect((await call('GET')).json()).toEqual({ name: 'Zomerhuis' });
    expect((await call('PUT', { name: '' })).json()).toEqual({ name: null });
    expect((await call('GET')).json()).toEqual({ name: null });
  });

  it('rejects invalid bodies', async () => {
    const { call } = await setup();
    for (const payload of [{ name: 'x'.repeat(31) }, { name: 'a\tb' }, { name: 1 }, {}]) {
      expect((await call('PUT', payload)).statusCode).toBe(400);
    }
  });

  it('needs a session', async () => {
    const { call } = await setup();
    expect((await call('GET', undefined, null)).statusCode).toBe(401);
    expect((await call('PUT', { name: 'x' }, null)).statusCode).toBe(401);
    expect((await call('GET', undefined, 'unknown')).statusCode).toBe(401);
  });

  it('rate limits writes', async () => {
    const { call } = await setup();
    for (let i = 0; i < NAME_WRITES_PER_HOUR; i++) {
      expect((await call('PUT', { name: `n${i}` })).statusCode).toBe(200);
    }
    expect((await call('PUT', { name: 'one more' })).statusCode).toBe(429);
  });

  it('is carried by a new session', async () => {
    const { call, open } = await setup();
    expect((await open()).name).toBeUndefined();
    await call('PUT', { name: 'Zomerhuis' });
    expect((await open()).name).toBe('Zomerhuis');
  });
});

describe('name store', () => {
  it('keys the row by the signature and moves a hash-keyed row when asked', () => {
    const db = openDatabase(':memory:');
    const store = new NameStore(db, (sig) => `hash-of-${sig.length}`);
    db.prepare("INSERT INTO emon_names_legacy VALUES (?, 'Oud', '2026-12-01')").run(
      `hash-of-${SIG.length}`,
    );
    expect(store.get(SIG)).toBe('Oud');
    expect(db.prepare('SELECT COUNT(*) AS n FROM emon_names_legacy').get()).toEqual({ n: 0 });
    store.set(SIG, 'Zomerhuis');
    expect(db.prepare('SELECT signature, name FROM emon_names').all()).toEqual([
      { signature: SIG, name: 'Zomerhuis' },
    ]);
    store.set(SIG, '');
    expect(db.prepare('SELECT COUNT(*) AS n FROM emon_names').get()).toEqual({ n: 0 });
    expect(store.get(SIG)).toBeNull();
  });
});
