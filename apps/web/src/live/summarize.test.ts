import { describe, expect, it } from 'vitest';
import { summarize } from './summarize';

const series = (values: Array<number | null>) => ({
  stepSec: 300,
  points: values.map((netKw, i) => ({
    t: `2026-12-01T00:${String(i).padStart(2, '0')}:00Z`,
    netKw,
  })),
});

describe('summarize', () => {
  it('gives peaks and mean, skipping gaps', () => {
    expect(summarize(series([1, null, -2, 4]))).toEqual({
      peakImportKw: 4,
      peakExportKw: 2,
      meanKw: 1,
    });
  });
  it('returns null without data', () => {
    expect(summarize(series([null, null]))).toBeNull();
  });
});
