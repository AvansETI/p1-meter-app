import type { SolarOptionResult } from '@p1/shared';
import { useCallback, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { dateFormat } from '../i18n/dates';
import { css, useEChart } from '../live/useEChart';
import { solarMonthsOption } from './chartOption';

const VARIABLES = ['--app-data-import', '--app-data-export'];
const kwh = (v: number) => `${v.toLocaleString('nl-NL', { maximumFractionDigits: 0 })} kWh`;

/** Production per month of one option, split into self-consumption and feed-in. */
export default function SolarChart({ option }: { option: SolarOptionResult }) {
  const { t } = useTranslation();
  const build = useCallback(() => {
    const at = (m: string) => new Date(`${m}-15T12:00:00`);
    const short = dateFormat({ month: 'short', year: '2-digit' });
    const long = dateFormat({ month: 'long', year: 'numeric' });
    return solarMonthsOption(
      option.months.map((m) => short.format(at(m.period))),
      option.months.map((m) => long.format(at(m.period))),
      [
        { name: t('solar.selfConsumption'), data: option.months.map((m) => m.selfConsumptionKwh) },
        { name: t('solar.feedIn'), data: option.months.map((m) => m.feedInKwh) },
      ],
      {
        colors: VARIABLES.map(css),
        textColor: css('--ion-text-color'),
        mutedColor: css('--app-text-muted'),
        surfaceColor: css('--app-surface'),
        fontFamily: css('--ion-font-family'),
      },
      kwh,
    );
  }, [option, t]);
  const ref = useEChart(build);
  return (
    <>
      <div ref={ref} className="history-chart" role="img" aria-label={t('solar.monthsChart')} />
      <p className="gas-legend">
        {(['selfConsumption', 'feedIn'] as const).map((k, i) => (
          <span key={k} style={{ '--marker': `var(${VARIABLES[i]})` } as CSSProperties}>
            {t(`solar.${k}`)}
          </span>
        ))}
      </p>
    </>
  );
}
