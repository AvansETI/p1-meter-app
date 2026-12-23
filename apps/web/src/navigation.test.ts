import { describe, expect, it } from 'vitest';
import { analysisEntries, navItems } from './navigation';

const tabs = (...args: Parameters<typeof navItems>) => navItems(...args).map((i) => i.tab);

describe('navigation', () => {
  it('shows one Analyse tab while the switch is on, the Gas tab is gone', () => {
    expect(tabs(true)).toEqual(['live', 'history', 'analysis', 'settings']);
    expect(tabs(false)).toEqual(['live', 'history', 'settings']);
    expect(tabs(true)).not.toContain('gas');
  });

  it('puts About in the desktop side menu only (#82)', () => {
    expect(tabs(false, true)).toEqual(['live', 'history', 'settings', 'about']);
  });

  it('lists Gas under Analyse only for households with gas', () => {
    expect(analysisEntries(true).map((e) => e.id)).toEqual([
      'profile',
      'electricity',
      'battery',
      'solar',
      'gas',
    ]);
    expect(analysisEntries(false).map((e) => e.id)).toEqual([
      'profile',
      'electricity',
      'battery',
      'solar',
    ]);
  });
});
