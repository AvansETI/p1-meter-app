import {
  presetTable,
  type TariffPeriod,
  type TariffVersion,
  type TariffsResponse,
} from '@p1/shared';
import { IonApp } from '@ionic/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { SessionProvider } from '../session/SessionProvider';
import { SettingsProvider } from '../settings/SettingsProvider';
import { DEFAULT_SETTINGS } from '../settings/storage';
import { emptyDraft, toDraft } from '../tariffs/draft';
import PeriodEditor from '../tariffs/PeriodEditor';
import { SIGNATURE, capabilities, sessionResponse } from '../test/fixtures';
import TariffsPage from './TariffsPage';

const period: TariffPeriod = {
  validFrom: '2026-01-01',
  electricity: { type: 'single', perKwh: 0.3 },
  export: { compensationPerKwh: 0.05, feePerKwh: 0 },
  gas: { type: 'fixed', perM3: 1.4 },
  fixed: { supplierPerMonth: 7, gridPerMonth: 40 },
  taxReductionPerYear: 600,
};

function setup(tariffs: TariffsResponse, versions: TariffVersion[] = []) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const json = (body: unknown) =>
      Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    const caps = { hasExport: true, hasGas: true };
    if (url.startsWith('/api/v1/session')) return json(sessionResponse(caps));
    if (url.startsWith('/api/v1/capabilities')) return json(capabilities(caps));
    if (url === '/api/v1/tariffs') return json(tariffs);
    if (url === '/api/v1/tariffs/versions') return json(versions);
    return Promise.reject(new Error(`unexpected ${url}`));
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SettingsProvider initial={{ ...DEFAULT_SETTINGS, emonId: SIGNATURE }}>
        <SessionProvider>
          <MemoryRouter initialEntries={['/settings/tariffs']}>
            <IonApp>
              <TariffsPage />
            </IonApp>
          </MemoryRouter>
        </SessionProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TariffsPage', () => {
  it('invites to enter tariffs when there are none', async () => {
    setup({ profiles: { own: { periods: [] } }, version: 0, updatedAt: null });
    expect(await screen.findByText('Nog geen tarieven ingevuld.')).toBeTruthy();
    expect(screen.getAllByText('Vergelijkingscontract toevoegen').length).toBeGreaterThan(0);
    expect(screen.queryByText('Eerdere versies')).toBeNull();
  });

  it('lists periods of both profiles and offers the version history', async () => {
    setup({
      profiles: {
        own: { periods: [period] },
        compare: { name: 'Dynamisch ANWB', periods: [] },
      },
      version: 3,
      updatedAt: '2026-11-09T10:00:00Z',
    });
    expect(await screen.findByText('Vanaf 1 januari 2026')).toBeTruthy();
    expect(screen.getByText('Enkel tarief · € 0,30/kWh')).toBeTruthy();
    expect(screen.getByText('Vergelijken met: Dynamisch ANWB')).toBeTruthy();
    expect(screen.getByText('Eerdere versies')).toBeTruthy();
  });

  it('shows periods newest first, also when one lies between others (#91)', async () => {
    setup({
      profiles: {
        own: {
          periods: [
            period,
            { ...period, validFrom: '2026-07-01' },
            { ...period, validFrom: '2026-03-01' },
          ],
        },
      },
      version: 4,
      updatedAt: '2026-11-09T10:00:00Z',
    });
    await screen.findByText('Vanaf 1 juli 2026');
    const order = screen
      .getAllByText(/^Vanaf /)
      .map((el) => el.textContent)
      .filter((text) => text?.endsWith('2026'));
    expect(order).toEqual(['Vanaf 1 juli 2026', 'Vanaf 1 maart 2026', 'Vanaf 1 januari 2026']);
  });

  describe('deleting a version (#91)', () => {
    const version = (n: number): TariffVersion => ({
      version: n,
      createdAt: `2026-11-1${n}T10:00:00Z`,
      ownPeriods: 1,
      comparePeriods: null,
      compareName: null,
    });
    const openVersions = async (versions: TariffVersion[]) => {
      setup(
        { profiles: { own: { periods: [period] } }, version: 3, updatedAt: '2026-11-13T10:00:00Z' },
        versions,
      );
      fireEvent.click(await screen.findByText('Eerdere versies'));
    };

    // A modal of an earlier test can linger in the document (flaky in CI): ignore those.
    let stale = new Set<Element>();
    beforeEach(() => {
      stale = new Set(document.querySelectorAll('ion-modal'));
    });

    /** Trash-can buttons in the versions dialog (Ionic moves aria-label into the button). */
    const trashCans = () =>
      [...document.querySelectorAll('ion-modal')]
        .filter((modal) => !stale.has(modal))
        .flatMap((modal) => [...modal.querySelectorAll('ion-button')])
        .filter((b) => b.querySelector('ion-icon')) as HTMLElement[];

    it('offers a trash can for every version, also the current one', async () => {
      await openVersions([version(3), version(2), version(1)]);
      await screen.findByText('Versie 2');
      await waitFor(() => expect(trashCans()).toHaveLength(3));
    });

    it('offers no trash can when only one version is left', async () => {
      await openVersions([version(3)]);
      await screen.findByText('Versie 3 · huidig');
      expect(trashCans()).toHaveLength(0);
    });

    it('asks for confirmation and names the version that becomes current', async () => {
      await openVersions([version(3), version(1)]);
      await screen.findByText('Versie 1');
      await waitFor(() => expect(trashCans()).toHaveLength(2));
      fireEvent.click(trashCans()[0]!);
      expect(await screen.findByText('Versie 3 verwijderen?')).toBeTruthy();
      expect(
        screen.getByText(
          'Versie 1 wordt weer de huidige versie; de kosten worden daarmee opnieuw berekend.',
        ),
      ).toBeTruthy();
    });
  });
});

