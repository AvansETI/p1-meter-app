import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonPopover,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { formatDynamicPart } from '@p1/shared';
import { checkmark, chevronDown } from 'ionicons/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../session/context';
import { useSettings } from '../settings/context';
import EmonIdForm from './EmonIdForm';

/**
 * Header selector for the active EMON (#103). Only shown from two EMONs on: with one EMON
 * nothing about choosing is visible. Below the split-pane breakpoint it is hidden (it overlapped
 * the title and logo); on a phone the EMON is chosen in Settings.
 */
export default function EmonSelector() {
  const { t } = useTranslation();
  const { emons, activeEmon } = useSettings();
  const { switchTo } = useSession();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  if (emons.length < 2) return null;

  const defaultName = t('settings.nameDefault');
  const activeName = emons.find((emon) => emon.id === activeEmon)?.name || defaultName;

  return (
    <IonButtons slot="end" className="emon-selector">
      <IonButton
        id="emon-selector"
        onClick={() => setOpen(true)}
        aria-label={t('selector.label', { name: activeName })}
      >
        {activeName}
        <IonIcon icon={chevronDown} slot="end" aria-hidden="true" />
      </IonButton>
      <IonPopover
        trigger="emon-selector"
        isOpen={open}
        onDidDismiss={() => setOpen(false)}
        dismissOnSelect
      >
        <IonContent>
          <IonList>
            {emons.map((emon) => {
              const name = emon.name || defaultName;
              const isActive = emon.id === activeEmon;
              return (
                <IonItem
                  key={emon.id}
                  button
                  detail={false}
                  aria-label={isActive ? undefined : t('settings.switchTo', { name })}
                  onClick={() => {
                    setOpen(false);
                    if (!isActive) void switchTo(emon.id);
                  }}
                >
                  <IonLabel>
                    <h3>{name}</h3>
                    <p>{formatDynamicPart(emon.id)}</p>
                  </IonLabel>
                  {isActive && (
                    <IonIcon icon={checkmark} slot="end" aria-label={t('settings.active')} />
                  )}
                </IonItem>
              );
            })}
            <IonItem
              button
              detail={false}
              aria-label={t('settings.add')}
              onClick={() => {
                setOpen(false);
                setAdding(true);
              }}
            >
              <IonLabel color="primary">{t('settings.add')}</IonLabel>
            </IonItem>
          </IonList>
        </IonContent>
      </IonPopover>
      <IonModal isOpen={adding} onDidDismiss={() => setAdding(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>{t('settings.addTitle')}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setAdding(false)}>{t('common.close')}</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <EmonIdForm mode="add" onDone={() => setAdding(false)} />
        </IonContent>
      </IonModal>
    </IonButtons>
  );
}
