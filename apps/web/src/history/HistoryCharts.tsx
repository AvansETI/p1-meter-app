import type { History } from '@p1/shared';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEuro, formatKwh, formatM3, formatMoment, formatPrice } from '../format';
import { css, useEChart } from '../live/useEChart';
import { axisTitle, bucketLabel, bucketTitle } from './dates';
import {
  costChartOption,
  energyChartOption,
  gasHistoryChartOption,
  type HistoryChartText,
  type HistoryChartTheme,
  type PriceBuckets,
} from './historyChartOption';

const theme = (): HistoryChartTheme => ({
  importColor: css('--app-data-import'),
  exportColor: css('--app-data-export'),
  gasColor: css('--app-data-gas'),
  netColor: css('--ion-text-color'),
  priceColor: css('--app-data-price'),
  textColor: css('--ion-text-color'),
  mutedColor: css('--app-text-muted'),
  surfaceColor: css('--app-surface'),
  fontFamily: css('--ion-font-family'),
});

function useText(history: History): HistoryChartText {
  const { t } = useTranslation();
  const starts = history.buckets.map((b) => b.start);
  return {
    labels: starts.map((s) => bucketLabel(history.period, s)),
    axisName: axisTitle(history.period, starts),
    titles: starts.map((s, i) => bucketTitle(history.period, s, starts[i + 1])),
    formatKwh,
    formatM3,
    names: {
      import: t('history.import'),
      export: t('history.export'),
      net: t('history.net'),
      gas: t('history.gas'),
    },
    gapNote: (gapStart) => t('history.gapNote', { since: formatMoment(gapStart) }),
    formatEuro,
    amount: (key, value, tariff) => {
      const options = {
        amount: formatEuro(value),
        price: tariff === null ? '–' : formatPrice(tariff),
      };
      if (key === 'buy') return t('history.chartAmountBuy', options);
      if (key === 'sell') return t('history.chartAmountSell', options);
      if (key === 'gas') return t('history.chartAmountGas', options);
      return t('history.chartAmountNet', options);
    },
  };
}

/** Electricity bars with net line; tapping a bar zooms into that bucket. */
export function EnergyChart({
  history,
  hasExport,
  prices,
  onSelect,
}: {
  history: History;
  prices?: PriceBuckets;
  hasExport: boolean;
  onSelect?: (index: number) => void;
}) {
  const { t } = useTranslation();
  const text = useText(history);
  const build = useCallback(
    () => energyChartOption(history, hasExport, theme(), text, prices),
    // text is derived from history and the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, hasExport, prices, t],
  );
  const ref = useEChart(build, onSelect);
  return (
    <div ref={ref} className="history-chart" role="img" aria-label={t('history.energyChart')} />
  );
}

/** Gas bars; tapping a bar zooms into that bucket. */
export function GasHistoryChart({
  history,
  prices,
  onSelect,
}: {
  history: History;
  prices?: PriceBuckets;
  onSelect?: (index: number) => void;
}) {
  const { t } = useTranslation();
  const text = useText(history);
  const build = useCallback(
    () => gasHistoryChartOption(history, theme(), text, prices),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, prices, t],
  );
  const ref = useEChart(build, onSelect);
  return <div ref={ref} className="history-chart" role="img" aria-label={t('history.gasChart')} />;
}

/** Costs per bucket for both contracts; tapping a bar zooms in like the other charts. */
export function CostChart({
  history,
  onSelect,
}: {
  history: History;
  onSelect?: (index: number) => void;
}) {
  const { t } = useTranslation();
  const usage = useText(history);
  const build = useCallback(
    () =>
      costChartOption(history, theme(), {
        labels: usage.labels,
        axisName: usage.axisName,
        titles: usage.titles,
        formatEuro,
        names: { own: t('costs.own'), compare: history.costs?.compareName },
        estimated: t('costs.estimated'),
      }),
    // usage is derived from history and the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, t],
  );
  const ref = useEChart(build, onSelect);
  return <div ref={ref} className="history-chart" role="img" aria-label={t('costs.chartLabel')} />;
}