describe('PeriodEditor', () => {
  const renderEditor = (initial = toDraft(period), takenDates: string[] = []) => {
    const onSave = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PeriodEditor
          initial={initial}
          hasExport
          hasGas
          takenDates={takenDates}
          onCancel={() => {}}
          onSave={onSave}
        />
      </QueryClientProvider>,
    );
    return onSave;
  };

  it('saves a valid period', () => {
    const onSave = renderEditor();
    fireEvent.click(screen.getByText('Opslaan'));
    expect(onSave).toHaveBeenCalledWith(period);
  });

  it('refuses incomplete periods and dates already in use', async () => {
    const onSave = renderEditor(emptyDraft('2026-01-01', true), ['2026-01-01']);
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(onSave).not.toHaveBeenCalled();
  });

  it('offers presets only for dynamic electricity (#93)', () => {
    renderEditor();
    expect(screen.queryByText('Tibber 2026')).toBeNull();
    expect(screen.getByText('Liander 2026')).toBeTruthy();
  });

  it('offers presets and shows section summaries for a dynamic contract (#93)', () => {
    renderEditor({ ...emptyDraft('2026-01-01', true), electricityType: 'dynamic' });
    expect(screen.getByText('Tibber 2026')).toBeTruthy();
    expect(screen.getByText('Netbeheerder')).toBeTruthy();
    expect(screen.getByText(/Dynamisch · opslag — · belasting —/)).toBeTruthy();
  });

  it('offers a gas supplier dropdown for dynamic gas, listing only suppliers with gas (#95)', async () => {
    const [tibber] = presetTable.suppliers;
    const electricityOnly = { ...tibber!, markupPerM3: undefined, supplierGasPerMonth: undefined };
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ...presetTable,
            suppliers: [
              ...presetTable.suppliers,
              { ...electricityOnly, id: 'stroom-2026', name: 'Alleen Stroom 2026' },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    renderEditor({
      ...emptyDraft('2026-01-01', true),
      electricityType: 'dynamic',
      gasType: 'dynamic',
    });
    await waitFor(() => expect(screen.getAllByText('Alleen Stroom 2026')).toHaveLength(1));
    expect(screen.getAllByText('Tibber 2026')).toHaveLength(2);
  });

  it('hides the gas supplier dropdown for fixed gas (#95)', () => {
    renderEditor({ ...toDraft(period), electricityType: 'dynamic' });
    expect(screen.getAllByText('Tibber 2026')).toHaveLength(1);
  });

  it('saves the gas fee in the period (#95)', () => {
    const onSave = renderEditor({ ...toDraft(period), supplierGasPerMonth: '4,5' });
    fireEvent.click(screen.getByText('Opslaan'));
    expect(onSave).toHaveBeenCalledWith({
      ...period,
      fixed: { ...period.fixed, supplierGasPerMonth: 4.5 },
    });
  });

  it('opens the section of an invalid field on save (#93)', async () => {
    renderEditor({ ...emptyDraft('2026-01-01', true), electricityType: 'dynamic' });
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });

  it('shows gas fields only for households with gas', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PeriodEditor
          initial={emptyDraft('2026-01-01', false)}
          hasExport={false}
          hasGas={false}
          takenDates={[]}
          onCancel={() => {}}
          onSave={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByText('Gas')).toBeNull();
    expect(screen.queryByText('Teruglevering')).toBeNull();
  });
});

describe('TariffsPage period names', () => {
  it('uses the name as the title of a period', async () => {
    setup({
      profiles: { own: { periods: [{ ...period, name: 'Vattenfall vast' }] } },
      version: 1,
      updatedAt: '2026-11-09T10:00:00Z',
    });
    expect(await screen.findByText('Vattenfall vast')).toBeInTheDocument();
    expect(screen.getByText(/vanaf 1 januari 2026 · Enkel tarief/)).toBeInTheDocument();
  });
});

describe('TariffsPage comparison switch', () => {
  it('offers the switch and explains when the comparison is off', async () => {
    setup({
      profiles: {
        own: { periods: [period] },
        compare: { name: 'Dynamisch', enabled: false, periods: [] },
      },
      version: 2,
      updatedAt: '2026-11-09T10:00:00Z',
    });
    expect(await screen.findByText('Vergelijking tonen in de app')).toBeInTheDocument();
    expect(screen.getByText(/De vergelijking staat uit/)).toBeInTheDocument();
  });
});
