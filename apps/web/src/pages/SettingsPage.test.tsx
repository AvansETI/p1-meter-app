import { IonApp } from '@ionic/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { SessionProvider } from '../session/SessionProvider';
import { SettingsProvider } from '../settings/SettingsProvider';
import { DEFAULT_SETTINGS, type Settings } from '../settings/storage';
import { SIGNATURE, capabilities, sessionResponse } from '../test/fixtures';
import SettingsPage from './SettingsPage';
import { PAGE_LOAD } from '../test/timing';

vi.mock('@ionic/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ionic/react')>();
  const IonModal = (props: ComponentProps<typeof actual.IonModal>) =>
    props.isOpen ? <div role="dialog">{props.children}</div> : null;
  // Renders the alert with its inputs and buttons; a button gets the input values like Ionic does.
  const IonAlert = (props: ComponentProps<typeof actual.IonAlert>) => {
    const input = props.inputs?.[0];
    return props.isOpen ? (
      <div role="alertdialog" aria-label={props.header}>
        <p>{props.message as string}</p>
        {input && (
          <input
            aria-label={`${props.header} input`}
            maxLength={Number(input.attributes?.maxlength)}
            defaultValue={String(input.value ?? '')}
          />
        )}
        {props.buttons?.map((button) =>
          typeof button === 'string' ? null : (
            <button
              key={button.text}
              onClick={(event) => {
                const field = event.currentTarget.parentElement?.querySelector('input');
                void button.handler?.(field ? { [String(input?.name)]: field.value } : undefined);
                props.onDidDismiss?.({ detail: {} } as never);
              }}
            >
              {button.text}
            </button>
          ),
        )}
      </div>
    ) : null;
  };
  return { ...actual, IonModal, IonAlert };
});

afterEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  await i18n.changeLanguage('nl');
});

function renderPage(settings: Partial<Settings> = {}) {
  if (!vi.isMockFunction(globalThis.fetch)) mockDefaultFetch();
  renderProviders(settings);
}

function mockDefaultFetch() {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = url.startsWith('/api/v1/session') ? sessionResponse({}) : capabilities({});
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
}

function renderProviders(settings: Partial<Settings>) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsProvider initial={{ ...DEFAULT_SETTINGS, emonId: SIGNATURE, ...settings }}>
        <SessionProvider>
          <MemoryRouter>
            <IonApp>
              <SettingsPage />
            </IonApp>
          </MemoryRouter>
        </SessionProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
}

