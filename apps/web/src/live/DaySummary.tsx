import type { RecentSeries } from '@p1/shared';
import { useTranslation } from 'react-i18next';
import { formatPowerText } from '../format';
import { summarize } from './summarize';

export default function DaySummary({
  series,
  hasExport,
}: {
  series: RecentSeries;
  hasExport: boolean;
}) {
  const { t } = useTranslation();
  const summary = summarize(series);
  if (!summary) return <p className="live__empty">{t('live.noDataDay')}</p>;
  return (
    <section className="today-grid" aria-label={t('live.daySummary')}>
      <div className="today-item">
        <span className="today-item__label">{t('live.peakImport')}</span>
        <span className="today-item__value">{formatPowerText(summary.peakImportKw)}</span>
      </div>
      {hasExport && (
        <div className="today-item">
          <span className="today-item__label">{t('live.peakExport')}</span>
          <span className="today-item__value">{formatPowerText(summary.peakExportKw)}</span>
        </div>
      )}
      <div className="today-item">
        <span className="today-item__label">{t('live.meanNet')}</span>
        <span className="today-item__value">{formatPowerText(summary.meanKw)}</span>
      </div>
    </section>
  );
}
