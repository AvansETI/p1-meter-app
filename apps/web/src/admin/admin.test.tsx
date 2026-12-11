import {
  createPresets,
  presetTable,
  type GridPreset,
  type NationalValues,
  type PresetTable,
  type SupplierPreset,
} from '@p1/shared';
import { IonApp } from '@ionic/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AboutSection from '../components/AboutSection';
import SideMenu from '../components/SideMenu';
import '../i18n';
import AdminPage from './AdminPage';
import { AdminProvider } from './AdminProvider';
import { GridForm, SupplierForm, type SaveHandler } from './PresetForms';
import { usePresets } from './usePresets';

// jsdom does not hand props such as `label` to Ionic's inputs and Ionic's overlays outlive the
// test, so these stand-ins keep just the contract the admin screens use.
vi.mock('@ionic/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ionic/react')>();
  const { createContext, useContext } = await import('react');
  const IonInput = (props: ComponentProps<typeof actual.IonInput>) => (
    <>
      <label>
        {props.label}
        <input
          type={props.type}
          readOnly={props.readonly}
          value={String(props.value ?? '')}
          onChange={(event) =>
            props.onIonInput?.({ detail: { value: event.target.value } } as never)
          }
        />
      </label>
      {props.className?.includes('ion-invalid') && <span role="alert">{props.errorText}</span>}
    </>
  );
  const IonModal = (props: ComponentProps<typeof actual.IonModal>) =>
    props.isOpen ? <div role="dialog">{props.children}</div> : null;
  const IonAlert = (props: ComponentProps<typeof actual.IonAlert>) =>
    props.isOpen ? (
      <div role="alertdialog">
        <h2>{props.header}</h2>
        <p>{props.message as string}</p>
        {props.buttons?.map((button) =>
          typeof button === 'string' ? null : (
            <button
              key={button.text}
              onClick={() => {
                void button.handler?.(undefined);
                props.onDidDismiss?.({ detail: {} } as never);
              }}
            >
              {button.text}
            </button>
          ),
        )}
      </div>
    ) : null;
  const Select = createContext<(value: string) => void>(() => {});
  const IonSegment = (props: ComponentProps<typeof actual.IonSegment>) => (
    <Select.Provider value={(value) => props.onIonChange?.({ detail: { value } } as never)}>
      {props.children}
    </Select.Provider>
  );
  const IonSegmentButton = (props: ComponentProps<typeof actual.IonSegmentButton>) => {
    const select = useContext(Select);
    return <button onClick={() => select(String(props.value))}>{props.children}</button>;
  };
  const IonSelect = (props: ComponentProps<typeof actual.IonSelect>) => (
    <select
      aria-label={props.label}
      value={String(props.value)}
      onChange={(event) => props.onIonChange?.({ detail: { value: event.target.value } } as never)}
    >
      {props.children}
    </select>
  );
  const IonSelectOption = (props: ComponentProps<typeof actual.IonSelectOption>) => (
    <option value={String(props.value)}>{props.children}</option>
  );
  return {
    ...actual,
    IonInput,
    IonModal,
    IonAlert,
    IonSegment,
    IonSegmentButton,
    IonSelect,
    IonSelectOption,
  };
});

const national2028: NationalValues = {
  year: 2028,
  electricityEnergyTaxPerKwh: 0.1,
  gasEnergyTaxPerM3: 0.7,
  vatPercent: 21,
  taxReductionPerYear: 500,
  reference: { date: '2028-01-02', url: 'https://example.com/2028' },
};

