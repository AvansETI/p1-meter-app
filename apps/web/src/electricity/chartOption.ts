/** ECharts options of the Electricity page (docs/design/2026-12-11-electricity-analysis.md §5). */
import type { EChartsCoreOption } from 'echarts/core';
import { hairline } from '../live/hairline';

export interface ElectricityChartTheme {
  importColor: string;
  exportColor: string;
  accentColor: string;
  textColor: string;
  mutedColor: string;
  surfaceColor: string;
  fontFamily: string;
}

const grid = { left: 52, right: 12, top: 30, bottom: 32 };

function axis(theme: ElectricityChartTheme) {
  return {
    axisLabel: { color: theme.mutedColor, hideOverlap: true },
    axisTick: { show: false },
    axisLine: { lineStyle: { color: theme.mutedColor, opacity: 0.4 } },
    splitLine: { lineStyle: { color: theme.mutedColor, opacity: 0.15 } },
  };
}

function valueAxis(theme: ElectricityChartTheme, unit: string) {
  return {
    type: 'value' as const,
    ...axis(theme),
    min: 0,
    name: unit,
    nameLocation: 'end' as const,
    nameGap: 12,
    nameTextStyle: {
      color: theme.mutedColor,
      fontWeight: 600,
      align: 'left' as const,
      padding: [0, 0, 0, -44],
    },
  };
}

function tooltip(theme: ElectricityChartTheme, formatter: (p: unknown) => string) {
  return {
    trigger: 'axis' as const,
    axisPointer: hairline(theme.mutedColor),
    backgroundColor: theme.surfaceColor,
    borderWidth: 0,
    textStyle: { color: theme.textColor },
    formatter,
  };
}

export interface ProfileLine {
  name: string;
  /** Mean use per hour of the day, W; null when there are too few samples. */
  data: Array<number | null>;
  color: string;
}

/** Mean use per hour of the day (§5.2). */
export function profileOption(
  lines: ProfileLine[],
  theme: ElectricityChartTheme,
  text: { unit: string; format: (watts: number) => string },
): EChartsCoreOption {
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);
  return {
    animation: false,
    grid,
    textStyle: { fontFamily: theme.fontFamily },
    xAxis: {
      type: 'category',
      data: hours,
      ...axis(theme),
      axisLabel: { color: theme.mutedColor, interval: 5 },
      splitLine: { show: false },
    },
    yAxis: valueAxis(theme, text.unit),
    tooltip: tooltip(theme, (params) => {
      const list = params as Array<{ dataIndex: number; seriesName: string; value: number | null }>;
      return [
        hours[list[0]?.dataIndex ?? 0]!,
        ...list.map((p) => `${p.seriesName}: ${p.value === null ? '—' : text.format(p.value)}`),
      ].join('<br/>');
    }),
    series: lines.map((l) => ({
      type: 'line',
      name: l.name,
      data: l.data,
      symbol: 'none',
      smooth: true,
      connectNulls: false,
      lineStyle: { color: l.color, width: 2 },
      itemStyle: { color: l.color },
    })),
  };
}

export interface MonthBars {
  labels: string[];
  titles: string[];
  importKwh: Array<number | null>;
  /** Absent for households without export. */
  exportKwh?: Array<number | null>;
}

/** Import (and export) per month (§5.3). */
export function monthsOption(
  months: MonthBars,
  theme: ElectricityChartTheme,
  text: { unit: string; import: string; export: string; format: (kwh: number) => string },
): EChartsCoreOption {
  const series = [
    { name: text.import, data: months.importKwh, color: theme.importColor },
    ...(months.exportKwh
      ? [{ name: text.export, data: months.exportKwh, color: theme.exportColor }]
      : []),
  ];
  return {
    animation: false,
    grid,
    textStyle: { fontFamily: theme.fontFamily },
    xAxis: { type: 'category', data: months.labels, ...axis(theme), splitLine: { show: false } },
    yAxis: valueAxis(theme, text.unit),
    tooltip: tooltip(theme, (params) => {
      const list = params as Array<{ dataIndex: number; seriesName: string; value: number | null }>;
      return [
        months.titles[list[0]?.dataIndex ?? 0] ?? '',
        ...list.map((p) => `${p.seriesName}: ${p.value === null ? '—' : text.format(p.value)}`),
      ].join('<br/>');
    }),
    series: series.map((s) => ({
      type: 'bar',
      name: s.name,
      data: s.data,
      itemStyle: { color: s.color },
      barMaxWidth: 18,
    })),
  };
}
