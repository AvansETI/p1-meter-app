import type { ElectricityAnalysis, ElectricityComparison } from '@p1/shared';
import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIGNATURE, sessionResponse } from '../test/fixtures';
import { mockApi, renderWithProviders } from '../test/render';
import ElectricityPage from './ElectricityPage';
import { PAGE_LOAD } from '../test/timing';

vi.mock('../electricity/ElectricityCharts', () => ({
  DayProfileChart: () => <div data-testid="profile-chart" />,
  MonthsChart: () => <div data-testid="months-chart" />,
}));

const noComparison: ElectricityComparison = {
  own: null,
  shared: false,
  all: null,
  group: null,
  cbs: null,
};
const figures = (mean: number) => ({
  mean,
  p10: mean * 0.5,
  p20: mean * 0.6,
  p30: mean * 0.7,
  p40: mean * 0.8,
  p50: mean * 0.9,
  p60: mean,
  p70: mean * 1.1,
  p80: mean * 1.3,
  p90: mean * 1.6,
});
const line = Array.from({ length: 24 }, () => 120);
const analysis = (extra: Partial<ElectricityAnalysis> = {}): ElectricityAnalysis => ({
  from: '2026-01-01',
  to: '2026-12-10',
  baseLoad: { watts: 62, kwhPerYear: 543, nights: 80 },
  profiles: {
    all: { weekday: line, weekend: line, holiday: line },
    winter: { weekday: line, weekend: line, holiday: line },
    summer: { weekday: line, weekend: line, holiday: line },
  },
  months: [{ year: 2026, month: 11, importKwh: 250, exportKwh: 0 }],
  forecast: { kwh: 3100, basisYears: 1 },
  hasExport: false,
  peaks: {
    thresholdKw: 3,
    months: [
      { month: '2026-11', peak: { start: '2026-11-05T18:15:00.000Z', kw: 4.8 }, quartersAbove: 6 },
    ],
    top: [{ start: '2026-11-05T18:15:00.000Z', kw: 4.8 }],
  },
  costs: { configured: false, days: [], hours: [], totalEur: null, complete: false },
  ...extra,
});

function setup(body: ElectricityAnalysis, profile = {}, cmp: ElectricityComparison = noComparison) {
  const fetch = mockApi({
    '/api/v1/session': { status: 200, body: sessionResponse({ hasGas: false }) },
    '/api/v1/electricity/analysis': { status: 200, body },
    '/api/v1/electricity/comparison': { status: 200, body: cmp },
  });
  renderWithProviders(
    <MemoryRouter>
      <ElectricityPage />
    </MemoryRouter>,
    { emonId: SIGNATURE, language: 'nl' },
  );
  return { fetch, profile };
}

afterEach(() => vi.restoreAllMocks());

