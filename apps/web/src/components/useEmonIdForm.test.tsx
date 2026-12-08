import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../session/SessionProvider';
import { useSettings } from '../settings/context';
import { SettingsProvider } from '../settings/SettingsProvider';
import { DEFAULT_SETTINGS } from '../settings/storage';
import { SIGNATURE, sessionResponse } from '../test/fixtures';
import { mockFetch } from '../test/render';
import { useEmonIdForm } from './useEmonIdForm';

afterEach(() => {
  vi.restoreAllMocks();
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <SettingsProvider initial={DEFAULT_SETTINGS}>
      <SessionProvider>{children}</SessionProvider>
    </SettingsProvider>
  </QueryClientProvider>
);

function setup(onDone?: () => void, mode?: 'change' | 'add') {
  return renderHook(
    () => ({ form: useEmonIdForm(onDone, mode), settings: useSettings().settings }),
    {
      wrapper,
    },
  );
}

describe('useEmonIdForm', () => {
  it('accepts a pasted full 2026 ID and shows only the dynamic part', () => {
    const { result } = setup();
    act(() => {
      result.current.form.input('2026-MNEXT-EMON-V02-a1b2c3000000');
    });
    expect(result.current.form.value).toBe('A1B2C3-000000');
  });

  it('formats input while typing', () => {
    const { result } = setup();
    act(() => void result.current.form.input('a1b2 c30000-00'));
    expect(result.current.form.value).toBe('A1B2C3-000000');
  });

  it('rejects an incomplete ID without calling the API', async () => {
    const fetch = mockFetch();
    const { result } = setup();
    act(() => void result.current.form.input('a1b2c3'));
    await act(() => result.current.form.submit());
    expect(result.current.form.error).toBe('invalid_format');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 404, body: { error: 'not_found' } }, 'not_found'],
    [{ status: 429, body: { error: 'rate_limited' } }, 'rate_limited'],
    [{ status: 502, body: '<html>' }, 'upstream_unavailable'],
    [new TypeError('network down'), 'upstream_unavailable'],
  ] as const)('maps %j to %s', async (response, error) => {
    mockFetch(response);
    const { result } = setup();
    act(() => void result.current.form.input('A1B2C3-000000'));
    await act(() => result.current.form.submit());
    expect(result.current.form.error).toBe(error);
    expect(result.current.settings.emonId).toBeUndefined();
  });

  it('stores the canonical ID and calls onDone after a successful lookup', async () => {
    const fetch = mockFetch({ status: 200, body: sessionResponse() });
    const onDone = vi.fn();
    const { result } = setup(onDone);
    act(() => void result.current.form.input('a1b2c3000000'));
    await act(() => result.current.form.submit());
    expect(onDone).toHaveBeenCalled();
    expect(result.current.settings.emonId).toBe(SIGNATURE);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/v1/session');
    expect(JSON.parse(init?.body as string)).toEqual({ emonId: 'A1B2C3-000000' });
  });

  it('saves the optional name for the new EMON; a failing save does not block the ID', async () => {
    const fetch = mockFetch(
      { status: 200, body: sessionResponse() },
      { status: 200, body: { name: 'Thuis' } },
    );
    const onDone = vi.fn();
    const { result } = renderHook(
      () => ({ form: useEmonIdForm(onDone), settings: useSettings() }),
      { wrapper },
    );
    act(() => void result.current.form.input('a1b2c3000000'));
    act(() => result.current.form.setName('  Thuis '));
    await act(() => result.current.form.submit());
    const [url, init] = fetch.mock.calls[1]!;
    expect(url).toBe('/api/v1/name');
    expect(JSON.parse(init?.body as string)).toEqual({ name: 'Thuis' });
    expect(result.current.settings.emons).toEqual([{ id: SIGNATURE, name: 'Thuis' }]);
    expect(onDone).toHaveBeenCalled();
  });

  it('still accepts the ID when the name could not be saved', async () => {
    mockFetch({ status: 200, body: sessionResponse() }, { status: 502, body: '<html>' });
    const onDone = vi.fn();
    const { result } = renderHook(
      () => ({ form: useEmonIdForm(onDone), settings: useSettings() }),
      { wrapper },
    );
    act(() => void result.current.form.input('a1b2c3000000'));
    act(() => result.current.form.setName('Thuis'));
    await act(() => result.current.form.submit());
    expect(onDone).toHaveBeenCalled();
    expect(result.current.settings.settings.emonId).toBe(SIGNATURE);
    expect(result.current.settings.emons).toEqual([{ id: SIGNATURE }]);
  });

  it('add mode keeps the current EMON and adds the new one', async () => {
    // The first response is for the session the provider reopens for the stored EMON.
    mockFetch({ status: 200, body: sessionResponse() }, { status: 200, body: sessionResponse() });
    const { result } = renderHook(
      () => ({ form: useEmonIdForm(undefined, 'add'), settings: useSettings() }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={new QueryClient()}>
            <SettingsProvider
              initial={{
                ...DEFAULT_SETTINGS,
                emons: [{ id: '2019-ETI-EMON-V01-FFFFFF-000000' }],
                activeEmon: '2019-ETI-EMON-V01-FFFFFF-000000',
              }}
            >
              <SessionProvider>{children}</SessionProvider>
            </SettingsProvider>
          </QueryClientProvider>
        ),
      },
    );
    act(() => void result.current.form.input('a1b2c3000000'));
    await act(() => result.current.form.submit());
    expect(result.current.settings.emons.map((emon) => emon.id)).toEqual([
      '2019-ETI-EMON-V01-FFFFFF-000000',
      SIGNATURE,
    ]);
    expect(result.current.settings.activeEmon).toBe(SIGNATURE);
  });
});
