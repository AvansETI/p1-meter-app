import type { Capabilities, LogEntry, LogLevel, LogsResponse } from '@p1/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FakeDataSource } from '../data/fake';
import { buildServer } from '../server';

const V02 = '2026-MNEXT-EMON-V02-A1B2C3-000000';
const V02_EMPTY = '2026-MNEXT-EMON-V02-A1B2C3-000001';
const V01 = '2019-ETI-EMON-V01-A1B2C3-000000';
const caps = (hasLogs: boolean): Capabilities => ({
  hasGas: false,
  hasExport: false,
  hasLogs,
  importCounter: 'energy_consumed',
  counterOrientation: 'as-named',
  lastSeen: '2026-11-09T10:00:00Z',
});

const MINUTE = 60_000;
const entry = (minutesAgo: number, level: LogLevel, message = `m${minutesAgo}`): LogEntry => ({
  time: new Date(Date.now() - minutesAgo * MINUTE).toISOString(),
  level,
  message,
  fw: '1.0.0',
  uptimeMs: 1000,
});
const LOGS = [entry(1, 'error'), entry(2, 'warning'), entry(3, 'info'), entry(4, 'debug')];

const apps: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function setup(env: Record<string, string> = {}) {
  const source = new FakeDataSource({
    [V02]: { capabilities: caps(true), logs: LOGS },
    [V02_EMPTY]: caps(true),
    // Even a (hypothetical) log under a 2019 signature must not be served.
    [V01]: { capabilities: caps(false), logs: LOGS },
  });
  const app = await buildServer(loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...env }), {
    source,
    heartbeatMs: 50,
    pollIntervalMs: 50,
  });
  apps.push(app);
  const session = async (emonId: string) => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/session', payload: { emonId } });
    return res.json<{ sessionId: string }>().sessionId;
  };
  const get = async (sessionId: string, query = '') =>
    app.inject({ method: 'GET', url: `/api/v1/logs${query}`, headers: { 'x-session': sessionId } });
  return { app, source, session, get };
}

describe('GET /api/v1/logs', () => {
  it('requires a session', async () => {
    const { app } = await setup();
    const res = await app.inject({ method: 'GET', url: '/api/v1/logs' });
    expect(res.statusCode).toBe(401);
  });

  it('returns all levels newest first by default', async () => {
    const { session, get } = await setup();
    const res = await get(await session(V02));
    expect(res.statusCode).toBe(200);
    const body = res.json<LogsResponse>();
    expect(body.entries.map((e) => e.level)).toEqual(['error', 'warning', 'info', 'debug']);
    expect(body.nextBefore).toBeNull();
  });

  it('filters on the minimum level', async () => {
    const { session, get } = await setup();
    const res = await get(await session(V02), '?minLevel=warning');
    expect(res.json<LogsResponse>().entries.map((e) => e.level)).toEqual(['error', 'warning']);
  });

  it.each([
    ['unknown level', '?minLevel=fatal'],
    ['invalid from', '?from=yesterday'],
    ['invalid before', '?before=x'],
    ['window over 30 days', '?from=2026-01-01T00:00:00Z&to=2026-03-01T00:00:00Z'],
    ['empty window', '?from=2026-03-01T00:00:00Z&to=2026-01-01T00:00:00Z'],
    ['zero limit', '?limit=0'],
    ['non-numeric limit', '?limit=abc'],
  ])('rejects %s with 400', async (_name, query) => {
    const { session, get } = await setup();
    const res = await get(await session(V02), query);
    expect(res.statusCode).toBe(400);
  });

  it('applies from and to', async () => {
    const { session, get } = await setup();
    const from = new Date(Date.now() - 3.5 * MINUTE).toISOString();
    const to = new Date(Date.now() - 1.5 * MINUTE).toISOString();
    const res = await get(await session(V02), `?from=${from}&to=${to}`);
    expect(res.json<LogsResponse>().entries.map((e) => e.level)).toEqual(['warning', 'info']);
  });

  it('defaults to the last 24 hours', async () => {
    const { session, get, source } = await setup();
    source.households[V02]!.logs = [entry(60 * 25, 'error', 'old'), entry(60, 'error', 'recent')];
    const res = await get(await session(V02));
    expect(res.json<LogsResponse>().entries.map((e) => e.message)).toEqual(['recent']);
  });

  it('pages with before and nextBefore, null on the last page', async () => {
    const { session, get } = await setup();
    const id = await session(V02);
    const first = (await get(id, '?limit=3')).json<LogsResponse>();
    expect(first.entries).toHaveLength(3);
    expect(first.nextBefore).toBe(first.entries[2]!.time);

    const second = (
      await get(id, `?limit=3&before=${encodeURIComponent(first.nextBefore!)}`)
    ).json<LogsResponse>();
    expect(second.entries.map((e) => e.level)).toEqual(['debug']);
    expect(second.nextBefore).toBeNull();
  });

  it('caps the limit at 500', async () => {
    const { session, get, source } = await setup();
    const id = await session(V02);
    await get(id, '?limit=100000');
    expect(source.logCalls.at(-1)?.limit).toBe(501);
  });

  it('gives the same neutral answer for a 2019 kit and a kit without logs', async () => {
    const { session, get, source } = await setup();
    const empty = await get(await session(V02_EMPTY));
    const old = await get(await session(V01));
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ entries: [], nextBefore: null });
    expect(old.statusCode).toBe(200);
    expect(old.body).toBe(empty.body);
    // A 2019 kit never reaches the data source.
    expect(source.logCalls).toHaveLength(1);
  });

  it('answers 503 when the data source is down', async () => {
    const { session, get, source } = await setup();
    const id = await session(V02);
    source.available = false;
    expect((await get(id)).statusCode).toBe(503);
  });

  it('is rate limited', async () => {
    const { session, get } = await setup({ RATE_LIMIT_PER_MINUTE: '5' });
    const id = await session(V02);
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await get(id)).statusCode);
    expect(codes[0]).toBe(200);
    expect(codes).toContain(429);
  });
});

