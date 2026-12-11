import { IonButton, IonContent, IonIcon, IonItem, IonLabel, IonList, IonMenu } from '@ionic/react';
import { chevronDownOutline, chevronUpOutline, shieldCheckmarkOutline } from 'ionicons/icons';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useAdmin } from '../admin/context';
import { analysisEntries, navItems } from '../navigation';
import BrandLogo from './BrandLogo';

const COLLAPSED_KEY = 'p1.menu.analysisCollapsed';

/** Remembered per device; storage can be unavailable (private window), then it stays open. */
function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Desktop navigation; only visible when the split pane is expanded (≥ 992 px). */
export default function SideMenu({
  showAnalysis,
  hasGas,
  hasLogs = false,
}: {
  showAnalysis: boolean;
  hasGas: boolean;
  hasLogs?: boolean;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { isAdmin } = useAdmin();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // Not remembered; the menu still works.
    }
  };
  const entries = analysisEntries(hasGas);
  const inAnalysis = entries.some((entry) => pathname.startsWith(entry.path));

  return (
    <IonMenu contentId="main" type="overlay" swipeGesture={false} className="app-side-menu">
      <IonContent className="ion-padding">
        <BrandLogo className="app-side-menu__logo" />
        <p className="app-side-menu__name">{t('app.shortName')}</p>
        <IonList lines="none">
          {navItems(showAnalysis, true, hasLogs).map((item) => (
            <Fragment key={item.tab}>
              {isAdmin && item.tab === 'about' && (
                <IonItem
                  routerLink="/admin"
                  routerDirection="root"
                  detail={false}
                  className={pathname.startsWith('/admin') ? 'selected' : undefined}
                >
                  <IonIcon aria-hidden="true" slot="start" icon={shieldCheckmarkOutline} />
                  <IonLabel>{t('admin.menu')}</IonLabel>
                </IonItem>
              )}
              <IonItem
                routerLink={item.path}
                routerDirection="root"
                detail={false}
                className={
                  pathname === item.path ||
                  (item.tab === 'analysis' && collapsed && inAnalysis) ||
                  (item.tab !== 'analysis' && pathname.startsWith(item.path))
                    ? 'selected'
                    : undefined
                }
              >
                <IonIcon aria-hidden="true" slot="start" icon={item.icon} />
                <IonLabel>{t(item.labelKey)}</IonLabel>
                {item.tab === 'analysis' && entries.length > 0 && (
                  <IonButton
                    slot="end"
                    fill="clear"
                    size="small"
                    aria-expanded={!collapsed}
                    aria-label={t(collapsed ? 'nav.expandAnalysis' : 'nav.collapseAnalysis')}
                    onClick={(event) => {
                      // The item is a link: only toggle, do not navigate.
                      event.preventDefault();
                      event.stopPropagation();
                      toggle();
                    }}
                  >
                    <IonIcon
                      aria-hidden="true"
                      slot="icon-only"
                      icon={collapsed ? chevronDownOutline : chevronUpOutline}
                    />
                  </IonButton>
                )}
              </IonItem>
              {item.tab === 'analysis' &&
                !collapsed &&
                entries.map((entry) => (
                  <IonItem
                    key={entry.id}
                    routerLink={entry.path}
                    routerDirection="root"
                    detail={false}
                    className={`app-side-menu__sub${pathname.startsWith(entry.path) ? ' selected' : ''}`}
                  >
                    <IonIcon aria-hidden="true" slot="start" icon={entry.icon} />
                    <IonLabel>{t(entry.labelKey)}</IonLabel>
                  </IonItem>
                ))}
            </Fragment>
          ))}
        </IonList>
      </IonContent>
    </IonMenu>
  );
}
