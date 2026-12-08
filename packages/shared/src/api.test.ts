import { describe, expect, it } from 'vitest';
import { API_BASE, LogEntrySchema, LogsResponseSchema, isHealthResponse } from './api';

describe('API_BASE', () => {
  it('is versioned', () => {
    expect(API_BASE).toBe('/api/v1');
  });
});

describe('isHealthResponse', () => {
  it('accepts a valid health response', () => {
    expect(isHealthResponse({ status: 'ok', version: '0.0.0', uptimeSec: 3 })).toBe(true);
  });

  it.each([null, 'ok', {}, { status: 'down', version: '1', uptimeSec: 1 }, { status: 'ok' }])(
    'rejects %j',
    (value) => {
      expect(isHealthResponse(value)).toBe(false);
    },
  );
});

describe('log schemas', () => {
  const entry = {
    time: '2026-12-08T10:00:00Z',
    level: 'warning',
    message: 'wifi lost',
    fw: '1.2.3',
    uptimeMs: 5000,
  };

  it('accepts a page of entries', () => {
    expect(LogsResponseSchema.safeParse({ entries: [entry], nextBefore: null }).success).toBe(true);
  });

  it('rejects an unknown level', () => {
    expect(LogEntrySchema.safeParse({ ...entry, level: 'fatal' }).success).toBe(false);
  });
});
