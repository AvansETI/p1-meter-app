import {
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useTranslation } from 'react-i18next';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import FestiveDecoration from '../festive/FestiveDecoration';
import { analysisEntries } from '../navigation';
import { useSession } from '../session/context';

/** Analyse overview (docs/design/2026-12-11-electricity-analysis.md §3.1): the mobile landing page. */
export default function AnalysisPage() {
  const { t } = useTranslation();
  const { state } = useSession();
  const hasGas = state.status === 'ready' && state.capabilities.hasGas;
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('analysis.title')}</IonTitle>
          <EmonSelector />
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent>
        <IonList inset>
          {analysisEntries(hasGas).map((entry) => (
            <IonItem key={entry.id} routerLink={entry.path} detail>
              <IonIcon aria-hidden="true" slot="start" icon={entry.icon} />
              <IonLabel>{t(entry.labelKey)}</IonLabel>
            </IonItem>
          ))}
        </IonList>
      </IonContent>
    </IonPage>
  );
}
