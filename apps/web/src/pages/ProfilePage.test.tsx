import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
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
});
