import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionResponse } from '@p1/shared';
import { api } from '../api/client';
import { SessionProvider } from '../session/SessionProvider';
import { SettingsProvider } from '../settings/SettingsProvider';
import { DEFAULT_SETTINGS, LEGACY_KEY } from '../settings/storage';
import { HouseholdProvider } from './HouseholdProvider';
import { useHousehold } from './context';

const capabilities = { gas: false } as unknown as SessionResponse['capabilities'];
const ok = <T,>(data: T) => Promise.resolve({ ok: true, data }) as never;
const down = () => Promise.resolve({ ok: false, error: { kind: 'network' } }) as never;
const DEFAULT_GAS = { base: 18, method: 'weighted', cooking: true, years: 'calendar' };

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function Probe() {
  const h = useHousehold();
  return (
    <>
      <p data-testid="out">
        {JSON.stringify({
          loaded: h.loaded,
          profile: h.profile,
          details: h.details,
          share: h.share,
          failed: h.saveFailed,
        })}
      </p>
      <button onClick={() => h.setProfile({ ev: true })}>ev</button>
    </>
  );
}

function setup(server: { profile?: object | null; gas?: object | null }) {
  vi.spyOn(api, 'ensureSession').mockResolvedValue({
    ok: true,
    data: { sessionId: 's', signature: 'A', capabilities },
  } as never);
  vi.spyOn(api, 'getGasSettings').mockImplementation(() =>
    ok({ settings: server.gas ?? null, updatedAt: null }),
  );
  vi.spyOn(api, 'getProfile').mockImplementation(() =>
    ok({ settings: server.profile ?? null, updatedAt: null }),
  );
  vi.spyOn(api, 'getElectricitySettings').mockImplementation(() =>
    ok({ settings: null, updatedAt: null }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsProvider initial={{ ...DEFAULT_SETTINGS, emons: [{ id: 'A' }], activeEmon: 'A' }}>
        <SessionProvider>
          <HouseholdProvider>
            <Probe />
          </HouseholdProvider>
        </SessionProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
  const out = () =>
    JSON.parse(screen.getByTestId('out').textContent ?? '{}') as {
      loaded: boolean;
      profile: object;
      details: object;
      share: boolean;
      failed: boolean;
    };
  return { out };
}

describe('HouseholdProvider', () => {
  it('reads the profile from the server and keeps nothing locally', async () => {
    const { out } = setup({
      profile: { profile: { solar: true }, details: { evKw: 11 }, share: true },
    });
    await waitFor(() => expect(out().loaded).toBe(true));
    expect(out()).toMatchObject({ profile: { solar: true }, details: { evKw: 11 }, share: true });
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(JSON.stringify({ ...localStorage })).not.toContain('solar');
  });

  it('saves a change to the server', async () => {
    const { out } = setup({ profile: { profile: {}, details: {}, share: false } });
    const save = vi.spyOn(api, 'saveProfile').mockImplementation(() => ok({ updatedAt: 'now' }));
    await waitFor(() => expect(out().loaded).toBe(true));
    act(() => screen.getByText('ev').click());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toEqual({ profile: { ev: true }, details: {}, share: false });
    expect(out()).toMatchObject({ profile: { ev: true }, failed: false });
  });

  it('puts the previous value back and says so when the save fails', async () => {
    const { out } = setup({ profile: { profile: { solar: true }, details: {}, share: false } });
    vi.spyOn(api, 'saveProfile').mockImplementation(down);
    await waitFor(() => expect(out().loaded).toBe(true));
    act(() => screen.getByText('ev').click());
    await waitFor(() => expect(out().failed).toBe(true));
    expect(out().profile).toEqual({ solar: true });
  });

  it('uploads old local values once when the server has none', async () => {
    localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify({
        details: { A: { evKw: 7 } },
        gas: { settings: DEFAULT_GAS, profile: { ev: true }, share: true, emonId: 'A' },
      }),
    );
    const saveGas = vi
      .spyOn(api, 'saveGasSettings')
      .mockImplementation(() => ok({ updatedAt: 'n' }));
    const saveProfile = vi
      .spyOn(api, 'saveProfile')
      .mockImplementation(() => ok({ updatedAt: 'n' }));
    const { out } = setup({});
    await waitFor(() => expect(saveProfile).toHaveBeenCalledTimes(1));
    expect(saveGas).toHaveBeenCalledTimes(1);
    expect(saveProfile.mock.calls[0]?.[0]).toEqual({
      profile: { ev: true },
      details: { evKw: 7 },
      share: true,
    });
    await waitFor(() => expect(localStorage.getItem(LEGACY_KEY)).toBeNull());
    expect(out().profile).toEqual({ ev: true });
  });

  it('lets the server win when it already has values', async () => {
    localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify({
        details: {},
        gas: { settings: DEFAULT_GAS, profile: { ev: true }, share: true, emonId: 'A' },
      }),
    );
    const saveGas = vi
      .spyOn(api, 'saveGasSettings')
      .mockImplementation(() => ok({ updatedAt: 'n' }));
    const saveProfile = vi
      .spyOn(api, 'saveProfile')
      .mockImplementation(() => ok({ updatedAt: 'n' }));
    const { out } = setup({
      gas: DEFAULT_GAS,
      profile: { profile: { solar: true }, details: {}, share: false },
    });
    await waitFor(() => expect(out().loaded).toBe(true));
    await waitFor(() => expect(localStorage.getItem(LEGACY_KEY)).toBeNull());
    expect(saveGas).not.toHaveBeenCalled();
    expect(saveProfile).not.toHaveBeenCalled();
    expect(out().profile).toEqual({ solar: true });
  });
});
