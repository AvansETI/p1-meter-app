import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAS_SETTINGS,
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  loadSettings,
  saveSettings,
} from './storage';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('settings storage', () => {
  it('round-trips settings', () => {
    const storage = memoryStorage();
    const settings = {
      version: 2 as const,
      emons: [{ id: 'X', name: 'Home' }],
      activeEmon: 'X',
      theme: 'dark' as const,
      language: 'en' as const,
      festive: false,
      gas: { ...DEFAULT_GAS_SETTINGS, postcode: '35', profile: { type: 'terraced' as const } },
      analysis: { enabled: false },
    };
    saveSettings(settings, storage);
    expect(loadSettings(storage)).toEqual(settings);
  });

  it.each(['not json', '{"version":3}', '[]'])('falls back to defaults for %j', (raw) => {
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }))).toEqual(DEFAULT_SETTINGS);
  });

  it('repairs an unknown theme', () => {
    const raw = JSON.stringify({ version: 1, emonId: 'X', theme: 'neon' });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }))).toEqual({
      version: 2,
      emons: [{ id: 'X' }],
      activeEmon: 'X',
      theme: 'system',
      language: 'system',
      festive: true,
      gas: DEFAULT_GAS_SETTINGS,
      analysis: { enabled: true },
    });
  });

  it.each([false, true])('takes the old gas.enabled=%s over as analysis.enabled', (enabled) => {
    const raw = JSON.stringify({
      version: 2,
      emons: [{ id: 'X' }],
      activeEmon: 'X',
      gas: { enabled, base: 17 },
    });
    const storage = memoryStorage({ [SETTINGS_KEY]: raw });
    const loaded = loadSettings(storage);
    expect(loaded.analysis).toEqual({ enabled });
    expect(loaded.gas.base).toBe(17);
    // The old key is gone after the next write.
    saveSettings(loaded, storage);
    const written = JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}') as { gas: object };
    expect(written.gas).not.toHaveProperty('enabled');
  });

  it('keeps profile details per EMON and repairs invalid ones', () => {
    const raw = JSON.stringify({
      version: 2,
      emons: [{ id: 'X', details: { evKw: 11, evKm: -5, batteryKwh: 'big' } }, { id: 'Y' }],
      activeEmon: 'X',
      gas: { profile: { ev: true, hotWater: 'nothing', battery: 'maybe' } },
    });
    const loaded = loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }));
    expect(loaded.emons[0]?.details).toEqual({ evKw: 11 });
    expect(loaded.emons[1]?.details).toBeUndefined();
    // An invalid profile falls back as a whole, like the other gas settings.
    expect(loaded.gas.profile).toEqual({});
  });

  it('turns the old heat pump flag into the heating choice', () => {
    const load = (profile: object) =>
      loadSettings(
        memoryStorage({
          [SETTINGS_KEY]: JSON.stringify({ version: 2, emons: [], gas: { profile } }),
        }),
      ).gas.profile;
    expect(load({ heatPump: true })).toEqual({ heating: 'heatpump' });
    expect(load({ heatPump: true, heating: 'boiler' })).toEqual({ heating: 'heatpump' });
    expect(load({ heatPump: true, heating: 'hybrid' })).toEqual({ heating: 'hybrid' });
    expect(load({ heatPump: false, heating: 'boiler', type: 'terraced' })).toEqual({
      heating: 'boiler',
      type: 'terraced',
    });
  });

  it('prefers an existing analysis.enabled over the old key', () => {
    const raw = JSON.stringify({
      version: 2,
      gas: { enabled: false },
      analysis: { enabled: true },
    });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw })).analysis.enabled).toBe(true);
  });

  it('repairs invalid gas settings field by field', () => {
    const raw = JSON.stringify({
      version: 1,
      theme: 'dark',
      gas: {
        postcode: '0x',
        base: 30,
        method: 'weighted',
        profile: { type: 'castle' },
        share: true,
      },
    });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw })).gas).toEqual({
      ...DEFAULT_GAS_SETTINGS,
      share: true,
    });
  });

  it('loads settings from before the language setting as "system"', () => {
    const raw = JSON.stringify({ version: 1, emonId: 'X', theme: 'dark' });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw })).language).toBe('system');
  });

  it('repairs an unknown language', () => {
    const raw = JSON.stringify({ version: 1, theme: 'dark', language: 'de' });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw })).language).toBe('system');
  });

  it('loads settings from before the festive setting as on', () => {
    const raw = JSON.stringify({ version: 1, theme: 'dark', festive: 'yes' });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw })).festive).toBe(true);
    const old = JSON.stringify({ version: 1, theme: 'dark' });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: old })).festive).toBe(true);
  });

  it('migrates v1 to v2 and keeps the other settings', () => {
    const raw = JSON.stringify({
      version: 1,
      emonId: 'X',
      theme: 'dark',
      tariffHintOff: true,
      gasSyncedFor: 'X',
      gasDirty: true,
    });
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }))).toEqual({
      ...DEFAULT_SETTINGS,
      emons: [{ id: 'X' }],
      activeEmon: 'X',
      theme: 'dark',
      tariffHintOff: true,
      gasSyncedFor: 'X',
      gasDirty: true,
    });
  });

  it('migrates v1 without an emonId to an empty list', () => {
    const raw = JSON.stringify({ version: 1, theme: 'dark' });
    const loaded = loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }));
    expect(loaded.emons).toEqual([]);
    expect(loaded.activeEmon).toBeUndefined();
  });

  it('falls back to defaults for an invalid emon list item shape', () => {
    const raw = JSON.stringify({ version: 2, emons: 'X', activeEmon: 'X' });
    const loaded = loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }));
    expect(loaded.emons).toEqual([]);
    expect(loaded.activeEmon).toBeUndefined();
  });

  it('dedupes, caps at 10 and repairs a dangling active EMON', () => {
    const emons = Array.from({ length: 12 }, (_, i) => ({ id: `E${i}` }));
    const raw = JSON.stringify({
      version: 2,
      emons: [{ id: 'E0' }, ...emons],
      activeEmon: 'gone',
    });
    const loaded = loadSettings(memoryStorage({ [SETTINGS_KEY]: raw }));
    expect(loaded.emons).toHaveLength(10);
    expect(loaded.activeEmon).toBe('E0');
  });

  it('does not persist the derived emonId', () => {
    const storage = memoryStorage();
    saveSettings({ ...DEFAULT_SETTINGS, emonId: 'X' }, storage);
    const stored: unknown = JSON.parse(storage.getItem(SETTINGS_KEY)!);
    expect(stored).not.toHaveProperty('emonId');
    expect(stored).toMatchObject({ emons: [{ id: 'X' }], activeEmon: 'X' });
  });

  it('survives storage that throws', () => {
    const broken = memoryStorage();
    broken.getItem = () => {
      throw new Error('blocked');
    };
    broken.setItem = () => {
      throw new Error('blocked');
    };
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, broken)).not.toThrow();
  });
});
