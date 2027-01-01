import type { History, HistoryPrices } from '@p1/shared';
import type { EChartsCoreOption } from 'echarts/core';
import { hairline } from '../live/hairline';
import { alignedAxes, type PriceKey } from '../live/priceAxis';

export interface HistoryChartTheme {
  importColor: string;
  exportColor: string;
  gasColor: string;
  netColor: string;
  priceColor: string;
  textColor: string;
  mutedColor: string;
  surfaceColor: string;
  fontFamily: string;
}

export interface HistoryChartText {
  labels: string[];
  /** Date, month or year the buckets belong to, shown under the x-axis. */
  axisName: string;
  titles: string[];
  formatKwh: (value: number) => string;
  formatM3: (value: number) => string;
  names: { import: string; export: string; net: string; gas: string };
  /** "niet uitgesplitst, sinds …" for a bucket that spans a gap. */
  gapNote: (gapStartIso: string) => string;
  formatEuro: (value: number) => string;
  /** Tooltip line, e.g. "Afname € 1,22 (€ 0,19/kWh)"; the net amount has no tariff. */
  amount: (key: PriceKey | 'net', value: number, tariff: number | null) => string;
}

export type PriceBuckets = HistoryPrices['buckets'];

/**
 * With prices a bucket holds two columns. Their sizes are shares of the bucket, not pixels, so
 * the centres are at a known offset and the lines can run through them.
 */
const COLUMNS = { barWidth: '35%', barGap: '20%' };
const COLUMN_OFFSET = (0.35 * (1 + 0.2)) / 2;

const hasValue = (values: Array<number | null>) => values.some((value) => value !== null);

/** Net amount of a bucket: paid for import minus earned by export. */
export function netAmount(
  importKwh: number | null,
  exportKwh: number | null | undefined,
  paid: number | null,
  earned: number | null,
): number | null {
  if (importKwh === null || exportKwh === null || exportKwh === undefined) return null;
  // An amount is null without a price or energy; energy without a price leaves a gap.
  if ((importKwh > 0 && paid === null) || (exportKwh > 0 && earned === null)) return null;
  if (importKwh + exportKwh <= 0) return null;
  return (paid ?? 0) - (earned ?? 0);
}

/** The second, right-hand axis for amounts in €. Amounts below zero are shown without a sign. */
const priceAxis = (
  theme: HistoryChartTheme,
  text: HistoryChartText,
  range: { min: number; max: number; interval: number },
) => ({
  type: 'value',
  ...range,
  axisLabel: { color: theme.priceColor, formatter: (v: number) => text.formatEuro(Math.abs(v)) },
  splitLine: { show: false },
});

const GAP_STYLE = (color: string) => ({
  opacity: 0.45,
  borderType: 'dashed' as const,
  borderColor: color,
  borderWidth: 1,
});

function base(theme: HistoryChartTheme, text: Pick<HistoryChartText, 'labels' | 'axisName'>) {
  return {
    animation: false,
    // Room for (two-line) labels plus the axis title below them.
    grid: {
      left: 44,
      right: 8,
      top: 12,
      bottom: text.labels.some((l) => l.includes('\n')) ? 64 : 48,
    },
    textStyle: { fontFamily: theme.fontFamily },
    xAxis: {
      type: 'category',
      data: text.labels,
      name: text.axisName,
      nameLocation: 'middle',
      nameGap: text.labels.some((l) => l.includes('\n')) ? 42 : 28,
      nameTextStyle: { color: theme.mutedColor, fontWeight: 600 },
      axisLabel: { color: theme.mutedColor, hideOverlap: true, lineHeight: 14 },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: theme.mutedColor, opacity: 0.4 } },
    },
  };
}

function tooltip(theme: HistoryChartTheme, lines: (index: number) => string[]) {
  return {
    trigger: 'axis',
    axisPointer: hairline(theme.mutedColor),
    backgroundColor: theme.surfaceColor,
    borderWidth: 0,
    textStyle: { color: theme.textColor },
    formatter: (params: unknown) => {
      const index = (params as Array<{ dataIndex: number }>)[0]?.dataIndex ?? 0;
      return lines(index).join('<br/>');
    },
  };
}

