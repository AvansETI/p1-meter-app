import { IonApp } from '@ionic/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { SessionProvider } from '../session/SessionProvider';
import { SettingsProvider } from '../settings/SettingsProvider';
import { DEFAULT_SETTINGS } from '../settings/storage';
import { SIGNATURE, sessionResponse } from '../test/fixtures';
import EmonSelector from './EmonSelector';

vi.mock('@ionic/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ionic/react')>();
  const IonPopover = (props: ComponentProps<typeof actual.IonPopover>) =>
    props.isOpen ? <div role="menu">{props.children}</div> : null;
  const IonModal = (props: ComponentProps<typeof actual.IonModal>) =>
    props.isOpen ? <div role="dialog">{props.children}</div> : null;
  return { ...actual, IonPopover, IonModal };
});

const SECOND = '2019-ETI-EMON-V01-A1B2C3-000001';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function renderSelector(emons: { id: string; name?: string }[]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(sessionResponse({})), { status: 200 })),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsProvider
        initial={{ ...DEFAULT_SETTINGS, emons, activeEmon: emons[0]?.id, emonId: emons[0]?.id }}
      >
        <SessionProvider>
          <IonApp>
            <EmonSelector />
          </IonApp>
        </SessionProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
}

describe('EmonSelector', () => {
  it('is not shown with one EMON', async () => {
    await i18n.changeLanguage('nl');
    renderSelector([{ id: SIGNATURE }]);
    expect(screen.queryByLabelText(/Actieve EMON/)).toBeNull();
  });

  it('shows the active name and switches through the popover', async () => {
    await i18n.changeLanguage('nl');
    renderSelector([{ id: SIGNATURE, name: 'Thuis' }, { id: SECOND }]);
    fireEvent.click(await screen.findByLabelText('Actieve EMON: Thuis'));
    fetchCalls().length = 0;
    fireEvent.click(screen.getByLabelText('Wissel naar Mijn huis'));
    await waitFor(() =>
      expect(
        fetchCalls().some((call) => JSON.stringify(call[1]?.body ?? '').includes(SECOND)),
      ).toBe(true),
    );
  });

  it('opens the add form from the popover', async () => {
    await i18n.changeLanguage('nl');
    renderSelector([{ id: SIGNATURE }, { id: SECOND }]);
    fireEvent.click(await screen.findByLabelText(/Actieve EMON/));
    fireEvent.click(screen.getByLabelText('EMON toevoegen'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    cleanup();
  });
});

function fetchCalls() {
  return vi.mocked(globalThis.fetch).mock.calls;
}