describe('ElectricityPage', () => {
  it('shows base load, forecast, peaks and the tariff prompt', async () => {
    setup(analysis());
    expect(await screen.findByText('62 W', {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getByText(/543 kWh per jaar/)).toBeTruthy();
    expect(screen.getByText(/Verwachting voor dit jaar: 3.100 kWh/)).toBeTruthy();
    // The highest quarter appears in the top list and in the month table.
    expect(screen.getAllByText('4,8 kW', { exact: false })).toHaveLength(2);
    expect(screen.getByText('Tarieven invullen')).toBeTruthy();
    expect(await screen.findByTestId('profile-chart', {}, PAGE_LOAD)).toBeTruthy();
    // No export: no feed-in section.
    expect(screen.queryByText('Terugleveren en eigen verbruik')).toBeNull();
  });

  it('says there is not enough data without a base load', async () => {
    setup(
      analysis({ baseLoad: null, forecast: null, peaks: { thresholdKw: 3, months: [], top: [] } }),
    );
    expect(await screen.findAllByText('Nog niet genoeg gegevens.', {}, PAGE_LOAD)).toHaveLength(2);
    expect(screen.getByText(/zodra er een vol jaar aan gegevens is/)).toBeTruthy();
  });

  it('labels self-consumption as an estimate for households that export', async () => {
    setup(
      analysis({
        hasExport: true,
        solar: {
          months: [
            {
              month: '2026-06',
              importKwh: 100,
              exportKwh: 300,
              exportHours: 200,
              selfUseKwh: 12.4,
            },
          ],
          importKwh: 100,
          exportKwh: 300,
          selfUseKwh: 12.4,
          exportToImport: 3,
          daytimeExportShare: 0.5,
          exportDays: 60,
        },
      }),
    );
    expect(await screen.findByText('Terugleveren en eigen verbruik', {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getByText(/Geschat eigen verbruik: minstens/)).toBeTruthy();
    expect(screen.getByText(/Dit is een schatting/)).toBeTruthy();
  });

  it('shows costs per month when tariffs are filled in', async () => {
    setup(
      analysis({
        costs: {
          configured: true,
          days: [
            { date: '2026-11-01', eur: 2.5 },
            { date: '2026-11-02', eur: 3 },
          ],
          hours: [],
          totalEur: 5.5,
          complete: true,
        },
      }),
    );
    // Total and the November row.
    expect(await screen.findAllByText('€ 5,50', {}, PAGE_LOAD)).toHaveLength(2);
    expect(screen.queryByText('Tarieven invullen')).toBeNull();
  });

  it('compares the own import with the CBS figures and states the attribution', async () => {
    setup(
      analysis(),
      {},
      {
        own: { importKwh: 2800, perResidentKwh: 1400, netKwh: null, homeChargingKwh: 0 },
        shared: true,
        all: { n: 12, percentile: 35, p10: 1200, p25: 1800, p50: 2500, p75: 3200, p90: 4200 },
        group: {
          n: 6,
          percentile: 40,
          p10: 1500,
          p25: 2000,
          p50: 2600,
          p75: 3100,
          p90: 3900,
          profile: { residents: '2', ev: true },
        },
        cbs: {
          year: 2025,
          profile: { residents: '2' },
          delivery: figures(3000),
          perResident: figures(1500),
          net: null,
          medians: [{ year: 2025, p50: 2700 }],
        },
      },
    );
    expect(
      await screen.findByText(/Jouw afname over de afgelopen 365 dagen: 2.800 kWh/, {}, PAGE_LOAD),
    ).toBeTruthy();
    expect(screen.getByText('Alle huishoudens met een meterkit')).toBeTruthy();
    expect(screen.getByText(/minder af dan 65% van deze 12 huishoudens/)).toBeTruthy();
    expect(screen.getByText(/Vergelijkbare woningen: .*Elektrische auto: Ja/)).toBeTruthy();
    expect(screen.getByText('CBS-cijfers 2025')).toBeTruthy();
    expect(screen.getByText(/Gemiddeld 3.000 kWh, mediaan 2.700 kWh/)).toBeTruthy();
    expect(screen.getByText(/Per bewoner: jij 1.400 kWh, mediaan 1.350 kWh/)).toBeTruthy();
    expect(screen.getByText(/CBS StatLine 85140NED \(CC BY 4.0\)/)).toBeTruthy();
  });

  it('says there are too few households when the app comparison is empty', async () => {
    setup(analysis());
    expect(
      await screen.findByText(/te weinig huishoudens voor een vergelijking/, {}, PAGE_LOAD),
    ).toBeTruthy();
  });

  it('explains an empty season instead of drawing an empty chart', async () => {
    const empty = Array.from({ length: 24 }, () => null);
    setup(
      analysis({
        profiles: {
          all: { weekday: line, weekend: line, holiday: empty },
          winter: { weekday: line, weekend: line, holiday: empty },
          summer: { weekday: empty, weekend: empty, holiday: empty },
        },
      }),
    );
    expect(await screen.findByTestId('profile-chart', {}, PAGE_LOAD)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zomer' }));
    expect(screen.getByText(/Geen zomerdata in de laatste 90 dagen/)).toBeTruthy();
    expect(screen.queryByTestId('profile-chart')).toBeNull();
  });

  it('explains when there is not enough data for an own value', async () => {
    setup(analysis());
    expect(
      await screen.findByText(/minstens 300 meetdagen en 500 kWh/, {}, PAGE_LOAD),
    ).toBeTruthy();
  });
});
