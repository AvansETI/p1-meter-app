import type { DayProfile, MonthTotal } from '@p1/shared';
import { useCallback, useMemo, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { formatKwh } from '../format';
import { dateFormat } from '../i18n/dates';
import { css, useEChart } from '../live/useEChart';
import { monthsOption, profileOption, type ElectricityChartTheme } from './chartOption';

const theme = (): ElectricityChartTheme => ({
  importColor: css('--app-data-import'),
  exportColor: css('--app-data-export'),
  accentColor: css('--app-data-gas'),
  textColor: css('--ion-text-color'),
  mutedColor: css('--app-text-muted'),
  surfaceColor: css('--app-surface'),
  fontFamily: css('--ion-font-family'),
});

const watts = (v: number) => `${Math.round(v).toLocaleString('nl-NL')} W`;

/** Day profile: weekdays, weekends and holidays. */
export function DayProfileChart({ profile }: { profile: DayProfile }) {
  const { t } = useTranslation();
  const lines = useMemo(
    () =>
      [
        { name: t('electricity.weekday'), data: profile.weekday, variable: '--app-line-weekday' },
        { name: t('electricity.weekend'), data: profile.weekend, variable: '--app-line-weekend' },
        { name: t('electricity.holiday'), data: profile.holiday, variable: '--app-line-holiday' },
      ].filter((l) => l.data.some((v) => v !== null)),
    [profile, t],
  );
  const build = useCallback(
    () =>
      profileOption(
        lines.map((l) => ({ name: l.name, data: l.data, color: css(l.variable) })),
        theme(),
        { unit: 'W', format: watts },
      ),
    [lines],
  );
  const ref = useEChart(build);
  return (
    <>
      <div
        ref={ref}
        className="history-chart"
        role="img"
        aria-label={t('electricity.profileChart')}
      />
      <p className="gas-legend">
        {lines.map((l) => (
          <span key={l.variable} style={{ '--marker': `var(${l.variable})` } as CSSProperties}>
            {l.name}
          </span>
        ))}
      </p>
    </>
  );
}

/** Import (and export) per month since the first data. */
export function MonthsChart({ months, hasExport }: { months: MonthTotal[]; hasExport: boolean }) {
  const { t } = useTranslation();
  const build = useCallback(() => {
    const short = dateFormat({ month: 'short', year: '2-digit' });
    const long = dateFormat({ month: 'long', year: 'numeric' });
    const at = (m: MonthTotal) => new Date(m.year, m.month - 1, 15);
    return monthsOption(
      {
        labels: months.map((m) => short.format(at(m))),
        titles: months.map((m) => long.format(at(m))),
        importKwh: months.map((m) => m.importKwh),
        ...(hasExport && { exportKwh: months.map((m) => m.exportKwh) }),
      },
      theme(),
      {
        unit: 'kWh',
        import: t('history.import'),
        export: t('history.export'),
        format: (v) => `${formatKwh(v)} kWh`,
      },
    );
  }, [months, hasExport, t]);
  const ref = useEChart(build);
  return (
    <div ref={ref} className="history-chart" role="img" aria-label={t('electricity.monthsChart')} />
  );
}