describe('GET /api/v1/logs/stream', () => {
  async function open(app: Awaited<ReturnType<typeof setup>>['app'], query: string) {
    const base = await app.listen({ port: 0, host: '127.0.0.1' });
    const controller = new AbortController();
    const res = await fetch(`${base}/api/v1/logs/stream?${query}`, { signal: controller.signal });
    return { res, controller };
  }

  async function readUntil(res: Response, text: string): Promise<string> {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let received = '';
    while (!received.includes(text)) {
      const chunk = (await reader.read()) as { value?: Uint8Array; done: boolean };
      if (chunk.done) break;
      received += decoder.decode(chunk.value);
    }
    await reader.cancel();
    return received;
  }

  it('requires a session', async () => {
    const { app } = await setup();
    const { res, controller } = await open(app, 'session=nope');
    expect(res.status).toBe(401);
    controller.abort();
  });

  it('is refused for a 2019 kit', async () => {
    const { app, session } = await setup();
    const { res, controller } = await open(app, `session=${await session(V01)}`);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    controller.abort();
  });

  it('delivers only entries newer than after, as a log event', async () => {
    const { app, session } = await setup();
    const after = new Date(Date.now() - 2.5 * MINUTE).toISOString();
    const { res, controller } = await open(
      app,
      `session=${await session(V02)}&after=${encodeURIComponent(after)}`,
    );
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await readUntil(res, 'event: log');
    controller.abort();
    const data = /event: log\ndata: (.*)\n/.exec(text)?.[1] ?? '[]';
    const entries = JSON.parse(data) as LogEntry[];
    expect(entries.map((e) => e.level)).toEqual(['warning', 'error']);
  });

  it('does not replay history without after', async () => {
    const { app, session } = await setup();
    const { res, controller } = await open(app, `session=${await session(V02)}`);
    const text = await readUntil(res, ': ping');
    controller.abort();
    expect(text).not.toContain('event: log');
  });

  it('rejects an invalid after', async () => {
    const { app, session } = await setup();
    const { res, controller } = await open(app, `session=${await session(V02)}&after=x`);
    expect(res.status).toBe(400);
    controller.abort();
  });
});
