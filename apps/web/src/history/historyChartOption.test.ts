// @vitest-environment node
import type { History } from '@p1/shared';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import type { EChartsCoreOption } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { describe, expect, it } from 'vitest';
import {
  costChartOption,
  averagePrice,
  energyChartOption,
  gasHistoryChartOption,
} from './historyChartOption';

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, SVGRenderer]);

const theme = {
  importColor: '#293d66',
  exportColor: '#189c71',
  gasColor: '#6f55c2',
  netColor: '#222c3b',
  priceColor: '#9a6b00',
  textColor: '#222c3b',
  mutedColor: '#5a6475',
  surfaceColor: '#f2f3f6',
  fontFamily: 'sans-serif',
};

const history = (n: number, withGap: boolean): History => ({
  period: 'week',
  start: '2026-11-08T23:00:00.000Z',
  end: '2026-11-15T23:00:00.000Z',
  firstData: '2023-08-30',
  buckets: Array.from({ length: n }, (_, i) => ({
    start: new Date(Date.parse('2026-11-08T23:00:00Z') + i * 86_400_000).toISOString(),
    importKwh: i === 2 ? null : 10 + i,
    exportKwh: i === 2 ? null : 2,
    netKwh: i === 2 ? null : 8 + i,
    gasM3: i === 2 ? null : 1,
    ...(withGap && i === 3 && { spansGap: true as const, gapStart: '2026-11-10T23:00:00.000Z' }),
  })),
  totals: { importKwh: 70, exportKwh: 12, netKwh: 58, gasM3: 6, complete: false },
  previous: null,
});

const text = (n: number) => ({
  labels: Array.from({ length: n }, (_, i) => `ma\n${i} nov`),
  axisName: 'november 2026',
  titles: Array.from({ length: n }, (_, i) => `day ${i}`),
  formatKwh: (v: number) => v.toFixed(1),
  formatM3: (v: number) => v.toFixed(2),
  names: { import: 'Afname', export: 'Terug', net: 'Netto', gas: 'Gas' },
  gapNote: (since: string) => `niet uitgesplitst, sinds ${since}`,
  formatPrice: (v: number) => v.toFixed(3),
  price: (key: string, v: number) => `${key} ${v.toFixed(3)}`,
});

const render = (option: EChartsCoreOption) => {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
  chart.setOption(option);
  const svg = chart.renderToSVGString();
  chart.dispose();
  return svg;
};

describe('history chart options render in ECharts', () => {
  it.each([7, 24, 12, 31])('energy with export and gaps, %i buckets', (n) => {
    expect(render(energyChartOption(history(n, true), true, theme, text(n)))).toContain('<svg');
  });

  it('energy without export has no export bars or net line', () => {
    const option = energyChartOption(history(7, false), false, theme, text(7));
    expect((option as { series: unknown[] }).series).toHaveLength(1);
    expect(render(option)).toContain('<svg');
  });

  it('gas, including an empty period', () => {
    expect(render(gasHistoryChartOption(history(7, true), theme, text(7)))).toContain('<svg');
    const empty = { ...history(0, false), buckets: [] };
    expect(render(gasHistoryChartOption(empty, theme, text(0)))).toContain('<svg');
  });

  it('draws export downwards and explains gaps in the tooltip', () => {
    const option = energyChartOption(history(7, true), true, theme, text(7)) as {
      series: Array<{ data: Array<{ value: number | null } | number | null> }>;
      tooltip: { formatter: (p: unknown) => string };
    };
    expect((option.series[1]!.data[0] as { value: number }).value).toBe(-2);
    expect(option.tooltip.formatter([{ dataIndex: 3 }])).toContain('niet uitgesplitst');
  });

  it('follows the pointer with a hairline, not a shaded band', () => {
    for (const option of [
      energyChartOption(history(7, true), true, theme, text(7)),
      gasHistoryChartOption(history(7, true), theme, text(7)),
    ]) {
      expect((option as { tooltip: { axisPointer: unknown } }).tooltip.axisPointer).toMatchObject({
        type: 'line',
        lineStyle: { type: 'dashed' },
      });
    }
  });
});

describe('cost chart', () => {
  const withCosts = (n: number): History => ({
    ...history(n, false),
    costs: {
      compareName: 'Dynamisch',
      buckets: Array.from({ length: n }, (_, i) => ({
        own: i === 2 ? null : 5 - i,
        compare: i === 2 ? null : 4,
        ...(i === 3 && { estimated: true as const }),
      })),
      totals: { own: 20, compare: 24, complete: false },
      previous: null,
    },
  });
  const costText = (n: number, compare?: string) => ({
    labels: text(n).labels,
    axisName: 'november 2026',
    titles: text(n).titles,
    formatEuro: (v: number) => `€ ${v.toFixed(2)}`,
    names: { own: 'Mijn contract', compare },
    estimated: 'geschat',
  });

  it.each([7, 24, 12])('renders bars and the comparison line, %i buckets', (n) => {
    const option = costChartOption(withCosts(n), theme, costText(n, 'Dynamisch'));
    expect((option as { series: unknown[] }).series).toHaveLength(2);
    expect(render(option)).toContain('<svg');
  });

  it('has no line without a comparison contract and marks estimates in the tooltip', () => {
    const option = costChartOption(withCosts(7), theme, costText(7)) as {
      series: unknown[];
      tooltip: { formatter: (p: unknown) => string };
    };
    expect(option.series).toHaveLength(1);
    expect(option.tooltip.formatter([{ dataIndex: 3 }])).toContain('geschat');
    expect(option.tooltip.formatter([{ dataIndex: 2 }])).toContain('Mijn contract: –');
  });
});