/** In-memory stand-in for the presets and admin endpoints. */
function fakeApi({ admin = false, password = 'secret' } = {}) {
  const state = { admin, table: structuredClone<PresetTable>(presetTable) };
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const respond = (status: number, body?: unknown) =>
    Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = String(typeof input === 'string' ? input : input instanceof URL ? input.href : '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    calls.push({ method, path, body });
    if (path === '/api/v1/presets') return respond(200, state.table);
    if (path === '/api/v1/admin/session')
      return state.admin ? respond(204) : respond(401, { error: 'unauthorized' });
    if (path === '/api/v1/admin/login') {
      state.admin = (body as { password: string }).password === password;
      return state.admin ? respond(204) : respond(401, { error: 'unauthorized' });
    }
    const preset = /^\/api\/v1\/admin\/presets\/national\/(\d+)$/.exec(path);
    if (preset && state.admin) {
      const year = Number(preset[1]);
      if (method === 'PUT') {
        const value = body as NationalValues;
        if (value.vatPercent > 100) {
          return respond(400, {
            error: 'invalid_format',
            fields: [{ path: 'vatPercent', message: 'Too big' }],
          });
        }
        state.table.national = [...state.table.national.filter((n) => n.year !== year), value];
        return respond(204);
      }
      if (method === 'DELETE') {
        state.table.national = state.table.national.filter((n) => n.year !== year);
        return respond(204);
      }
    }
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
  return { state, calls };
}

function renderApp(ui: ReactNode, route = '/about') {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AdminProvider>
        <MemoryRouter initialEntries={[route]}>
          <IonApp>
            <SideMenu showAnalysis hasGas={false} />
            <Routes>
              <Route path="/admin" element={<AdminPage />} />
              <Route path="*" element={ui} />
            </Routes>
          </IonApp>
        </MemoryRouter>
      </AdminProvider>
    </QueryClientProvider>,
  );
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Edit and delete buttons of a list row (Ionic moves their aria-label out of reach). */
const rowButtons = (title: string) =>
  screen.getByText(title, { selector: 'h3' }).closest('ion-item')!.querySelectorAll('ion-button');

const logo = () => document.querySelector('.about__logo') as HTMLElement;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('admin login', () => {
  it('opens the dialog on a double-click on the logo', async () => {
    fakeApi();
    renderApp(<AboutSection />);
    expect(screen.queryByText('Wachtwoord')).toBeNull();
    fireEvent.doubleClick(logo());
    expect(await screen.findByText('Inloggen', { selector: 'ion-title' })).toBeTruthy();
  });

  it('opens the dialog on a second tap within 400 ms', async () => {
    fakeApi();
    renderApp(<AboutSection />);
    fireEvent.touchEnd(logo());
    fireEvent.touchEnd(logo());
    expect(await screen.findByText('Inloggen', { selector: 'ion-title' })).toBeTruthy();
  });

  it('shows a neutral error for a wrong password', async () => {
    const { calls } = fakeApi();
    renderApp(<AboutSection />);
    fireEvent.doubleClick(logo());
    await screen.findByText('Inloggen', { selector: 'ion-title' });
    type('Wachtwoord', 'wrong');
    fireEvent.click(screen.getByText('Inloggen', { selector: 'ion-button' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/api/v1/admin/login')?.body).toEqual({
        password: 'wrong',
      }),
    );
    expect(await screen.findByText('Inloggen mislukt')).toBeTruthy();
    expect(screen.queryByText('Admin')).toBeNull();
  });

  it('shows Admin in the menu after login, and the dashboard loads', async () => {
    fakeApi();
    renderApp(<AboutSection />);
    expect(screen.queryByText('Admin')).toBeNull();
    fireEvent.doubleClick(logo());
    await screen.findByText('Inloggen', { selector: 'ion-title' });
    type('Wachtwoord', 'secret');
    fireEvent.click(screen.getByText('Inloggen', { selector: 'ion-button' }));
    await waitFor(() => expect(screen.getAllByText('Admin').length).toBeGreaterThan(0));
  });
});

describe('admin dashboard', () => {
  it('goes back to the app without an admin session', async () => {
    fakeApi();
    renderApp(<p>home</p>, '/admin');
    expect(await screen.findByText('home')).toBeTruthy();
  });

  it('lists presets sorted by year and name', async () => {
    fakeApi({ admin: true });
    renderApp(<p>home</p>, '/admin');
    const rows = await screen.findAllByText(/^20\d\d · /, { selector: 'h3' });
    const titles = rows.map((r) => r.textContent ?? '');
    expect(titles.length).toBeGreaterThan(3);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
  });

  it('adds, edits and deletes national values', async () => {
    const { state, calls } = fakeApi({ admin: true });
    renderApp(<p>home</p>, '/admin');
    fireEvent.click(await screen.findByText('Belasting'));

    fireEvent.click(await screen.findByText('Toevoegen'));
    await screen.findByText('Alle bedragen zijn exclusief BTW.');
    type('Jaar', '2028');
    type('Energiebelasting stroom', '0,1');
    type('Energiebelasting gas', '0,7');
    type('BTW', '150');
    type('Belastingvermindering per jaar', '500');
    type('Bron (https-adres)', 'https://example.com/2028');
    type('Gecontroleerd op', '2028-01-02');
    fireEvent.click(screen.getByText('Opslaan'));
    // The API's field error sits under the field it belongs to.
    expect(await screen.findByText('Too big')).toBeTruthy();
    type('BTW', '21');
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(state.table.national.some((n) => n.year === 2028)).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      ...national2028,
      vatPercent: 150,
    });
    expect(await screen.findByText('2028')).toBeTruthy();

    fireEvent.click(rowButtons('2028')[0]!);
    await screen.findByText('Belasting bewerken');
    type('Belastingvermindering per jaar', '510,5');
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() =>
      expect(state.table.national.find((n) => n.year === 2028)?.taxReductionPerYear).toBe(510.5),
    );

    fireEvent.click(rowButtons('2028')[1]!);
    fireEvent.click(await screen.findByText('Verwijderen', { selector: 'button' }));
    await waitFor(() => expect(state.table.national.some((n) => n.year === 2028)).toBe(false));
    await waitFor(() => expect(screen.queryByText('2028')).toBeNull());
  });
});

