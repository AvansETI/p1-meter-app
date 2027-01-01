// @vitest-environment node
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { describe, expect, it } from 'vitest';
import { recentChartOption, splitNet } from './chartOption';

echarts.use([LineChart, GridComponent, TooltipComponent, SVGRenderer]);

const theme = {
  importColor: '#293d66',
  exportColor: '#189c71',
  textColor: '#222c3b',
  mutedColor: '#5a6475',
  surfaceColor: '#f2f3f6',
  priceColor: '#9a6b00',
  fontFamily: 'sans-serif',
};
const text = {
  net: (n: number) => `${n} kW`,
  formatKw: (n: number) => String(n),
  formatTime: (d: Date) => d.toISOString(),
  formatPrice: (n: number) => n.toFixed(2),
  price: (key: string, n: number) => `${key} ${n}`,
};

const start = Date.parse('2026-11-08T12:15:00Z');
const series = (values: Array<number | null>) => ({
  stepSec: 300,
  points: values.map((netKw, i) => ({ t: new Date(start + i * 300_000).toISOString(), netKw })),
});

describe('splitNet', () => {
  it('splits net into import (≥ 0) and export (≤ 0), keeping gaps', () => {
    const { imports, exports } = splitNet(series([1.5, -0.4, null]));
    expect(imports.map((p) => p[1])).toEqual([1.5, 0, null]);
    expect(exports.map((p) => p[1])).toEqual([0, -0.4, null]);
  });
});

describe('recentChartOption renders in ECharts', () => {
  // Regression: a piecewise visualMap crashed ECharts 6.1 ("reading 'coord'").
  it.each([
    ['mixed with gaps', [...Array<null>(250).fill(null), 1.2, -0.8, 0.3, null, 2.1], true],
    ['only gaps', Array<null>(289).fill(null), true],
    ['without export', [0.05, 0.07, null, 0.09], false],
    ['empty', [], true],
  ] as const)('%s', (_name, values, hasExport) => {
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    chart.setOption(recentChartOption(series([...values]), hasExport, theme, text, false));
    expect(chart.renderToSVGString()).toContain('<svg');
    chart.dispose();
  });
});

it('follows the pointer with a hairline', () => {
  const option = recentChartOption(series([1]), false, theme, text, false) as {
    tooltip: { axisPointer: unknown };
  };
  expect(option.tooltip.axisPointer).toMatchObject({ type: 'line', lineStyle: { type: 'dashed' } });
});

describe('price lines', () => {
  const prices = [
    { t: new Date(start).toISOString(), buy: 0.3, sell: -0.05, gas: null },
    { t: new Date(start + 900_000).toISOString(), buy: 0.25, sell: 0.1, gas: null },
  ];
  type Option = {
    yAxis: Array<{ min: number; max: number }> | { min?: number };
    series: Array<{ id?: string }>;
    tooltip: { formatter: (params: unknown) => string };
  };
  const build = (hasExport: boolean, points: Parameters<typeof recentChartOption>[5]) =>
    recentChartOption(series([1, -2]), hasExport, theme, text, false, points) as Option;

  it('adds both prices on a right axis with its zero level with the left one', () => {
    const option = build(true, prices);
    const [left, right] = option.yAxis as Array<{ min: number; max: number }>;
    expect(left!.min / left!.max).toBeCloseTo(right!.min / right!.max);
    expect(option.series.map((s) => s.id).filter(Boolean)).toEqual(['price-buy', 'price-sell']);
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    chart.setOption(option);
    expect(chart.renderToSVGString()).toContain('stroke-dasharray');
    chart.dispose();
  });

  it('shows the prices of the moment in the tooltip, without adding them to the power', () => {
    const tooltip = build(true, prices).tooltip.formatter([
      { axisValue: start + 900_000, value: ['', 1.5] },
      { seriesId: 'price-buy', axisValue: start + 900_000, value: ['', 0.25] },
    ]);
    expect(tooltip).toContain('1.5 kW<br/>buy 0.25<br/>sell 0.1');
  });

  it('has no feed-in price without export', () => {
    expect(build(false, prices).series.filter((s) => s.id)).toHaveLength(1);
  });

  it('has no right axis without prices', () => {
    const none = prices.map((p) => ({ ...p, buy: null, sell: null }));
    expect(Array.isArray(build(true, none).yAxis)).toBe(false);
    expect(Array.isArray(build(true, []).yAxis)).toBe(false);
  });
});
