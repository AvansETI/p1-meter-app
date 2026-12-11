import type { ElectricityAnalysis } from '@p1/shared';
import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIGNATURE, sessionResponse } from '../test/fixtures';
import { mockApi, renderWithProviders } from '../test/render';
import ElectricityPage from './ElectricityPage';

vi.mock('../electricity/ElectricityCharts', () => ({
  DayProfileChart: () => <div data-testid="profile-chart" />,
  MonthsChart: () => <div data-testid="months-chart" />,
}));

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

function setup(body: ElectricityAnalysis, profile = {}) {
  const fetch = mockApi({
    '/api/v1/session': { status: 200, body: sessionResponse({ hasGas: false }) },
    '/api/v1/electricity/analysis': { status: 200, body },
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
    expect(await screen.findByText('62 W')).toBeTruthy();
    expect(screen.getByText(/543 kWh per jaar/)).toBeTruthy();
    expect(screen.getByText(/Verwachting voor dit jaar: 3.100 kWh/)).toBeTruthy();
    // The highest quarter appears in the top list and in the month table.
    expect(screen.getAllByText('4,8 kW', { exact: false })).toHaveLength(2);
    expect(screen.getByText('Tarieven invullen')).toBeTruthy();
    expect(await screen.findByTestId('profile-chart')).toBeTruthy();
    // No export: no feed-in section.
    expect(screen.queryByText('Terugleveren en eigen verbruik')).toBeNull();
  });

  it('says there is not enough data without a base load', async () => {
    setup(
      analysis({ baseLoad: null, forecast: null, peaks: { thresholdKw: 3, months: [], top: [] } }),
    );
    expect(await screen.findAllByText('Nog niet genoeg gegevens.')).toHaveLength(2);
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
    expect(await screen.findByText('Terugleveren en eigen verbruik')).toBeTruthy();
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
    expect(await screen.findAllByText('€ 5,50')).toHaveLength(2);
    expect(screen.queryByText('Tarieven invullen')).toBeNull();
  });
});