describe('SettingsPage', () => {
  it('shows the language setting and follows a stored English choice', async () => {
    renderPage();
    expect(await screen.findByText('Taal', {}, PAGE_LOAD)).toBeInTheDocument();
    cleanup();
    // Switch first: in jsdom, Ionic's labels keep the old text node next to the new one.
    await i18n.changeLanguage('en');
    renderPage({ language: 'en' });
    expect(await screen.findByText('Language')).toBeInTheDocument();
    expect(screen.getByText('Last measurement')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it.each([
    ['2019-ETI-EMON-V01-A1B2C3-000000', '2.1 (2019)'],
    ['2026-MNEXT-EMON-V02-A1B2C3-000000', '3.1 (2026)'],
  ])('shows the kit hardware version for %s', async (emonId, label) => {
    renderPage({ emonId });
    expect(await screen.findByText(label)).toBeTruthy();
  });

  it('shows the holiday decorations switch', async () => {
    renderPage();
    expect(
      (await screen.findByText('Feestversiering', {}, PAGE_LOAD)).closest('ion-toggle'),
    ).not.toBeNull();
  });

  it('shows the meter information with each value under its label', async () => {
    const caps = { hasExport: true, hasGas: true };
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body = url.startsWith('/api/v1/session') ? sessionResponse(caps) : capabilities(caps);
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SettingsProvider initial={{ ...DEFAULT_SETTINGS, emonId: SIGNATURE }}>
          <SessionProvider>
            <MemoryRouter>
              <IonApp>
                <SettingsPage />
              </IonApp>
            </MemoryRouter>
          </SessionProvider>
        </SettingsProvider>
      </QueryClientProvider>,
    );
    const measured = await screen.findByText('Stroomverbruik, Teruglevering, Gas', {}, PAGE_LOAD);
    // Same label element as its title, not a separate note next to it (#46: iPhone layout).
    expect(measured.tagName).toBe('P');
    expect(measured.closest('ion-label')).toHaveTextContent('Gemeten');
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('shows the Logs row only for kits with logs (hasLogs=%s)', async (hasLogs, rows) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const caps = { hasLogs };
      const body = url.startsWith('/api/v1/session') ? sessionResponse(caps) : capabilities(caps);
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    renderPage();
    await screen.findByText('2.1 (2019)');
    expect(screen.queryAllByText('Loggings')).toHaveLength(rows);
    if (hasLogs)
      expect(screen.getByText('Loggings').closest('ion-item')).toHaveAttribute(
        'router-link',
        '/logs',
      );
  });

  describe('EMON name and list', () => {
    const SECOND = '2019-ETI-EMON-V01-A1B2C3-000001';

    function renderEmons(emons: Array<{ id: string; name?: string }>, activeEmon = emons[0]!.id) {
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const json = (body: unknown) =>
          Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
        if (url.startsWith('/api/v1/name')) {
          return json({
            name: (JSON.parse(init?.body as string) as { name: string }).name || null,
          });
        }
        if (url.startsWith('/api/v1/session')) {
          if (init?.method === 'DELETE') return json({});
          const sent = (JSON.parse(init?.body as string) as { emonId: string }).emonId;
          return json({
            ...sessionResponse({}),
            name: sent.endsWith('000000') ? 'Thuis' : undefined,
            signature: sent.startsWith('2019') ? sent : `2019-ETI-EMON-V01-${sent}`,
          });
        }
        return json(capabilities({}));
      });
      renderPage({ emons, activeEmon });
      return fetch;
    }

    it('shows the Name and Add rows with the default name and no list for one EMON', async () => {
      renderEmons([{ id: SIGNATURE }]);
      expect(await screen.findByText('Mijn huis', {}, PAGE_LOAD)).toBeInTheDocument();
      expect(screen.getByText('Naam')).toBeInTheDocument();
      expect(screen.getByText('EMON toevoegen')).toBeInTheDocument();
      expect(screen.queryByText("Mijn EMON's")).toBeNull();
    });

    it('saves a name and restores the default when it is cleared', async () => {
      const fetch = renderEmons([{ id: SIGNATURE }]);
      fireEvent.click(await screen.findByText('Naam', {}, PAGE_LOAD));
      const field = screen.getByLabelText('Naam van deze EMON input');
      expect(field).toHaveAttribute('maxlength', '30');
      fireEvent.change(field, { target: { value: ' Zolder ' } });
      fireEvent.click(screen.getByText('Opslaan'));
      expect(await screen.findByText('Zolder')).toBeInTheDocument();
      const put = fetch.mock.calls.find(([, init]) => init?.method === 'PUT')!;
      expect(JSON.parse(put[1]?.body as string)).toEqual({ name: 'Zolder' });

      fireEvent.click(screen.getByText('Naam'));
      fireEvent.change(screen.getByLabelText('Naam van deze EMON input'), {
        target: { value: '' },
      });
      fireEvent.click(screen.getByText('Opslaan'));
      expect(await screen.findByText('Mijn huis')).toBeInTheDocument();
      expect(screen.queryByText('Zolder')).toBeNull();
    });

    it('opens the add form in a modal', async () => {
      renderEmons([{ id: SIGNATURE }]);
      fireEvent.click(await screen.findByText('EMON toevoegen', {}, PAGE_LOAD));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('renames an inactive EMON through a one-off session', async () => {
      renderEmons([{ id: SIGNATURE, name: 'Thuis' }, { id: SECOND }]);
      await screen.findByText('Gemeten', {}, PAGE_LOAD);
      const fetch = vi.mocked(globalThis.fetch);
      fetch.mockClear();
      fireEvent.click(screen.getByLabelText('Naam van Mijn huis wijzigen'));
      const dialog = screen.getByRole('alertdialog', { name: 'Naam van deze EMON' });
      fireEvent.change(dialog.querySelector('input')!, { target: { value: 'Vakantiehuis' } });
      fireEvent.click(dialog.querySelectorAll('button')[1]!);
      await waitFor(() => expect(screen.getByLabelText('Wissel naar Vakantiehuis')).toBeTruthy());
      const calls = fetch.mock.calls.map(
        ([url, init]) => `${init?.method ?? 'GET'} ${typeof url === 'string' ? url : ''}`,
      );
      expect(calls.some((call) => call.startsWith('PUT /api/v1/name'))).toBe(true);
      // The active session is not replaced: no switch to the other EMON.
      expect(screen.getByLabelText('Wissel naar Vakantiehuis')).toBeInTheDocument();
    });

    it('lists two EMONs, switches to the inactive one and removes with confirmation', async () => {
      renderEmons([{ id: SIGNATURE, name: 'Thuis' }, { id: SECOND }]);
      expect(await screen.findByText("Mijn EMON's", {}, PAGE_LOAD)).toBeInTheDocument();
      expect(screen.getByText('A1B2C3-000001')).toBeInTheDocument();
      expect(screen.getAllByText('Mijn huis').length).toBeGreaterThan(0);

      await screen.findByText('Gemeten');
      fireEvent.click(screen.getByLabelText('Wissel naar Mijn huis'));
      await waitFor(() => expect(screen.queryByLabelText('Wissel naar Mijn huis')).toBeNull());
      expect(screen.getByLabelText('Wissel naar Thuis')).toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('Thuis verwijderen'));
      expect(screen.getByRole('alertdialog', { name: 'EMON verwijderen?' })).toBeInTheDocument();
      fireEvent.click(
        screen
          .getByRole('alertdialog', { name: 'EMON verwijderen?' })
          .querySelectorAll('button')[1]!,
      );
      await waitFor(() => expect(screen.queryByText("Mijn EMON's")).toBeNull());
    });
  });
});
