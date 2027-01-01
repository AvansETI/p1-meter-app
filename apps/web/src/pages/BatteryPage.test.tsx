import type { BatterySimulation, BatterySettingsResponse, HouseholdProfile } from '@p1/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIGNATURE, sessionResponse } from '../test/fixtures';
import { mockApi, renderWithProviders } from '../test/render';
import BatteryPage from './BatteryPage';
import { PAGE_LOAD } from '../test/timing';

vi.mock('../battery/BatteryChart', () => ({
  default: () => <div data-testid="battery-chart" />,
}));

const settings = {
  capacityKwh: 5,
  depthOfDischargePercent: 90,
  purchaseEur: 3000,
  roundTripEfficiencyPercent: 85,
  maxChargeW: 2000,
  maxDischargeW: 800,
};
const stored = (version = 1): BatterySettingsResponse =>
  version === 0
    ? { settings: null, version: 0, updatedAt: null }
    : { settings, version, updatedAt: '2026-12-23T10:00:00Z' };

const row = (period: string, yieldEur: number, partial = false) => ({
  period,
  days: 365,
  partial,
  baselineEur: 900,
  batteryEur: 900 - yieldEur,
  yieldEur,
  chargedKwh: 1000,
  deliveredKwh: 850,
  cycles: 190,
});
const strategy = (id: 'self' | 'trade' | 'self-cheap' | 'self-price', yieldEur: number) => ({
  id,
  months: [row('2026-11', yieldEur / 12)],
  years: [row('2026', yieldEur)],
  last12: { yieldEur, validDays: 365 },
  payback:
    yieldEur > 0
      ? { state: 'years' as const, years: 3000 / yieldEur }
      : { state: 'never' as const },
});
const scenario = (netMetering: boolean, self = 200) => ({
  netMetering,
  baselineLast12Eur: 900,
  strategies: [
    strategy('self', self),
    strategy('trade', 100),
    strategy('self-cheap', 150),
    strategy('self-price', self + 20),
  ],
});
const simulation = (extra: Partial<BatterySimulation> = {}): BatterySimulation => ({
  basis: {
    from: '2026-01-01',
    to: '2026-12-22',
    skippedDays: [{ day: '2026-03-01', reason: 'no-price' }],
    settingsVersion: 1,
    tariffVersion: 1,
  },
  profiles: [{ profile: 'own', dynamic: true, scenarios: [scenario(true, 0), scenario(false)] }],
  warnings: [],
  ...extra,
});

function setup(
  response: BatterySettingsResponse,
  sim: BatterySimulation | null = simulation(),
  profile: { profile?: HouseholdProfile } = {},
) {
  const fetch = mockApi({
    '/api/v1/session': { status: 200, body: sessionResponse() },
    '/api/v1/battery/settings': { status: response.version === -1 ? 500 : 200, body: response },
    '/api/v1/battery/simulation': sim
      ? { status: 200, body: sim }
      : { status: 404, body: { error: 'no_settings' } },
    '/api/v1/battery/sensitivity': {
      status: 200,
      body: {
        strategy: 'self',
        scenario: 'no-net-metering',
        profile: 'own',
        own: { capacityKwh: 5, efficiencyPercent: 85 },
        capacities: [2, 5],
        efficiencies: [80, 85],
        cells: [
          [2, 80],
          [2, 85],
          [5, 80],
          [5, 85],
        ].map(([capacityKwh, efficiencyPercent], i) => ({
          capacityKwh,
          efficiencyPercent,
          purchaseEur: 1000,
          yieldEur: 100,
          payback: i === 0 ? { state: 'never' } : { state: 'years', years: 7 + i },
        })),
      },
    },
  });
  renderWithProviders(
    <MemoryRouter>
      <BatteryPage />
    </MemoryRouter>,
    { emonId: SIGNATURE, language: 'en' },
    profile,
  );
  return fetch;
}

const urls = (fetch: ReturnType<typeof mockApi>) =>
  fetch.mock.calls.map(([input]) =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
  );

afterEach(() => vi.restoreAllMocks());

