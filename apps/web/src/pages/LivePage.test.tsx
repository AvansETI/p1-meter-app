import type { CostsToday, LiveSnapshot } from '@p1/shared';
import { act, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource, installFakeEventSource } from '../test/eventsource';
import { SIGNATURE, capabilities, sessionResponse } from '../test/fixtures';
import { mockApi, renderWithProviders } from '../test/render';
import { resetTariffHint } from '../costs/hintState';
import type { Settings } from '../settings/storage';
import LivePage from './LivePage';
import { PAGE_LOAD } from '../test/timing';

vi.mock('../live/RecentChart', () => ({
  default: () => <div data-testid="recent-chart" />,
}));
vi.mock('../live/GasChart', () => ({
  default: () => <div data-testid="gas-chart" />,
}));

const snapshot = (overrides: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  time: new Date().toISOString(),
  ageSec: 2,
  status: 'live',
  importKw: 3.52,
  exportKw: 0,
  netKw: 3.52,
  ...overrides,
});

function setup(
  options: { hasExport: boolean; hasGas?: boolean; costs?: CostsToday },
  settings: Partial<Settings> = {},
  url = '/live',
) {
  const caps = { hasExport: options.hasExport, hasGas: options.hasGas ?? true };
  mockApi({
    '/api/v1/session': { status: 200, body: sessionResponse(caps) },
    '/api/v1/capabilities': { status: 200, body: capabilities(caps) },
    '/api/v1/live/today': {
      status: 200,
      body: {
        since: '2026-11-08T23:00:00.000Z',
        importKwh: 12.4,
        ...(options.hasExport && { exportKwh: 3.1, netKwh: 9.3 }),
        ...(caps.hasGas && { gasM3: 0.68 }),
      },
    },
    '/api/v1/live/range': { status: 200, body: { firstDay: '2026-11-01' } },
    '/api/v1/live/recent': { status: 200, body: { stepSec: 300, points: [] } },
    '/api/v1/live/prices': { status: 200, body: { points: [] } },
    '/api/v1/live/gas': { status: 200, body: { hourlyUpdates: false, hours: [] } },
    '/api/v1/costs/today': { status: 200, body: options.costs ?? { configured: false } },
  });
  renderWithProviders(
    <MemoryRouter initialEntries={[url]}>
      <LivePage />
    </MemoryRouter>,
    { emonId: SIGNATURE, ...settings },
  );
}

async function stream(): Promise<FakeEventSource> {
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  return FakeEventSource.instances[0]!;
}

