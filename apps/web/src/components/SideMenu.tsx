import { IonContent, IonIcon, IonItem, IonLabel, IonList, IonMenu } from '@ionic/react';
import { shieldCheckmarkOutline } from 'ionicons/icons';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useAdmin } from '../admin/context';
import { navItems } from '../navigation';
import BrandLogo from './BrandLogo';

/** Desktop navigation; only visible when the split pane is expanded (≥ 992 px). */
export default function SideMenu({
  hasGas,
  hasLogs = false,
}: {
  hasGas: boolean;
  hasLogs?: boolean;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { isAdmin } = useAdmin();

  return (
    <IonMenu contentId="main" type="overlay" swipeGesture={false} className="app-side-menu">
      <IonContent className="ion-padding">
        <BrandLogo className="app-side-menu__logo" />
        <p className="app-side-menu__name">{t('app.shortName')}</p>
        <IonList lines="none">
          {navItems(hasGas, true, hasLogs).map((item) => (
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
                className={pathname.startsWith(item.path) ? 'selected' : undefined}
              >
                <IonIcon aria-hidden="true" slot="start" icon={item.icon} />
                <IonLabel>{t(item.labelKey)}</IonLabel>
              </IonItem>
            </Fragment>
          ))}
        </IonList>
      </IonContent>
    </IonMenu>
  );
}