/** Electricity: import up, export down (stacked around zero), net line (only with export). */
export function energyChartOption(
  history: History,
  hasExport: boolean,
  theme: HistoryChartTheme,
  text: HistoryChartText,
  prices?: PriceBuckets,
): EChartsCoreOption {
  const b = history.buckets;
  const priced = (key: 'buyEur' | 'sellEur') => b.map((_, i) => prices?.[i]?.[key] ?? null);
  const buy = priced('buyEur');
  const sell = hasExport ? priced('sellEur') : b.map(() => null);
  const net = b.map((bucket, i) =>
    hasExport ? netAmount(bucket.importKwh, bucket.exportKwh, buy[i]!, sell[i]!) : null,
  );
  const showPrice = hasValue(buy) || hasValue(sell);
  const axes = showPrice
    ? alignedAxes(
        b.flatMap((bk) => [
          bk.importKwh ?? 0,
          hasExport ? -(bk.exportKwh ?? 0) : 0,
          hasExport ? (bk.netKwh ?? 0) : 0,
        ]),
        [...buy, ...sell.map((v) => (v === null ? null : -v)), ...net].map((v) => v ?? 0),
      )
    : undefined;
  const bars = (key: 'importKwh' | 'exportKwh', color: string, sign: 1 | -1) =>
    b.map((bucket) => {
      const v = bucket[key];
      return {
        value: v === null || v === undefined ? null : sign * v,
        itemStyle: bucket.spansGap ? GAP_STYLE(color) : undefined,
      };
    });

  const common = base(theme, text);
  const columns = showPrice ? COLUMNS : { barMaxWidth: 22 };
  // Lines cannot be shifted on a category axis, so with two columns they get a hidden value axis.
  const lineAt = (offset: number, values: Array<number | null>) =>
    showPrice
      ? { xAxisIndex: 2, data: values.map((value, i) => [i + offset, value]) }
      : { data: values };
  const priceBar = (id: string, data: unknown[], opacity: number) => ({
    id,
    type: 'bar',
    stack: 'price',
    yAxisIndex: 1,
    color: theme.priceColor,
    itemStyle: { opacity },
    ...COLUMNS,
    data,
  });
  const valueAxis = {
    type: 'value',
    axisLabel: { color: theme.mutedColor, formatter: (v: number) => text.formatKwh(Math.abs(v)) },
    splitLine: { lineStyle: { color: theme.mutedColor, opacity: 0.15 } },
  };

  return {
    ...common,
    ...(axes && {
      grid: { ...common.grid, right: 48 },
      // The feed-in price has its own hidden x-axis with the same columns, so that it shares the
      // price column without ever stacking on the purchase price when both have the same sign.
      xAxis: [
        common.xAxis,
        { type: 'category', data: text.labels, show: false },
        ...(hasExport
          ? [
              {
                type: 'value',
                min: -0.5,
                max: b.length - 0.5,
                show: false,
                axisPointer: { show: false },
              },
            ]
          : []),
      ],
    }),
    tooltip: tooltip(theme, (i) => {
      const bucket = b[i];
      if (!bucket) return [];
      const fmt = (v: number | null | undefined) =>
        v === null || v === undefined ? '–' : `${text.formatKwh(v)} kWh`;
      const lines = [
        `<strong>${text.titles[i] ?? ''}</strong>`,
        `${text.names.import}: ${fmt(bucket.importKwh)}`,
      ];
      if (hasExport) {
        lines.push(
          `${text.names.export}: ${fmt(bucket.exportKwh)}`,
          `${text.names.net}: ${fmt(bucket.netKwh)}`,
        );
      }
      for (const [key, values] of [
        ['buy', buy],
        ['sell', sell],
        ['net', net],
      ] as const) {
        const value = values[i];
        if (value === undefined || value === null) continue;
        const tariff = key === 'net' ? null : (prices?.[i]?.[key] ?? null);
        lines.push(text.amount(key, value, tariff));
      }
      if (bucket.spansGap && bucket.gapStart) lines.push(text.gapNote(bucket.gapStart));
      return lines;
    }),
    yAxis: axes ? [{ ...valueAxis, ...axes.left }, priceAxis(theme, text, axes.right)] : valueAxis,
    series: [
      {
        name: text.names.import,
        type: 'bar',
        stack: 'energy',
        color: theme.importColor,
        ...columns,
        data: bars('importKwh', theme.importColor, 1),
      },
      ...(hasExport
        ? [
            {
              name: text.names.export,
              type: 'bar',
              stack: 'energy',
              color: theme.exportColor,
              ...columns,
              data: bars('exportKwh', theme.exportColor, -1),
            },
            {
              name: text.names.net,
              type: 'line',
              color: theme.netColor,
              symbolSize: 4,
              lineStyle: { width: 1.5, type: 'dashed' },
              connectNulls: false,
              ...lineAt(
                -COLUMN_OFFSET,
                b.map((bucket) => bucket.netKwh ?? null),
              ),
            },
          ]
        : []),
      ...(showPrice ? [priceBar('price-buy', buy, 1)] : []),
      ...(showPrice && hasExport
        ? [
            // Takes the place of the energy column on the hidden axis.
            { type: 'bar', stack: 'energy', xAxisIndex: 1, ...COLUMNS, data: [] },
            {
              ...priceBar(
                'price-sell',
                // A negative feed-in price points up, over the purchase bar: an open box shows.
                sell.map((v) =>
                  v === null
                    ? null
                    : v < 0
                      ? {
                          value: -v,
                          itemStyle: {
                            opacity: 1,
                            color: theme.surfaceColor,
                            borderColor: theme.priceColor,
                            borderWidth: 1.5,
                          },
                        }
                      : -v,
                ),
                0.5,
              ),
              // Stack names count across x-axes: its own, or it would stack on the purchase price.
              stack: 'price-sell',
              xAxisIndex: 1,
            },
            {
              id: 'price-net',
              type: 'line',
              yAxisIndex: 1,
              color: theme.priceColor,
              symbolSize: 4,
              lineStyle: { width: 1.5, type: 'dashed' },
              connectNulls: false,
              ...lineAt(COLUMN_OFFSET, net),
            },
          ]
        : []),
    ],
  };
}

