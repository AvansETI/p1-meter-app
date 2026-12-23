import {
  analyticsOutline,
  barChartOutline,
  batteryHalfOutline,
  documentTextOutline,
  flameOutline,
  personOutline,
  flashOutline,
  informationCircleOutline,
  settingsOutline,
  sunnyOutline,
} from 'ionicons/icons';

/** Top-level destinations, shared by the mobile tab bar and the desktop side menu. */
export const NAV_ITEMS = [
  { tab: 'live', path: '/live', labelKey: 'nav.live', icon: flashOutline },
  { tab: 'history', path: '/history', labelKey: 'nav.history', icon: barChartOutline },
  // Only while the Analyse switch is on (docs/design/2026-12-11-electricity-analysis.md §3).
  {
    tab: 'analysis',
    path: '/analysis',
    labelKey: 'nav.analysis',
    icon: analyticsOutline,
    analysisOnly: true,
  },
  { tab: 'settings', path: '/settings', labelKey: 'nav.settings', icon: settingsOutline },
  // Only for kits with an event log (docs/design/2026-12-08-logs.md §6); on mobile it is
  // reached from Settings.
  {
    tab: 'logs',
    path: '/logs',
    labelKey: 'nav.logs',
    icon: documentTextOutline,
    logsOnly: true,
    desktopOnly: true,
  },
  // The tab bar has no room: on mobile About stays at the bottom of Settings.
  {
    tab: 'about',
    path: '/about',
    labelKey: 'nav.about',
    icon: informationCircleOutline,
    desktopOnly: true,
  },
] as const;

/** Pages under Analyse, listed on its overview and (desktop) under its menu item. */
export const ANALYSIS_ENTRIES = [
  { id: 'profile', path: '/analysis/profile', labelKey: 'analysis.profile', icon: personOutline },
  {
    id: 'electricity',
    path: '/analysis/electricity',
    labelKey: 'analysis.electricity',
    icon: flashOutline,
  },
  {
    id: 'battery',
    path: '/analysis/battery',
    labelKey: 'analysis.battery',
    icon: batteryHalfOutline,
  },
  {
    id: 'solar',
    path: '/analysis/solar',
    labelKey: 'analysis.solar',
    icon: sunnyOutline,
  },
  {
    id: 'gas',
    path: '/analysis/gas',
    labelKey: 'analysis.gas',
    icon: flameOutline,
    gasOnly: true,
  },
] as const;

/** The Analyse entries this household can use (§3.3). */
export function analysisEntries(hasGas: boolean) {
  return ANALYSIS_ENTRIES.filter((entry) => !('gasOnly' in entry) || hasGas);
}

/** The destinations this household can use; `desktop` for the side menu. */
export function navItems(showAnalysis: boolean, desktop = false, hasLogs = false) {
  return NAV_ITEMS.filter(
    (item) =>
      (!('analysisOnly' in item) || showAnalysis) &&
      (!('logsOnly' in item) || hasLogs) &&
      (!('desktopOnly' in item) || desktop),
  );
}
