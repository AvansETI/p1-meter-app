import {
  IonButton,
  IonButtons,
  IonContent,
  IonDatetime,
  IonHeader,
  IonIcon,
  IonModal,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { addDays, formatPlainDate, parsePlainDate, type PlainDate } from '@p1/shared';
import { chevronBack, chevronForward } from 'ionicons/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { periodLabel, today } from '../history/dates';
import { currentDateLocale } from '../i18n/dates';

interface Props {
  /** Selected past day; undefined = today. */
  day: PlainDate | undefined;
  /** First day with data; the previous button and the picker stop here. */
  firstDay: PlainDate | null;
  onSelect: (date: PlainDate | undefined) => void;
}

/** Previous / next day, date picker and "Now" for the Live tab (#119). */
export default function DayNav({ day, firstDay, onSelect }: Props) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  const todayDate = today();
  const shown = day ?? todayDate;
  const atFirst = firstDay ? formatPlainDate(shown) <= formatPlainDate(firstDay) : false;

  return (
    <>
      <div className="history-nav live-nav">
        <IonButton
          fill="clear"
          onClick={() => onSelect(addDays(shown, -1))}
          disabled={atFirst}
          aria-label={t('live.previousDay')}
        >
          <IonIcon icon={chevronBack} slot="icon-only" aria-hidden="true" />
        </IonButton>
        <IonButton fill="clear" className="history-nav__label" onClick={() => setPicking(true)}>
          {periodLabel('day', shown)}
        </IonButton>
        <IonButton
          fill="clear"
          onClick={() => onSelect(addDays(shown, 1))}
          disabled={!day}
          aria-label={t('live.nextDay')}
        >
          <IonIcon icon={chevronForward} slot="icon-only" aria-hidden="true" />
        </IonButton>
        {day && (
          <IonButton size="small" fill="outline" onClick={() => onSelect(undefined)}>
            {t('live.now')}
          </IonButton>
        )}
      </div>
      <IonModal isOpen={picking} onDidDismiss={() => setPicking(false)} className="history-picker">
        <IonHeader>
          <IonToolbar>
            <IonTitle>{t('history.pickDate')}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setPicking(false)}>{t('history.done')}</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <IonDatetime
            presentation="date"
            locale={currentDateLocale()}
            firstDayOfWeek={1}
            value={formatPlainDate(shown)}
            min={firstDay ? formatPlainDate(firstDay) : undefined}
            max={formatPlainDate(todayDate)}
            onIonChange={(event) => {
              const value = event.detail.value;
              const picked = typeof value === 'string' ? parsePlainDate(value.slice(0, 10)) : null;
              if (picked) {
                onSelect(picked);
                setPicking(false);
              }
            }}
          />
        </IonContent>
      </IonModal>
    </>
  );
}
