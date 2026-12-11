import { IonApp } from '@ionic/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { AdminProvider } from '../admin/AdminProvider';
import SideMenu from './SideMenu';

function renderMenu(route = '/analysis/electricity') {
  render(
    <AdminProvider>
      <MemoryRouter initialEntries={[route]}>
        <IonApp>
          <SideMenu showAnalysis hasGas={false} />
        </IonApp>
      </MemoryRouter>
    </AdminProvider>,
  );
}

const toggle = () => document.querySelector('ion-menu ion-button') as HTMLElement;

describe('SideMenu Analyse group', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('nl');
  });
  afterEach(() => localStorage.clear());

  it('shows the Analyse entries and collapses and expands them, remembering the choice', async () => {
    renderMenu();
    expect(await screen.findByText('Elektriciteit')).toBeTruthy();

    fireEvent.click(toggle());
    expect(screen.queryByText('Elektriciteit')).toBeNull();
    expect(localStorage.getItem('p1.menu.analysisCollapsed')).toBe('1');
    // Collapsed while inside Analyse: the group item itself shows where you are.
    expect(screen.getByText('Analyse').closest('ion-item')!.classList.contains('selected')).toBe(
      true,
    );

    fireEvent.click(toggle());
    expect(await screen.findByText('Elektriciteit')).toBeTruthy();
  });

  it('starts collapsed when that was remembered', async () => {
    localStorage.setItem('p1.menu.analysisCollapsed', '1');
    renderMenu();
    expect(await screen.findByText('Instellingen')).toBeTruthy();
    expect(screen.queryByText('Elektriciteit')).toBeNull();
  });
});