beforeEach(() => {
  installFakeEventSource();
  resetTariffHint();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LivePage', () => {
  it('shows net import with the live status', async () => {
    setup({ hasExport: true });
    const source = await stream();
    expect(source.url).toBe('/api/v1/live/stream?session=test-session');
    act(() => source.emit('live', snapshot()));
    expect(await screen.findByText('Van het net', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByText(/^3,52/)).toBeInTheDocument();
    expect(screen.getByText(/^live · /)).toBeInTheDocument();
  });

  it('shows power below 1 kW in watts', async () => {
    setup({ hasExport: true });
    const source = await stream();
    act(() => source.emit('live', snapshot({ importKw: 0, exportKw: 0.93, netKw: -0.93 })));
    expect(await screen.findByText('Terug aan het net', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByText(/^930/)).toBeInTheDocument();
    expect(screen.getByText('W')).toBeInTheDocument();
  });

  it('shows net export as "terug aan het net"', async () => {
    setup({ hasExport: true });
    const source = await stream();
    act(() => source.emit('live', snapshot({ importKw: 0.1, exportKw: 1.3, netKw: -1.2 })));
    expect(await screen.findByText('Terug aan het net', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByText(/^1,20/)).toBeInTheDocument();
  });

  it('shows import, export, net and gas for today', async () => {
    setup({ hasExport: true });
    expect(await screen.findByText('Netto', {}, PAGE_LOAD)).toBeInTheDocument();
    for (const label of ['Afname', 'Teruglevering', 'Gas']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/^9,3/)).toBeInTheDocument();
  });

  it('leaves out everything about export and gas when the household has none', async () => {
    setup({ hasExport: false, hasGas: false });
    expect(await screen.findByText('Afname', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.queryByText('Teruglevering')).toBeNull();
    expect(screen.queryByText('Netto')).toBeNull();
    expect(screen.queryByText('Gas')).toBeNull();
  });

  it('shows a past day from ?dag= with a summary instead of the live card', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setup({ hasExport: true }, {}, '/live?dag=2026-12-01');
    expect(await screen.findByText('Totalen', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(await screen.findByText('Geen gegevens voor deze dag.')).toBeInTheDocument();
    expect(screen.getByText('Nu')).toBeInTheDocument();
    expect(screen.queryByText('Van het net')).toBeNull();
    const urls = fetchSpy.mock.calls.map(([input]) =>
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    expect(urls.some((u) => u.endsWith('/live/today?date=2026-12-01'))).toBe(true);
  });

  it('ignores a future or invalid ?dag= and shows today', async () => {
    setup({ hasExport: true }, {}, '/live?dag=2999-01-01');
    expect(await screen.findByText('Netto', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.queryByText('Nu')).toBeNull();
  });

  it('disables the next-day button on today', async () => {
    setup({ hasExport: true });
    await screen.findByText('Netto', {}, PAGE_LOAD);
    expect(screen.getByLabelText('Volgende dag')).toHaveAttribute('disabled');
  });

  it('shows the hourly gas chart only for households with gas', async () => {
    setup({ hasExport: false, hasGas: true });
    expect(await screen.findByTestId('gas-chart', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByText('Gas per uur')).toBeInTheDocument();
  });

  it('has no gas chart without gas', async () => {
    setup({ hasExport: false, hasGas: false });
    await screen.findByText('Afname', {}, PAGE_LOAD);
    expect(screen.queryByText('Gas per uur')).toBeNull();
    expect(screen.queryByTestId('gas-chart')).toBeNull();
  });

  it('shows the offline notice when the last point is older than an hour', async () => {
    setup({ hasExport: false });
    const source = await stream();
    act(() =>
      source.emit(
        'live',
        snapshot({ time: '2026-10-14T15:38:29Z', ageSec: 26 * 24 * 3600, status: 'offline' }),
      ),
    );
    expect(
      await screen.findByText(/Je meter stuurt sinds 14 okt/, {}, PAGE_LOAD),
    ).toBeInTheDocument();
    expect(screen.queryByText('Van het net')).toBeNull();
  });
});

/** Whether a toast is being shown (closed toasts stay in the DOM). */
const toastOpen = () =>
  [...document.querySelectorAll('ion-toast')].some(
    (toast) => (toast as HTMLElement & { isOpen?: boolean }).isOpen === true,
  );

describe('LivePage costs', () => {
  const cost = (totalEur: number) => ({
    totalEur,
    electricityEur: totalEur - 1,
    gasEur: 1,
    fixedEur: 0.5,
    taxReductionEur: 0.5,
    estimated: false,
  });

  it('shows the costs of today with the comparison contract', async () => {
    setup({
      hasExport: true,
      costs: {
        configured: true,
        own: cost(7.99),
        compare: { name: 'Dynamisch', cost: cost(12.31) },
      },
    });
    expect(await screen.findByText('Kosten vandaag', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByText('€ 7,99')).toBeInTheDocument();
    expect(screen.getByText(/Met Dynamisch: € 12,31/)).toBeInTheDocument();
    expect(screen.getByText('€ 4,32 duurder')).toBeInTheDocument();
    expect(toastOpen()).toBe(false);
  });

  it('hides costs without tariffs and briefly points to the settings', async () => {
    setup({ hasExport: true });
    await waitFor(() => expect(toastOpen()).toBe(true), PAGE_LOAD);
    expect(screen.queryByText('Kosten vandaag')).toBeNull();
  });

  it('does not show the hint after "never again"', async () => {
    setup({ hasExport: true }, { tariffHintOff: true });
    expect(await screen.findByText('Vandaag', {}, PAGE_LOAD)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(toastOpen()).toBe(false);
  });
});
