import { screen } from '@testing-library/react';
import { SIGNATURE } from '../test/fixtures';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import ProfilePage from './ProfilePage';
import { PAGE_LOAD } from '../test/timing';

describe('ProfilePage', () => {
  it('holds the household profile and the sharing switch', async () => {
    renderWithProviders(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
      { language: 'nl' },
    );
    expect(await screen.findByText('Woningprofiel anoniem delen', {}, PAGE_LOAD)).toBeTruthy();
    for (const title of [
      'Huishouden',
      'Zonnepanelen',
      'Verwarming',
      'Elektrische auto',
      'Thuisbatterij',
    ]) {
      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    }
  });

  it('shows the details of a flag only when it is yes', async () => {
    renderWithProviders(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
      { language: 'nl', emonId: SIGNATURE },
      { profile: { ev: true } },
    );
    await screen.findByText('Huishouden', {}, PAGE_LOAD);
    // Charge power, distance and home charging for the EV and the postcode; nothing for solar or battery.
    expect(document.querySelectorAll('ion-input')).toHaveLength(4);
  });

  it('holds the postcode field under its own heading', async () => {
    renderWithProviders(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
      { language: 'nl', emonId: SIGNATURE },
    );
    await screen.findByText('Locatie', {}, PAGE_LOAD);
    // Only the postcode: no EV or battery details without those flags.
    expect(document.querySelectorAll('ion-input')).toHaveLength(1);
  });

  it('shows the home charging estimate from the distance, and the solar and battery fields when on', async () => {
    renderWithProviders(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
      { language: 'nl', emonId: SIGNATURE },
      { profile: { ev: true, solar: true, battery: true }, details: { evKm: 10000 } },
    );
    expect(await screen.findByText(/Geschat op 1900 kWh per jaar/, {}, PAGE_LOAD)).toBeTruthy();
    // EV 3, solar 3, battery 2 and the postcode.
    expect(document.querySelectorAll('ion-input')).toHaveLength(9);
  });
});
