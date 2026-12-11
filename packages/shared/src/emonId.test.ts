import { describe, expect, it } from 'vitest';
import { formatDynamicPart, formatEmonIdInput, maskSignature, normalizeEmonId } from './emonId';
import { kitGeneration, profileFor } from './profile/device';

const V01 = '2019-ETI-EMON-V01-A1B2C3-000000';
const V02 = '2026-MNEXT-EMON-V02-A1B2C3-000000';
const CANONICAL = V01;

describe('normalizeEmonId', () => {
  it.each(['A1B2C3-000000', 'a1b2c3000000', ' a1b2 c300 0000 ', 'A1B2C3--000000'])(
    'without prefix: accepts %j and tries every profile, newest first',
    (input) => {
      expect(normalizeEmonId(input)).toEqual({ ok: true, candidates: [V02, V01] });
    },
  );

  it.each(['2019-ETI-EMON-V01-A1B2C3-000000', '2019-eti-emon-v01-a1b2c3000000'])(
    'a pasted 2019 prefix selects one candidate: %j',
    (input) => {
      expect(normalizeEmonId(input)).toEqual({ ok: true, candidates: [V01] });
    },
  );

  it.each(['2026-MNEXT-EMON-V02-A1B2C3-000000', '2026-mnext-emon-v02-a1b2c3000000'])(
    'a pasted 2026 prefix selects one candidate: %j',
    (input) => {
      expect(normalizeEmonId(input)).toEqual({ ok: true, candidates: [V02] });
    },
  );

  it.each(['', 'A1B2C3', 'A1B2C3-00000', 'A1B2C3-0000000', 'G1B2C3-000000', 'A1B2C3_000000'])(
    'rejects %j',
    (input) => {
      expect(normalizeEmonId(input)).toEqual({ ok: false });
    },
  );
});

describe('formatEmonIdInput', () => {
  it.each([
    ['a1b2', 'A1B2'],
    ['a1b2c3', 'A1B2C3'],
    ['a1b2c30', 'A1B2C3-0'],
    ['a1 b2-c3 000000', 'A1B2C3-000000'],
    ['a1b2c3000000ff', 'A1B2C3-000000'],
    ['xyz123', '123'],
    ['2019-ETI-EMON-V01-A1B2C3-000000', 'A1B2C3-000000'],
    ['2026-MNEXT-EMON-V02-A1B2C3-000000', 'A1B2C3-000000'],
  ])('%j → %j', (input, expected) => {
    expect(formatEmonIdInput(input)).toBe(expected);
  });
});

describe('formatDynamicPart', () => {
  it('strips the prefix', () => {
    expect(formatDynamicPart(V01)).toBe('A1B2C3-000000');
    expect(formatDynamicPart(V02)).toBe('A1B2C3-000000');
  });
});

describe('maskSignature', () => {
  it('keeps only the prefix and the last four characters', () => {
    expect(maskSignature(CANONICAL)).toBe('2019-ETI-EMON-V01-…-0000');
    expect(maskSignature(CANONICAL)).not.toContain('A1B2C3');
    expect(maskSignature(V02)).toBe('2026-MNEXT-EMON-V02-…-0000');
  });
});

describe('profileFor and kitGeneration', () => {
  it('finds the profile by prefix', () => {
    expect(profileFor(V01)?.prefix).toBe('2019-ETI-EMON-V01');
    expect(profileFor(V02)?.prefix).toBe('2026-MNEXT-EMON-V02');
    expect(profileFor('1999-X-Y-Z-A1B2C3-000000')).toBeUndefined();
  });

  it('supports logs only on the 2026 kit', () => {
    expect(profileFor(V01)?.supportsLogs).toBe(false);
    expect(profileFor(V02)?.supportsLogs).toBe(true);
  });

  it('names the generation', () => {
    expect(kitGeneration(V01)).toBe('2019');
    expect(kitGeneration(V02)).toBe('2026');
    expect(kitGeneration('unknown')).toBeUndefined();
  });
});
