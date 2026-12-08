import type { LogEntry } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import { FakeDataSource } from '../data/fake';
import { LogService, resolveWindow } from './service';

const SIG = '2026-MNEXT-EMON-V02-A1B2C3-000001';
const NOW = Date.parse('2026-12-08T12:00:00Z');
const at = (minutesAgo: number): LogEntry => ({
  time: new Date(NOW - minutesAgo * 60_000).toISOString(),
  level: 'info',
  message: 'm',
  fw: '1',
  uptimeMs: 1,
});

describe('resolveWindow', () => {
  const day = 24 * 3_600_000;
  it('defaults to the last 24 hours', () => {
    const window = resolveWindow(undefined, undefined, NOW)!;
    expect(window.to.getTime()).toBe(NOW);
    expect(window.to.getTime() - window.from.getTime()).toBe(day);
  });

  it('allows exactly 30 days, not more, and no empty window', () => {
    const to = new Date(NOW);
    expect(resolveWindow(new Date(NOW - 30 * day), to, NOW)).not.toBeNull();
    expect(resolveWindow(new Date(NOW - 30 * day - 1), to, NOW)).toBeNull();
    expect(resolveWindow(to, to, NOW)).toBeNull();
  });
});

describe('LogService', () => {
  it('caches a page for 10 seconds', async () => {
    const source = new FakeDataSource({
      [SIG]: { capabilities: {} as never, logs: [at(1)] },
    });
    const service = new LogService(source);
    const options = { minLevel: 'debug' as const, limit: 10 };
    await service.page(SIG, options, NOW);
    await service.page(SIG, options, NOW);
    expect(source.logCalls).toHaveLength(1);
    await service.page(SIG, { ...options, limit: 5 }, NOW);
    expect(source.logCalls).toHaveLength(2);
  });

  it('returns an empty page without a query when before is not after from', async () => {
    const source = new FakeDataSource({ [SIG]: { capabilities: {} as never, logs: [at(1)] } });
    const page = await new LogService(source).page(
      SIG,
      { minLevel: 'debug', limit: 10, before: new Date(NOW - 48 * 3_600_000) },
      NOW,
    );
    expect(page).toEqual({ entries: [], nextBefore: null });
    expect(source.logCalls).toHaveLength(0);
  });
});
