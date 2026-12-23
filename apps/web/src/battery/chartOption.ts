import type { EChartsCoreOption } from 'echarts/core';
import { hairline } from '../live/hairline';

export interface BatteryChartTheme {
  colors: string[];
  textColor: string;
  mutedColor: string;
  surfaceColor: string;
  fontFamily: string;
}

export interface BatteryMonthSeries {
  name: string;
  /** Yield in euros per month, in the order of the labels. */
  data: Array<number | null>;
}

/** Yield per month, one bar per strategy. */
export function batteryMonthsOption(
  labels: string[],
  titles: string[],
  series: BatteryMonthSeries[],
  theme: BatteryChartTheme,
  format: (eur: number) => string,
): EChartsCoreOption {
  const muted = { color: theme.mutedColor };
  return {
    animation: false,
    grid: { left: 52, right: 12, top: 30, bottom: 32 },
    textStyle: { fontFamily: theme.fontFamily },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { ...muted, hideOverlap: true },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: theme.mutedColor, opacity: 0.4 } },
    },
    yAxis: {
      type: 'value',
      name: '€',
      nameTextStyle: { ...muted, fontWeight: 600, align: 'left', padding: [0, 0, 0, -44] },
      axisLabel: muted,
      splitLine: { lineStyle: { color: theme.mutedColor, opacity: 0.15 } },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: hairline(theme.mutedColor),
      backgroundColor: theme.surfaceColor,
      borderWidth: 0,
      textStyle: { color: theme.textColor },
      formatter: (params: unknown) => {
        const list = params as Array<{
          dataIndex: number;
          seriesName: string;
          value: number | null;
        }>;
        return [
          titles[list[0]?.dataIndex ?? 0] ?? '',
          ...list.map((p) => `${p.seriesName}: ${p.value === null ? '—' : format(p.value)}`),
        ].join('<br/>');
      },
    },
    series: series.map((s, i) => ({
      type: 'bar',
      name: s.name,
      data: s.data,
      itemStyle: { color: theme.colors[i % theme.colors.length] },
      barMaxWidth: 14,
    })),
  };
}
