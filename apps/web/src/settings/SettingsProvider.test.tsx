import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { useSettings } from './context';
import { SettingsProvider } from './SettingsProvider';
import { DEFAULT_SETTINGS, SETTINGS_KEY } from './storage';

afterEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('nl');
});

function LanguageProbe() {
  const { t } = useTranslation();
  const { setLanguage } = useSettings();
  return (
    <>
      <p>{t('settings.title')}</p>
      <button onClick={() => setLanguage('en')}>en</button>
      <button onClick={() => setLanguage('system')}>system</button>
    </>
  );
}

describe('SettingsProvider language', () => {
  it('switches the texts and <html lang> without a reload, and stores the choice', async () => {
    render(
      <SettingsProvider initial={DEFAULT_SETTINGS}>
        <LanguageProbe />
      </SettingsProvider>,
    );
    expect(screen.getByText('Instellingen')).toBeInTheDocument();

    act(() => screen.getByText('en').click());
    expect(await screen.findByText('Settings')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toMatchObject({ language: 'en' });

    // "System" follows the (Dutch) device language again.
    act(() => screen.getByText('system').click());
    await waitFor(() => expect(screen.getByText('Instellingen')).toBeInTheDocument());
    expect(document.documentElement.lang).toBe('nl');
  });
});

function EmonProbe() {
  const { settings, emons, activeEmon, addEmon, switchEmon, removeEmon, setEmonName, setEmonId } =
    useSettings();
  return (
    <>
      <p data-testid="state">{JSON.stringify({ emons, activeEmon, emonId: settings.emonId })}</p>
      <button onClick={() => addEmon('A')}>add A</button>
      <button onClick={() => addEmon('B')}>add B</button>
      <button onClick={() => addEmon('C')}>add C</button>
      <button onClick={() => switchEmon('A')}>switch A</button>
      <button onClick={() => removeEmon('A')}>remove A</button>
      <button onClick={() => removeEmon('B')}>remove B</button>
      <button onClick={() => setEmonName('A', 'Home')}>name A</button>
      <button onClick={() => setEmonName('A', undefined)}>unname A</button>
      <button onClick={() => setEmonId('Z')}>set Z</button>
      <button onClick={() => setEmonId(undefined)}>clear</button>
      <button
        onClick={() => {
          for (let i = 0; i < 12; i++) addEmon(`N${i}`);
        }}
      >
        add many
      </button>
    </>
  );
}

describe('SettingsProvider EMON list', () => {
  const click = (name: string) => act(() => screen.getByText(name).click());
  const state = () =>
    JSON.parse(screen.getByTestId('state').textContent ?? '{}') as {
      emons: { id: string; name?: string }[];
      activeEmon?: string;
    };

  function renderProbe() {
    render(
      <SettingsProvider initial={DEFAULT_SETTINGS}>
        <EmonProbe />
      </SettingsProvider>,
    );
  }

  it('adds and activates, and only activates a known id', () => {
    renderProbe();
    click('add A');
    click('add B');
    expect(state()).toEqual({ emons: [{ id: 'A' }, { id: 'B' }], activeEmon: 'B', emonId: 'B' });
    click('add A');
    expect(state()).toMatchObject({ emons: [{ id: 'A' }, { id: 'B' }], activeEmon: 'A' });
  });

  it('stops at 10 entries', () => {
    renderProbe();
    click('add many');
    expect(state().emons).toHaveLength(10);
    expect(state().activeEmon).toBe('N9');
  });

  it('activates the next entry when the active one is removed, and none after the last', () => {
    renderProbe();
    click('add A');
    click('add B');
    click('add C');
    click('switch A');
    click('remove A');
    expect(state()).toMatchObject({ emons: [{ id: 'B' }, { id: 'C' }], activeEmon: 'B' });
    click('remove B');
    click('clear');
    expect(state()).toEqual({ emons: [] });
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toMatchObject({ emons: [] });
  });

  it('sets and clears a name', () => {
    renderProbe();
    click('add A');
    click('name A');
    expect(state().emons).toEqual([{ id: 'A', name: 'Home' }]);
    click('unname A');
    expect(state().emons).toEqual([{ id: 'A' }]);
  });

  it('setEmonId replaces the active id or adds the first one', () => {
    renderProbe();
    click('set Z');
    expect(state()).toMatchObject({ emons: [{ id: 'Z' }], emonId: 'Z' });
    click('add A');
    click('set Z');
    expect(state()).toMatchObject({ emons: [{ id: 'Z' }], emonId: 'Z' });
  });
});
