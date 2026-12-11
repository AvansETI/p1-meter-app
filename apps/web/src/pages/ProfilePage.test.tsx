import { screen } from '@testing-library/react';
import { SIGNATURE } from '../test/fixtures';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GAS_SETTINGS } from '../settings/storage';
import { renderWithProviders } from '../test/render';
import ProfilePage from './ProfilePage';

describe('ProfilePage', () => {
  it('holds the household profile and the sharing switch', async () => {
    renderWithProviders(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
      { language: 'nl' },
    );
    expect(await screen.findByText('Woningprofiel anoniem delen')).toBeTruthy();
    expect(screen.getByText('Woningprofiel')).toBeTruthy();
  });

  it('shows the details of a flag only when it is yes', async () => {
    renderWithProviders(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
      {
        language: 'nl',
        emonId: SIGNATURE,
        gas: { ...DEFAULT_GAS_SETTINGS, profile: { ev: true } },
      },
    );
    await screen.findByText('Woningprofiel');
    // Charge power and distance for the EV; no battery capacity without a battery.
    expect(document.querySelectorAll('ion-input')).toHaveLength(2);
  });
});
