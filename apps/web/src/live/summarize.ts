import type { RecentSeries } from '@p1/shared';

/** Peak import, peak export and mean net power of a past day, from its 5-minute series. */
export function summarize(series: RecentSeries) {
  const values = series.points.flatMap((p) => (p.netKw === null ? [] : [p.netKw]));
  if (values.length === 0) return null;
  return {
    peakImportKw: Math.max(0, ...values),
    peakExportKw: Math.max(0, ...values.map((v) => -v)),
    meanKw: values.reduce((sum, v) => sum + v, 0) / values.length,
  };
}
