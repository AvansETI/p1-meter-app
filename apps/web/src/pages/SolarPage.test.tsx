import type { SolarSettingsResponse, SolarSimulation } from '@p1/shared';
import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIGNATURE, sessionResponse } from '../test/fixtures';
import { mockApi, renderWithProviders } from '../test/render';
import SolarPage from './SolarPage';
import { PAGE_LOAD } from '../test/timing';

vi.mock('../solar/SolarChart', () => ({
  default: () => <div data-testid="solar-chart" />,
}));

const settings = {
  panels: 10,
  wattPeakPerPanel: 400,
  azimuthDegrees: 180,
  tiltDegrees: 35,
  shadingPercent: 0,
  yieldSource: 'station' as const,
  priceEur: 5000,
};
const stored = (saved: boolean): SolarSettingsResponse =>
  saved
    ? { settings, version: 1, updatedAt: '2026-12-23T10:00:00Z' }
    : { settings: null, version: 0, updatedAt: null };

const row = (period: string) => ({
  period,
  days: 365,
  partial: false,
  baselineEur: 900,
  withPanelsEur: 500,
  yieldEur: 400,
  productionKwh: 3600,
  selfConsumptionKwh: 1200,
  feedInKwh: 2400,
  importAfterKwh: 1500,
  batteryLossKwh: 0,
});
const option = (id: 'panels' | 'self') => ({
  id,
  months: [row('2026-11')],
  years: [row('2026')],
  last12: {
    yieldEur: 400,
    productionKwh: 3600,
    selfConsumptionKwh: 1200,
    feedInKwh: 2400,
    validDays: 365,
  },
  payback: { state: 'years' as const, years: 12.5 },
});
const simulation: SolarSimulation = {
  basis: {
    from: '2026-01-01',
    to: '2026-12-22',
    skippedDays: [],
    settingsVersion: 1,
    tariffVersion: 1,
    yield: { kind: 'standard', reason: 'no-station' },
    orientationFactor: 1,
  },
  profiles: [
    {
      profile: 'own',
      dynamic: false,
      scenarios: [true, false].map((netMetering) => ({
        netMetering,
        baselineLast12Eur: 900,
        options: [option('panels'), option('self')],
      })),
    },
  ],
};

function setup(saved: boolean) {
  const fetch = mockApi({
    '/api/v1/session': { status: 200, body: sessionResponse() },
    '/api/v1/solar/settings': { status: 200, body: stored(saved) },
    '/api/v1/solar/simulation': { status: 200, body: simulation },
  });
  renderWithProviders(
    <MemoryRouter>
      <SolarPage />
    </MemoryRouter>,
    { emonId: SIGNATURE, language: 'en' } as never,
  );
  return fetch;
}

const urls = (fetch: ReturnType<typeof mockApi>) =>
  fetch.mock.calls.map(([input]) =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
  );

afterEach(() => vi.restoreAllMocks());

describe('SolarPage', () => {
  it('shows only the settings before anything is saved, with the defaults', async () => {
    const fetch = setup(false);
    expect(await screen.findByLabelText(/^Power per panel/, {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Power per panel/).value).toBe('400');
    expect(screen.getByLabelText<HTMLInputElement>(/^Tilt/).value).toBe('35');
    expect(screen.queryByText('Result')).toBeNull();
    expect(urls(fetch).some((p) => p.includes('/solar/simulation'))).toBe(false);
  });

  it('shows the options, the source of the yield and a chart once saved', async () => {
    setup(true);
    expect(await screen.findByText('Result', {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getAllByText('Panels only').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Panels \+ battery/).length).toBeGreaterThan(0);
    expect(screen.getByText(/standard yield profile/i)).toBeTruthy();
    expect(await screen.findByTestId('solar-chart', {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.queryByLabelText(/^Power per panel/)).toBeNull();
  });

  it('adds the battery form with the same inputs as the battery page', async () => {
    setup(false);
    fireEvent.click(await screen.findByLabelText('Add a battery', {}, PAGE_LOAD));
    expect(await screen.findByLabelText(/^Depth of discharge/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Round-trip efficiency/).value).toBe('85');
  });
});
