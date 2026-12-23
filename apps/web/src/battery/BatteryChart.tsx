import type { BatteryStrategyResult } from '@p1/shared';
import { useCallback, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEuro } from '../format';
import { dateFormat } from '../i18n/dates';
import { css, useEChart } from '../live/useEChart';
import { batteryMonthsOption } from './chartOption';

const VARIABLES = [
  '--app-data-import',
  '--app-data-export',
  '--app-data-gas',
  '--app-line-weekend',
];

/** Yield per month for every strategy. */
export default function BatteryChart({ strategies }: { strategies: BatteryStrategyResult[] }) {
  const { t } = useTranslation();
  const build = useCallback(() => {
    const months = [...new Set(strategies.flatMap((s) => s.months.map((m) => m.period)))].sort();
    const at = (m: string) => new Date(`${m}-15T12:00:00`);
    const short = dateFormat({ month: 'short', year: '2-digit' });
    const long = dateFormat({ month: 'long', year: 'numeric' });
    return batteryMonthsOption(
      months.map((m) => short.format(at(m))),
      months.map((m) => long.format(at(m))),
      strategies.map((s) => ({
        name: t(`battery.strategy.${s.id}`),
        data: months.map((m) => s.months.find((r) => r.period === m)?.yieldEur ?? null),
      })),
      {
        colors: VARIABLES.map(css),
        textColor: css('--ion-text-color'),
        mutedColor: css('--app-text-muted'),
        surfaceColor: css('--app-surface'),
        fontFamily: css('--ion-font-family'),
      },
      formatEuro,
    );
  }, [strategies, t]);
  const ref = useEChart(build);
  return (
    <>
      <div ref={ref} className="history-chart" role="img" aria-label={t('battery.monthsChart')} />
      <p className="gas-legend">
        {strategies.map((s, i) => (
          <span
            key={s.id}
            style={{ '--marker': `var(${VARIABLES[i % VARIABLES.length]})` } as CSSProperties}
          >
            {t(`battery.strategy.${s.id}`)}
          </span>
        ))}
      </p>
    </>
  );
}
