import type { GasSeries } from '@p1/shared';
import type { EChartsCoreOption } from 'echarts/core';
import type { ChartTheme } from './chartOption';
import { hairline } from './hairline';
import { alignedAxes, pointAt, type PricePoints } from './priceAxis';

export interface GasChartText {
  formatM3: (value: number) => string;
  /** "HH:00" for an hour start. */
  formatHour: (date: Date) => string;
  /** Suffix for a value that covers a gap, e.g. "(niet uitgesplitst)". */
  gapNote: string;
  /** Extra line for meters that report gas once per hour, or undefined. */
  hourlyNote?: string;
  formatPrice: (value: number) => string;
  /** Tooltip line, e.g. "Prijs € 1,32/m³". */
  price: (value: number) => string;
}

const HOUR_MS = 3_600_000;

/** ECharts option for the hourly gas bars (docs/design/2026-11-09-gas-chart.md §4). */
export function gasChartOption(
  series: GasSeries,
  theme: Pick<ChartTheme, 'mutedColor' | 'textColor' | 'surfaceColor' | 'fontFamily'> & {
    gasColor: string;
    priceColor: string;
  },
  text: GasChartText,
  animate: boolean,
  prices?: PricePoints,
): EChartsCoreOption {
  const labels = series.hours.map((hour) => text.formatHour(new Date(hour.start)));
  const data = series.hours.map((hour) => ({
    value: hour.m3,
    // A value after a gap is not broken down per hour: dimmed with a dashed outline.
    itemStyle: hour.spansGap
      ? { opacity: 0.45, borderType: 'dashed', borderColor: theme.gasColor, borderWidth: 1 }
      : undefined,
  }));
  const hourPrices = series.hours.map((hour) => {
    const start = Date.parse(hour.start);
    // The window starts within the first hour, so its price point may be a little later.
    const first = prices?.[0];
    const point =
      prices &&
      (pointAt(prices, start) ??
        (first && Date.parse(first.t) < start + HOUR_MS ? first : undefined));
    return point?.gas ?? null;
  });
  const showPrice = hourPrices.some((value) => value !== null);
  const axes = showPrice
    ? alignedAxes(
        series.hours.map((hour) => hour.m3 ?? 0),
        hourPrices.map((value) => value ?? 0),
      )
    : undefined;
  const valueAxis = {
    type: 'value' as const,
    min: 0,
    axisLabel: { color: theme.mutedColor, formatter: (value: number) => text.formatM3(value) },
    splitLine: { lineStyle: { color: theme.mutedColor, opacity: 0.15 } },
  };

  return {
    animation: animate,
    grid: { left: 40, right: axes ? 40 : 8, top: 12, bottom: 24 },
    textStyle: { fontFamily: theme.fontFamily },
    tooltip: {
      trigger: 'axis',
      axisPointer: hairline(theme.mutedColor),
      backgroundColor: theme.surfaceColor,
      borderWidth: 0,
      textStyle: { color: theme.textColor },
      formatter: (params: unknown) => {
        const index = (params as Array<{ dataIndex: number }>)[0]?.dataIndex ?? 0;
        const hour = series.hours[index];
        if (!hour) return '';
        const end = new Date(Date.parse(hour.start) + HOUR_MS);
        const from = new Date(hour.gapStart ?? hour.start);
        const range = `${text.formatHour(from)}–${text.formatHour(end)}`;
        const value = hour.m3 === null ? '–' : `${text.formatM3(hour.m3)} m³`;
        const lines = [`${range}: ${value}${hour.spansGap ? ` ${text.gapNote}` : ''}`];
        const price = hourPrices[index];
        if (price !== undefined && price !== null) lines.push(text.price(price));
        if (text.hourlyNote) lines.push(text.hourlyNote);
        return lines.join('<br/>');
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: theme.mutedColor, interval: 5 },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: theme.mutedColor, opacity: 0.4 } },
    },
    yAxis: axes
      ? [
          { ...valueAxis, ...axes.left },
          {
            type: 'value',
            ...axes.right,
            axisLabel: {
              color: theme.priceColor,
              formatter: (value: number) => text.formatPrice(value),
            },
            splitLine: { show: false },
          },
        ]
      : valueAxis,
    series: [
      { type: 'bar', data, color: theme.gasColor, barMaxWidth: 14 },
      ...(showPrice
        ? [
            {
              type: 'line',
              yAxisIndex: 1,
              step: 'middle',
              showSymbol: false,
              connectNulls: false,
              color: theme.priceColor,
              lineStyle: { width: 1.5, type: [6, 4] },
              data: hourPrices,
            },
          ]
        : []),
    ],
  };
}
