import {
  IonApp,
  IonIcon,
  IonLabel,
  IonRouterOutlet,
  IonSplitPane,
  IonTabBar,
  IonTabButton,
  IonTabs,
} from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Navigate, Route } from 'react-router-dom';
import { AdminProvider } from './admin/AdminProvider';
import AdminPage from './admin/AdminPage';
import SideMenu from './components/SideMenu';
import { useGasWarmup } from './gas/queries';
import { HouseholdProvider } from './household/HouseholdProvider';
import { useHousehold } from './household/context';
import { navItems } from './navigation';
import AboutPage from './pages/AboutPage';
import BatteryPage from './pages/BatteryPage';
import SolarPage from './pages/SolarPage';
import ElectricityPage from './pages/ElectricityPage';
import GasPage from './pages/GasPage';
import AnalysisPage from './pages/AnalysisPage';
import GasSettingsPage from './pages/GasSettingsPage';
import HistoryPage from './pages/HistoryPage';
import LivePage from './pages/LivePage';
import LogsPage from './pages/LogsPage';
import ProfilePage from './pages/ProfilePage';
import SettingsPage from './pages/SettingsPage';
import TariffsPage from './pages/TariffsPage';
import WelcomePage from './pages/WelcomePage';
import AppUpdate from './pwa/AppUpdate';
import { useSession } from './session/context';
import { SessionProvider } from './session/SessionProvider';
import { useSettings } from './settings/context';
import { SettingsProvider } from './settings/SettingsProvider';
import { useThemeClass } from './theme/theme';

/** Tabs on mobile, side menu from "lg" (992 px); one route tree for both layouts. */
function MainLayout() {
  const { t } = useTranslation();
  const { state } = useSession();
  const { settings } = useSettings();
  const hasGas = state.status === 'ready' && state.capabilities.hasGas;
  const hasLogs = state.status === 'ready' && state.capabilities.hasLogs;
  const ready = state.status === 'ready';
  const showAnalysis = settings.analysis.enabled;
  const showGas = hasGas && showAnalysis;
  const { gas, profile, loaded } = useHousehold();
  useGasWarmup(settings.emonId, gas, profile, showGas && loaded);
  return (
    <IonSplitPane contentId="main" when="lg">
      <SideMenu showAnalysis={showAnalysis} hasGas={hasGas} hasLogs={hasLogs} />
      <div className="ion-page" id="main">
        <IonTabs>
          <IonRouterOutlet>
            <Route path="/live" element={<LivePage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/tariffs" element={<TariffsPage />} />
            {/* Old addresses. */}
            <Route path="/gas" element={<Navigate to="/analysis/gas" replace />} />
            <Route path="/settings/gas" element={<Navigate to="/analysis/profile" replace />} />
            {/* Switch off: no Analyse at all. Before the session is known pages stay put. */}
            <Route
              path="/analysis"
              element={showAnalysis ? <AnalysisPage /> : <Navigate to="/live" replace />}
            />
            <Route
              path="/analysis/profile"
              element={showAnalysis ? <ProfilePage /> : <Navigate to="/live" replace />}
            />
            <Route
              path="/analysis/electricity"
              element={showAnalysis ? <ElectricityPage /> : <Navigate to="/live" replace />}
            />
            <Route
              path="/analysis/battery"
              element={showAnalysis ? <BatteryPage /> : <Navigate to="/live" replace />}
            />
            <Route
              path="/analysis/solar"
              element={showAnalysis ? <SolarPage /> : <Navigate to="/live" replace />}
            />
            <Route
              path="/analysis/gas"
              element={
                !showAnalysis ? (
                  <Navigate to="/live" replace />
                ) : ready && !hasGas ? (
                  <Navigate to="/analysis" replace />
                ) : (
                  <GasPage />
                )
              }
            />
            <Route
              path="/analysis/gas/settings"
              element={
                !showAnalysis ? (
                  <Navigate to="/live" replace />
                ) : ready && !hasGas ? (
                  <Navigate to="/analysis" replace />
                ) : (
                  <GasSettingsPage />
                )
              }
            />
            <Route
              path="/logs"
              element={
                state.status === 'ready' && !hasLogs ? (
                  <Navigate to="/live" replace />
                ) : (
                  <LogsPage />
                )
              }
            />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<Navigate to="/live" replace />} />
          </IonRouterOutlet>
          <IonTabBar slot="bottom" className="app-tab-bar">
            {navItems(showAnalysis, false, hasLogs).map((item) => (
              <IonTabButton key={item.tab} tab={item.tab} href={item.path}>
                <IonIcon aria-hidden="true" icon={item.icon} />
                <IonLabel>{t(item.labelKey)}</IonLabel>
              </IonTabButton>
            ))}
          </IonTabBar>
        </IonTabs>
      </div>
    </IonSplitPane>
  );
}

/** Without a stored EMON ID only the welcome screen is reachable. */
function WelcomeLayout() {
  return (
    <IonRouterOutlet>
      <Route path="/welcome" element={<WelcomePage />} />
      <Route path="*" element={<Navigate to="/welcome" replace />} />
    </IonRouterOutlet>
  );
}

function Shell() {
  const { settings } = useSettings();
  useThemeClass(settings.theme);
  return (
    <IonApp>
      <IonReactRouter>{settings.emonId ? <MainLayout /> : <WelcomeLayout />}</IonReactRouter>
      <AppUpdate />
    </IonApp>
  );
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <SessionProvider>
          <HouseholdProvider>
            <AdminProvider>
              <Shell />
            </AdminProvider>
          </HouseholdProvider>
        </SessionProvider>
      </SettingsProvider>
    </QueryClientProvider>
  );
}
