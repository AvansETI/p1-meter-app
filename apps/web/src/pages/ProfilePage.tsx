import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToggle,
  IonToolbar,
} from '@ionic/react';
import {
  BUILD_PERIODS,
  DWELLING_TYPES,
  FLOOR_AREAS,
  HEATINGS,
  RESIDENTS,
  type GasProfile,
} from '@p1/shared';
import { useTranslation } from 'react-i18next';
import { useGasSaveFailed } from '../gas/sync';
import { useSettings } from '../settings/context';

/** Select value for "unknown"; IonSelect cannot hold undefined. */
const UNKNOWN = '';

/** Analyse → Profile (docs/design/2026-12-11-electricity-analysis.md §4): the household facts. */
export default function ProfilePage() {
  const { t } = useTranslation();
  const { settings, setGas } = useSettings();
  const { gas } = settings;
  const saveFailed = useGasSaveFailed();

  const updateProfile = (patch: Partial<GasProfile>) => {
    const profile = Object.fromEntries(
      Object.entries({ ...gas.profile, ...patch }).filter(([, v]) => v !== undefined),
    ) as GasProfile;
    setGas({ profile });
  };

  const select = <T extends string>(
    field: 'type' | 'area' | 'period' | 'residents' | 'heating',
    values: readonly T[],
    label: (value: T) => string,
  ) => (
    <IonItem>
      <IonSelect
        label={t(`gas.profile.${field}`)}
        interface="popover"
        value={gas.profile[field] ?? UNKNOWN}
        onIonChange={(e) => {
          const value = e.detail.value as string;
          updateProfile({ [field]: value === UNKNOWN ? undefined : value });
        }}
      >
        <IonSelectOption value={UNKNOWN}>{t('gas.unknown')}</IonSelectOption>
        {values.map((v) => (
          <IonSelectOption key={v} value={v}>
            {label(v)}
          </IonSelectOption>
        ))}
      </IonSelect>
    </IonItem>
  );

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/analysis" text={t('analysis.title')} />
          </IonButtons>
          <IonTitle>{t('analysis.profile')}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {saveFailed && (
          <p className="gas-settings__error" role="status">
            {t('gas.saveFailed')}
          </p>
        )}
        <IonList inset>
          <IonListHeader>{t('gas.profileTitle')}</IonListHeader>
          {select('type', DWELLING_TYPES, (v) => t(`gas.type.${v}`))}
          {select('area', FLOOR_AREAS, (v) => t(`gas.area.${v}`))}
          {select('period', BUILD_PERIODS, (v) => t(`gas.period.${v}`))}
          {select('residents', RESIDENTS, (v) => t(`gas.residents.${v}`))}
          <IonItem>
            <IonSelect
              label={t('gas.profile.solar')}
              interface="popover"
              value={gas.profile.solar === undefined ? UNKNOWN : String(gas.profile.solar)}
              onIonChange={(e) => {
                const value = e.detail.value as string;
                updateProfile({ solar: value === UNKNOWN ? undefined : value === 'true' });
              }}
            >
              <IonSelectOption value={UNKNOWN}>{t('gas.unknown')}</IonSelectOption>
              <IonSelectOption value="true">{t('gas.solarYes')}</IonSelectOption>
              <IonSelectOption value="false">{t('gas.solarNo')}</IonSelectOption>
            </IonSelect>
          </IonItem>
          {select('heating', HEATINGS, (v) => t(`gas.heating.${v}`))}
          <IonItem lines="none">
            <IonLabel className="ion-text-wrap">
              <p>{t('gas.profileHelp')}</p>
            </IonLabel>
          </IonItem>
        </IonList>

        <IonList inset>
          <IonListHeader>{t('gas.shareTitle')}</IonListHeader>
          <IonItem>
            <IonToggle checked={gas.share} onIonChange={(e) => setGas({ share: e.detail.checked })}>
              <IonLabel className="ion-text-wrap">{t('gas.share')}</IonLabel>
            </IonToggle>
          </IonItem>
          <IonItem lines="none">
            <IonLabel className="ion-text-wrap">
              <p>{t('gas.shareHelp')}</p>
            </IonLabel>
          </IonItem>
        </IonList>
      </IonContent>
    </IonPage>
  );
}
