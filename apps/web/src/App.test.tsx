import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { SETTINGS_KEY } from './settings/storage';
import { SIGNATURE, sessionResponse } from './test/fixtures';
import { mockApi } from './test/render';
import { PAGE_LOAD } from './test/timing';

vi.mock('./pwa/AppUpdate', () => ({ default: () => null }));

function open(path: string, analysis: boolean, hasGas: boolean) {
  localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      version: 2,
      emons: [{ id: SIGNATURE }],
      activeEmon: SIGNATURE,
      analysis: { enabled: analysis },
    }),
  );
  mockApi({ '/api/v1/session': { status: 200, body: sessionResponse({ hasGas }) } });
  window.history.replaceState({}, '', path);
  render(<App />);
}

describe('Analyse routes', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('redirects the old gas addresses', async () => {
    open('/gas', true, true);
    await waitFor(() => expect(window.location.pathname).toBe('/analysis/gas'), PAGE_LOAD);
  });

  it('sends /settings/gas to the profile', async () => {
    open('/settings/gas', true, true);
    await waitFor(() => expect(window.location.pathname).toBe('/analysis/profile'), PAGE_LOAD);
  });

  it('removes the whole area when the switch is off', async () => {
    open('/analysis/profile', false, true);
    await waitFor(() => expect(window.location.pathname).toBe('/live'), PAGE_LOAD);
  });

  it('leaves Gas out without gas data', async () => {
    open('/analysis/gas', true, false);
    await waitFor(() => expect(window.location.pathname).toBe('/analysis'), PAGE_LOAD);
  });
});