describe('BatteryPage', () => {
  it('shows only the settings before anything is saved, with the defaults', async () => {
    const fetch = setup(stored(0), null);
    expect(await screen.findByLabelText(/^Depth of discharge/, {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Depth of discharge/).value).toBe('90');
    expect(screen.getByLabelText<HTMLInputElement>(/^Round-trip efficiency/).value).toBe('85');
    expect(screen.getByLabelText<HTMLInputElement>(/^Max discharge power/).value).toBe('800');
    expect(screen.queryByText('Result')).toBeNull();
    const paths = urls(fetch);
    expect(paths.some((p) => p.includes('/battery/simulation'))).toBe(false);
  });

  it('keeps the settings collapsed once saved, with a summary, and opens them on request', async () => {
    setup(stored());
    expect(await screen.findByText('Result', {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.queryByLabelText(/^Capacity \(kWh\)/)).toBeNull();
    expect(screen.getByText('5 kWh · 4,5 kWh usable · € 3.000,00', { exact: false })).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Battery: Show settings' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByLabelText<HTMLInputElement>(/^Capacity \(kWh\)/).value).toBe('5');
  });

  it('collapses the settings after saving', async () => {
    setup(stored(0), null);
    fireEvent.change(await screen.findByLabelText(/^Capacity \(kWh\)/, {}, PAGE_LOAD), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText(/^Purchase price/), { target: { value: '3000' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(screen.queryByLabelText(/^Capacity \(kWh\)/)).toBeNull());
    expect(screen.getByText('Saved.')).toBeTruthy();
  });

  it('has an info button with an explanation for every setting', async () => {
    setup(stored(0), null);
    await screen.findByLabelText(/^Depth of discharge/, {}, PAGE_LOAD);
    const buttons = screen.getAllByRole('button', { name: /^Explanation: / });
    expect(buttons).toHaveLength(8);
    const dod = screen.getByRole('button', { name: 'Explanation: Depth of discharge (%)' });
    expect(dod.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dod);
    expect(dod.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Default 90 %: the usable capacity/)).toBeTruthy();
    fireEvent.click(dod);
    expect(screen.queryByText(/Default 90 %: the usable capacity/)).toBeNull();
  });

  it('rejects values outside the limits without calling the API', async () => {
    const fetch = setup(stored(0), null);
    fireEvent.change(await screen.findByLabelText(/^Capacity \(kWh\)/, {}, PAGE_LOAD), {
      target: { value: '500' },
    });
    fireEvent.change(screen.getByLabelText(/^Purchase price/), { target: { value: '3000' } });
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText(/Check the values/)).toBeTruthy();
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('saves typed values (comma decimals) against the stored version', async () => {
    const fetch = setup(stored(0), null);
    fireEvent.change(await screen.findByLabelText(/^Capacity \(kWh\)/, {}, PAGE_LOAD), {
      target: { value: '7,5' },
    });
    fireEvent.change(screen.getByLabelText(/^Purchase price/), { target: { value: '4200' } });
    fireEvent.change(screen.getByLabelText(/^Feed-in compensation/), { target: { value: '0,05' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(fetch.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(true));
    const put = fetch.mock.calls.find(([, i]) => i?.method === 'PUT')!;
    expect((put[1]!.headers as Record<string, string>)['if-match']).toBe('0');
    expect(JSON.parse(put[1]!.body as string)).toEqual({
      capacityKwh: 7.5,
      depthOfDischargePercent: 90,
      purchaseEur: 4200,
      roundTripEfficiencyPercent: 85,
      maxChargeW: 2000,
      maxDischargeW: 800,
      scenario: { compensationPerKwh: 0.05 },
    });
  });

  it('shows a spinner with a message while the analysis is being made', async () => {
    setup(stored());
    expect(
      await screen.findByText(/The analysis is being made|Calculating the analysis/, {}, PAGE_LOAD),
    ).toBeTruthy();
    expect(await screen.findByText('Result')).toBeTruthy();
    expect(screen.queryByText(/Calculating the analysis/)).toBeNull();
  });

  it('shows a spinner with a message while the sensitivity table is calculated', async () => {
    setup(stored());
    fireEvent.click(await screen.findByText('Show payback per capacity', {}, PAGE_LOAD));
    expect(await screen.findByText(/Calculating the payback per storage capacity/)).toBeTruthy();
    expect(await screen.findByText('2 kWh')).toBeTruthy();
    expect(screen.queryByText(/Calculating the payback per storage capacity/)).toBeNull();
  });

  it('shows yield and payback per strategy for the scenario without net metering', async () => {
    setup(stored());
    expect(await screen.findByText('Result', {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getByText(/Self-consumption \+ cheap buying/)).toBeTruthy();
    // 3000 / 200 = 15 years for self-consumption, 30 for trading.
    expect(screen.getByText(/Payback: 15 years/)).toBeTruthy();
    expect(screen.getByText(/Payback: 30 years/)).toBeTruthy();
    expect(await screen.findByTestId('battery-chart', {}, PAGE_LOAD)).toBeTruthy();
  });

  it('says "never" when the scenario earns nothing, and switches scenario', async () => {
    setup(stored());
    await screen.findByText('Result', {}, PAGE_LOAD);
    fireEvent.click(screen.getByRole('button', { name: 'With net metering' }));
    // With net metering the self strategy earns nothing in this fixture.
    expect(screen.getByText('Payback: never: no yield')).toBeTruthy();
    expect(screen.getByText(/Payback: 30 years/)).toBeTruthy();
  });

  it('says there are no tariffs for a profile without tariffs', async () => {
    setup(
      stored(),
      simulation({
        profiles: [{ profile: 'own', dynamic: false, unknown: 'no-tariff', scenarios: [] }],
      }),
    );
    expect(await screen.findByText(/no tariffs yet/, {}, PAGE_LOAD)).toBeTruthy();
    expect(screen.getByText('Fill in tariffs')).toBeTruthy();
    expect(screen.queryByText('Show payback per capacity')).toBeNull();
  });

  it('shows how each result was calculated, behind an info button per strategy', async () => {
    setup(stored());
    await screen.findByText('Result', {}, PAGE_LOAD);
    const info = screen.getByRole('button', {
      name: 'Explanation of the result: Self-consumption',
    });
    expect(info.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(info);
    expect(info.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Method: the battery stores what you feed in/)).toBeTruthy();
    expect(
      screen.getByText(
        'Electricity cost over the last 12 months without battery: € 900,00; with this battery: € 700,00.',
        { exact: false },
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Yield = € 900,00 − € 700,00 = € 200,00\./)).toBeTruthy();
    expect(
      screen.getByText(/Payback = purchase price € 3\.000,00 ÷ yield € 200,00 = 15 years\./),
    ).toBeTruthy();
    expect(screen.getByText(/4,5 kWh usable of 5 kWh nominal, 85 % round trip/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Explanation of the result: / })).toHaveLength(4);
  });

  it('marks trading, cheap buying and price-aware self-consumption as needing a dynamic contract on a fixed tariff', async () => {
    setup(
      stored(),
      simulation({
        profiles: [
          { profile: 'own', dynamic: false, scenarios: [scenario(true, 0), scenario(false)] },
        ],
      }),
    );
    await screen.findByText('Result', {}, PAGE_LOAD);
    expect(screen.getAllByText('Needs a dynamic contract.')).toHaveLength(3);
    const trade = screen.getByRole('button', { name: 'Explanation of the result: Trading' });
    fireEvent.click(trade);
    expect(screen.getByText(/Fill in a dynamic contract as comparison tariff/)).toBeTruthy();
  });

  it('shows the comparison profile toggle only when there is a comparison', async () => {
    setup(stored());
    await screen.findByText('Result', {}, PAGE_LOAD);
    expect(screen.queryByRole('button', { name: 'Comparison tariffs' })).toBeNull();
  });

  it('lists the notes, warnings and skipped days', async () => {
    setup(stored(), simulation({ warnings: ['export-override', 'no-dynamic-profile'] }), {
      profile: { battery: true },
    });
    await screen.findByText('Result', {}, PAGE_LOAD);
    expect(screen.getByText(/A simulation on your past meter data/)).toBeTruthy();
    expect(screen.getByText(/compensation and fee from the battery settings/)).toBeTruthy();
    expect(screen.getByText(/None of your tariff profiles is dynamic/)).toBeTruthy();
    expect(screen.getByText(/Enter only the extra battery/)).toBeTruthy();
    expect(screen.getByText('1 days left out')).toBeTruthy();
    expect(screen.getByText(/2026-03-01: no market price \(dynamic tariff\)/)).toBeTruthy();
  });

  it('loads the sensitivity table on request and marks the own cell', async () => {
    const fetch = setup(stored());
    fireEvent.click(await screen.findByText('Show payback per capacity', {}, PAGE_LOAD));
    expect(await screen.findByText('2 kWh')).toBeTruthy();
    expect(screen.getByText('never')).toBeTruthy();
    const own = screen.getByText('10 y');
    expect(own.className).toContain('battery-own');
    const url = urls(fetch).find((u) => u.includes('/battery/sensitivity'))!;
    expect(url).toContain('strategy=self');
    expect(url).toContain('scenario=no-net-metering');
    expect(url).toContain('profile=own');
  });

  it('shows an error when the results cannot be loaded', async () => {
    setup(stored(), null);
    expect(await screen.findByText(/battery results are unavailable/, {}, PAGE_LOAD)).toBeTruthy();
  });
});
