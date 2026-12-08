import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionResponse } from '@p1/shared';
import { api, type ApiResult } from '../api/client';
import { useSettings } from '../settings/context';
import { SettingsProvider } from '../settings/SettingsProvider';
import { DEFAULT_SETTINGS, type Settings } from '../settings/storage';
import { SessionProvider } from './SessionProvider';
import { useSession } from './context';

const capabilities = { gas: false } as unknown as SessionResponse['capabilities'];
const session = (signature: string, name?: string): ApiResult<SessionResponse> => ({
  ok: true,
  data: { sessionId: `s-${signature}`, signature, capabilities, name },
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function Probe() {
  const { state, add, switchTo, remove } = useSession();
  const { emons, activeEmon } = useSettings();
  return (
    <>
      <p data-testid="out">{JSON.stringify({ status: state.status, emons, activeEmon })}</p>
      <button onClick={() => void add('B')}>add B</button>
      <button onClick={() => void switchTo('A')}>switch A</button>
      <button onClick={() => void remove('A')}>remove A</button>
      <button onClick={() => void remove('B')}>remove B</button>
    </>
  );
}

function setup(ids: string[], active: string, extra: Partial<Settings> = {}) {
  const queryClient = new QueryClient();
  const clear = vi.spyOn(queryClient, 'clear');
  const emons = ids.map((id) => ({ id }));
  render(
    <QueryClientProvider client={queryClient}>
      <SettingsProvider initial={{ ...DEFAULT_SETTINGS, emons, activeEmon: active, ...extra }}>
        <SessionProvider>
          <Probe />
        </SessionProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  );
  const out = () =>
    JSON.parse(screen.getByTestId('out').textContent ?? '{}') as {
      status: string;
      emons: { id: string; name?: string }[];
      activeEmon?: string;
    };
  const click = (name: string) => act(() => screen.getByText(name).click());
  return { out, click, clear };
}

describe('SessionProvider with multiple EMONs', () => {
  it('sends a pending gas change under the old session before switching', async () => {
    const order: string[] = [];
    vi.spyOn(api, 'ensureSession').mockImplementation((id) => {
      order.push(`session ${id}`);
      return Promise.resolve(session(id));
    });
    const save = vi.spyOn(api, 'saveGasSettings').mockImplementation(() => {
      order.push('save');
      return Promise.resolve({ ok: true, data: {} } as never);
    });
    const { out, click } = setup(['A', 'B'], 'B', { gasDirty: true, gasSyncedFor: 'B' });
    await waitFor(() => expect(out().status).toBe('ready'));
    order.length = 0;
    click('switch A');
    await waitFor(() => expect(out().activeEmon).toBe('A'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['save', 'session A']);
  });

  it('sends nothing when no gas change is pending', async () => {
    vi.spyOn(api, 'ensureSession').mockImplementation((id) => Promise.resolve(session(id)));
    const save = vi.spyOn(api, 'saveGasSettings');
    const { out, click } = setup(['A', 'B'], 'B', { gasDirty: false, gasSyncedFor: 'B' });
    await waitFor(() => expect(out().status).toBe('ready'));
    click('switch A');
    await waitFor(() => expect(out().activeEmon).toBe('A'));
    expect(save).not.toHaveBeenCalled();
  });

  it('names the active EMON from the session response', async () => {
    vi.spyOn(api, 'ensureSession').mockResolvedValue(session('A', 'Home'));
    const { out } = setup(['A'], 'A');
    await waitFor(() => expect(out().emons).toEqual([{ id: 'A', name: 'Home' }]));
    expect(out().status).toBe('ready');
  });

  it('adds and activates an EMON and clears the cache', async () => {
    const ensure = vi.spyOn(api, 'ensureSession').mockResolvedValue(session('A'));
    vi.spyOn(api, 'openSession').mockResolvedValue(session('B', 'Shed'));
    const { out, click, clear } = setup(['A'], 'A');
    await waitFor(() => expect(out().status).toBe('ready'));
    click('add B');
    await waitFor(() => expect(out().activeEmon).toBe('B'));
    expect(out().emons).toEqual([{ id: 'A' }, { id: 'B', name: 'Shed' }]);
    expect(clear).toHaveBeenCalled();
    expect(ensure).toHaveBeenCalledTimes(1);
  });

  it('switches only after the new session opened, and clears the cache', async () => {
    const ensure = vi
      .spyOn(api, 'ensureSession')
      .mockResolvedValueOnce(session('B'))
      .mockResolvedValue(session('A', 'Home'));
    const { out, click, clear } = setup(['A', 'B'], 'B');
    await waitFor(() => expect(out().status).toBe('ready'));
    clear.mockClear();
    click('switch A');
    await waitFor(() => expect(out().activeEmon).toBe('A'));
    expect(ensure).toHaveBeenLastCalledWith('A');
    expect(ensure).toHaveBeenCalledTimes(2);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(out().status).toBe('ready');
    expect(out().emons).toContainEqual({ id: 'A', name: 'Home' });
  });

  it('keeps the previous EMON when the switch fails', async () => {
    const ensure = vi
      .spyOn(api, 'ensureSession')
      .mockResolvedValueOnce(session('B'))
      .mockResolvedValue({ ok: false, error: 'upstream_unavailable' });
    const { out, click, clear } = setup(['A', 'B'], 'B');
    await waitFor(() => expect(out().status).toBe('ready'));
    click('switch A');
    await waitFor(() => expect(ensure).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(out().status).toBe('ready'));
    expect(out().activeEmon).toBe('B');
    expect(clear).not.toHaveBeenCalled();
  });

  it('opens the next EMON when the active one is removed', async () => {
    const ensure = vi
      .spyOn(api, 'ensureSession')
      .mockResolvedValueOnce(session('A'))
      .mockResolvedValue(session('B'));
    const { out, click, clear } = setup(['A', 'B'], 'A');
    await waitFor(() => expect(out().status).toBe('ready'));
    click('remove A');
    await waitFor(() => expect(out().activeEmon).toBe('B'));
    await waitFor(() => expect(ensure).toHaveBeenLastCalledWith('B'));
    await waitFor(() => expect(out().status).toBe('ready'));
    expect(clear).toHaveBeenCalled();
  });

  it('closes the session when the last EMON is removed', async () => {
    vi.spyOn(api, 'ensureSession').mockResolvedValue(session('A'));
    const close = vi.spyOn(api, 'closeSession').mockResolvedValue();
    const { out, click, clear } = setup(['A'], 'A');
    await waitFor(() => expect(out().status).toBe('ready'));
    click('remove A');
    await waitFor(() => expect(out().status).toBe('none'));
    expect(out().emons).toEqual([]);
    expect(close).toHaveBeenCalled();
    expect(clear).toHaveBeenCalled();
  });
});
