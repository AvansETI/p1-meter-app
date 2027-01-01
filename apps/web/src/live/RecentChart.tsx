import type { RecentSeries } from '@p1/shared';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatKw, formatPowerText, formatPrice } from '../format';
import { recentChartOption } from './chartOption';
import type { PricePoints } from './priceAxis';
import { css, useEChart } from './useEChart';
import { dateFormat } from '../i18n/dates';

const hourMinute = () => dateFormat({ hour: '2-digit', minute: '2-digit' });

/** Net power over the last 24 hours; colours follow the theme tokens and theme changes. */
export default function RecentChart({
  series,
  hasExport,
  prices,
}: {
  series: RecentSeries;
  hasExport: boolean;
  prices?: PricePoints;
}) {
  const { t } = useTranslation();
  const buildOption = useCallback(
    (animate: boolean) =>
      recentChartOption(
        series,
        hasExport,
        {
          importColor: css('--app-data-import'),
          exportColor: css('--app-data-export'),
          textColor: css('--ion-text-color'),
          mutedColor: css('--app-text-muted'),
          surfaceColor: css('--app-surface'),
          priceColor: css('--app-data-price'),
          fontFamily: css('--ion-font-family'),
        },
        {
          net: (net) =>
            t(net < 0 ? 'live.chartExport' : 'live.chartImport', { value: formatPowerText(net) }),
          formatKw,
          formatTime: (date) => hourMinute().format(date),
          formatPrice,
          price: (key, value) =>
            t(key === 'buy' ? 'live.chartPriceBuy' : 'live.chartPriceSell', {
              value: formatPrice(value),
            }),
        },
        animate,
        prices,
      ),
    [series, hasExport, prices, t],
  );
  const ref = useEChart(buildOption);

  return <div ref={ref} className="recent-chart" role="img" aria-label={t('live.chartLabel')} />;
}