describe('entry switches', () => {
  it('saves an incl. VAT supplier markup as an excl. VAT value', async () => {
    fakeApi();
    const onSave = vi.fn<SaveHandler<SupplierPreset>>().mockResolvedValue(undefined);
    renderApp(<SupplierForm onCancel={() => {}} onSave={onSave} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Incl. btw' }));
    type('Leverancier', 'Test');
    type('Jaar', '2028');
    type('Naam', 'Vast');
    type('Opslag per kWh', '1,21');
    type('Vaste kosten per maand', '12,1');
    type('Terugleverkosten per kWh (negatief = extra vergoeding)', '0');
    type('Bron (https-adres)', 'https://example.com');
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      markupPerKwh: 1,
      supplierPerMonth: 10,
      exportFeePerKwh: 0,
    });
  });

  it('saves the optional gas fee of a supplier (#95)', async () => {
    fakeApi();
    const onSave = vi.fn<SaveHandler<SupplierPreset>>().mockResolvedValue(undefined);
    renderApp(<SupplierForm onCancel={() => {}} onSave={onSave} />);
    await screen.findByText('Vaste kosten gas per maand');
    type('Leverancier', 'Test');
    type('Jaar', '2028');
    type('Naam', 'Vast');
    type('Opslag per kWh', '0,01');
    type('Opslag per m³ (optioneel)', '0,05');
    type('Vaste kosten per maand', '5');
    type('Vaste kosten gas per maand', '4,5');
    type('Terugleverkosten per kWh (negatief = extra vergoeding)', '0');
    type('Bron (https-adres)', 'https://example.com');
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0]).toMatchObject({ markupPerM3: 0.05, supplierGasPerMonth: 4.5 });
  });

  it('omits an empty gas fee from the supplier preset (#95)', async () => {
    fakeApi();
    const onSave = vi.fn<SaveHandler<SupplierPreset>>().mockResolvedValue(undefined);
    renderApp(<SupplierForm onCancel={() => {}} onSave={onSave} />);
    type('Leverancier', 'Test');
    type('Jaar', '2028');
    type('Naam', 'Vast');
    type('Opslag per kWh', '0,01');
    type('Vaste kosten per maand', '5');
    type('Terugleverkosten per kWh (negatief = extra vergoeding)', '0');
    type('Bron (https-adres)', 'https://example.com');
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0]).not.toHaveProperty('supplierGasPerMonth');
  });

  it('converts a grid amount to per year and still saves it per day', async () => {
    fakeApi();
    const onSave = vi.fn<SaveHandler<GridPreset>>().mockResolvedValue(undefined);
    renderApp(<GridForm onCancel={() => {}} onSave={onSave} />);
    type('Netbeheerder', 'Test');
    type('Aansluiting', '3x25A');
    type('Per dag', '1,08');
    type('Bron (https-adres)', 'https://example.com');
    fireEvent.change(await screen.findByLabelText('Invoeren als'), { target: { value: 'year' } });
    expect(screen.getByLabelText<HTMLInputElement>('Per jaar').value).toBe('394,2');
    fireEvent.click(screen.getByText('Opslaan'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0].electricity).toEqual([{ connection: '3x25A', perDay: 1.08 }]);
  });
});

describe('usePresets', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );

  it('returns the presets of the API', async () => {
    const { state } = fakeApi();
    state.table.national = [national2028];
    const { result } = renderHook(() => usePresets(), { wrapper });
    await waitFor(() => expect(result.current.nationalValues(2028)).toBeDefined());
  });

  it('falls back to the bundled presets when the request fails', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => usePresets(), { wrapper });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(result.current.table).toEqual(presetTable);
    expect(result.current.presetYears()).toEqual(createPresets(presetTable).presetYears());
  });
});