/** Gas per bucket (only for households with gas). */
export function gasHistoryChartOption(
  history: History,
  theme: HistoryChartTheme,
  text: HistoryChartText,
  prices?: PriceBuckets,
): EChartsCoreOption {
  const b = history.buckets;
  const price = b.map((_, i) => prices?.[i]?.gasEur ?? null);
  const axes = hasValue(price)
    ? alignedAxes(
        b.map((bucket) => bucket.gasM3 ?? 0),
        price.map((v) => v ?? 0),
      )
    : undefined;
  const common = base(theme, text);
  const valueAxis = {
    type: 'value',
    min: 0,
    axisLabel: { color: theme.mutedColor, formatter: (v: number) => text.formatM3(v) },
    splitLine: { lineStyle: { color: theme.mutedColor, opacity: 0.15 } },
  };
  return {
    ...common,
    ...(axes && { grid: { ...common.grid, right: 48 } }),
    tooltip: tooltip(theme, (i) => {
      const bucket = b[i];
      if (!bucket) return [];
      const v = bucket.gasM3;
      const lines = [
        `<strong>${text.titles[i] ?? ''}</strong>`,
        `${text.names.gas}: ${v === null || v === undefined ? '–' : `${text.formatM3(v)} m³`}`,
      ];
      const value = price[i];
      if (value !== undefined && value !== null) {
        lines.push(text.amount('gas', value, prices?.[i]?.gas ?? null));
      }
      if (bucket.spansGap && bucket.gapStart) lines.push(text.gapNote(bucket.gapStart));
      return lines;
    }),
    yAxis: axes ? [{ ...valueAxis, ...axes.left }, priceAxis(theme, text, axes.right)] : valueAxis,
    series: [
      {
        name: text.names.gas,
        type: 'bar',
        color: theme.gasColor,
        ...(axes ? COLUMNS : { barMaxWidth: 22 }),
        data: b.map((bucket) => ({
          value: bucket.gasM3 ?? null,
          itemStyle: bucket.spansGap ? GAP_STYLE(theme.gasColor) : undefined,
        })),
      },
      ...(axes
        ? [
            {
              type: 'bar',
              yAxisIndex: 1,
              color: theme.priceColor,
              ...COLUMNS,
              data: price,
            },
          ]
        : []),
    ],
  };
}

export interface CostChartText {
  labels: string[];
  axisName: string;
  titles: string[];
  formatEuro: (value: number) => string;
  names: { own: string; compare?: string };
  estimated: string;
}

/**
 * Costs per bucket (costs design §7.1): bars for the own contract (below zero when export
 * earned more), a line for the comparison contract; estimated buckets dimmed.
 */
export function costChartOption(
  history: History,
  theme: HistoryChartTheme,
  text: CostChartText,
): EChartsCoreOption {
  const buckets = history.costs?.buckets ?? [];
  const fmt = (v: number | null | undefined) =>
    v === null || v === undefined ? '–' : text.formatEuro(v);
  return {
    ...base(theme, text),
    tooltip: tooltip(theme, (i) => {
      const bucket = buckets[i];
      if (!bucket) return [];
      const lines = [
        `<strong>${text.titles[i] ?? ''}</strong>`,
        `${text.names.own}: ${fmt(bucket.own)}`,
      ];
      if (text.names.compare) lines.push(`${text.names.compare}: ${fmt(bucket.compare)}`);
      if (bucket.estimated) lines.push(text.estimated);
      return lines;
    }),
    yAxis: {
      type: 'value',
      axisLabel: { color: theme.mutedColor, formatter: (v: number) => text.formatEuro(v) },
      splitLine: { lineStyle: { color: theme.mutedColor, opacity: 0.15 } },
    },
    series: [
      {
        name: text.names.own,
        type: 'bar',
        color: theme.importColor,
        barMaxWidth: 22,
        data: buckets.map((bucket) => ({
          value: bucket.own,
          itemStyle: bucket.estimated ? GAP_STYLE(theme.importColor) : undefined,
        })),
      },
      ...(text.names.compare
        ? [
            {
              name: text.names.compare,
              type: 'line',
              color: theme.exportColor,
              symbol: 'circle',
              symbolSize: 5,
              lineStyle: { width: 2 },
              connectNulls: false,
              data: buckets.map((bucket) => bucket.compare ?? null),
            },
          ]
        : []),
    ],
  };
}