describe('price bars', () => {
  const data = history(7, false);
  const prices = data.buckets.map((b, i) => ({
    start: b.start,
    buy: i === 2 ? null : 0.3,
    sell: i === 2 ? null : i === 4 ? -0.05 : 0.08,
    gas: 1.3,
  }));
  type Option = {
    xAxis: unknown;
    yAxis: Array<{ min: number; max: number }> | { min?: number };
    series: Array<{ id?: string; data: unknown[] }>;
    tooltip: { formatter: (p: unknown) => string };
  };
  const find = (option: Option, id: string) => option.series.find((s) => s.id === id)?.data;

  it('weighs the average price by the energy', () => {
    expect(averagePrice(3, 1, 0.3, 0.08)).toBeCloseTo(0.205);
    expect(averagePrice(2, 0, 0.3, 0.08)).toBeCloseTo(0.3);
    expect(averagePrice(0, 2, 0.3, 0.08)).toBeCloseTo(-0.08);
    // A realised price is null when nothing was bought or fed in.
    expect(averagePrice(2, 0, 0.3, null)).toBeCloseTo(0.3);
    expect(averagePrice(0, 2, null, 0.08)).toBeCloseTo(-0.08);
    expect(averagePrice(2, 1, 0.3, null)).toBeNull();
    expect(averagePrice(0, 0, 0.3, 0.08)).toBeNull();
  });

  it('draws purchase up, feed-in down and the average, with level zeros', () => {
    const option = energyChartOption(data, true, theme, text(7), prices) as Option;
    expect(find(option, 'price-buy')?.[0]).toBe(0.3);
    // Stacks are shared between x-axes; a negative feed-in price must not pile on the purchase.
    const stacks = (option.series as Array<{ id?: string; stack?: string }>)
      .filter((s) => s.id === 'price-buy' || s.id === 'price-sell')
      .map((s) => s.stack);
    expect(new Set(stacks).size).toBe(2);
    expect(find(option, 'price-sell')?.slice(0, 5)).toMatchObject([
      -0.08,
      -0.08,
      null,
      -0.08,
      { value: 0.05 },
    ]);
    const [left, right] = option.yAxis as Array<{ min: number; max: number }>;
    expect(left!.min / left!.max).toBeCloseTo(right!.min / right!.max);
    expect(option.tooltip.formatter([{ dataIndex: 0 }])).toContain('buy 0.300<br/>sell 0.080');
    expect(render(option)).toContain('<svg');
  });

  it('runs each line through the middle of its columns', () => {
    const option = energyChartOption(data, true, theme, text(7), prices);
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 700, height: 260 });
    chart.setOption(option);
    // Centres of the two columns of the first bucket, as ECharts laid out the bars.
    type Layout = { getItemLayout: (i: number) => { x: number; width: number } };
    const model = (
      chart as unknown as {
        getModel: () => {
          getSeries: () => Array<{ id: string; type: string; getData: () => Layout }>;
        };
      }
    ).getModel();
    const series = model.getSeries();
    const centre = (id: string | number) => {
      const found = typeof id === 'number' ? series[id]! : series.find((s) => s.id === id)!;
      const { x, width } = found.getData().getItemLayout(0);
      return x + width / 2;
    };
    const onLine = (offset: number) => chart.convertToPixel({ xAxisIndex: 2 }, offset);
    expect(onLine(-0.21)).toBeCloseTo(centre(0), 0);
    expect(onLine(0.21)).toBeCloseTo(centre('price-buy'), 0);
    expect(centre('price-sell')).toBeCloseTo(centre('price-buy'), 0);
    chart.dispose();
  });

  it('has only the purchase price without export', () => {
    const option = energyChartOption(data, false, theme, text(7), prices) as Option;
    expect(option.series.map((s) => s.id).filter(Boolean)).toEqual(['price-buy']);
  });

  it('draws the gas price next to the gas', () => {
    const option = gasHistoryChartOption(data, theme, text(7), prices) as Option;
    expect(option.series).toHaveLength(2);
    expect(render(option)).toContain('<svg');
  });

  it('leaves the charts unchanged without prices', () => {
    const none = prices.map((p) => ({ ...p, buy: null, sell: null, gas: null }));
    // Functions differ per call, so compare the serialisable part of the option.
    const plain = (option: EChartsCoreOption) => JSON.stringify(option);
    for (const empty of [none, []]) {
      expect(plain(energyChartOption(data, true, theme, text(7), empty))).toBe(
        plain(energyChartOption(data, true, theme, text(7))),
      );
      expect(plain(gasHistoryChartOption(data, theme, text(7), empty))).toBe(
        plain(gasHistoryChartOption(data, theme, text(7))),
      );
    }
  });
});
