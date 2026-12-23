import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonInput,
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
  HOT_WATERS,
  RESIDENTS,
  type HouseholdProfile,
} from '@p1/shared';
import { useTranslation } from 'react-i18next';
import LocationFields from '../gas/LocationFields';
import { useGasSaveFailed } from '../gas/sync';
import { useSettings } from '../settings/context';

/** Select value for "unknown"; IonSelect cannot hold undefined. */
const UNKNOWN = '';

/** Analyse → Profile (docs/design/2026-12-11-electricity-analysis.md §4): the household facts. */
export default function ProfilePage() {
  const { t } = useTranslation();
  const { settings, activeEmon, setGas, setProfileDetails } = useSettings();
  const { gas } = settings;
  const saveFailed = useGasSaveFailed();

  const updateProfile = (patch: Partial<HouseholdProfile>) => {
    const profile = Object.fromEntries(
      Object.entries({ ...gas.profile, ...patch }).filter(([, v]) => v !== undefined),
    ) as HouseholdProfile;
    setGas({ profile });
  };

  const details = settings.emons.find((emon) => emon.id === activeEmon)?.details ?? {};
  const profile = gas.profile;

  /** Details follow their flag (§4.2): a detail means "yes"; "no" or "unknown" clears them. */
  const setFlag = (flag: 'ev' | 'battery', value: boolean | undefined) => {
    updateProfile({ [flag]: value });
    if (value !== true && activeEmon) {
      if (flag === 'ev') {
        setProfileDetails(activeEmon, { ...details, evKw: undefined, evKm: undefined });
      }
      if (flag === 'battery') setProfileDetails(activeEmon, { ...details, batteryKwh: undefined });
    }
  };
  const setDetail = (flag: 'ev' | 'battery', key: 'evKw' | 'evKm' | 'batteryKwh', text: string) => {
    if (!activeEmon) return;
    const value = Number(text.replace(',', '.'));
    const next = text.trim() === '' || !Number.isFinite(value) ? undefined : value;
    setProfileDetails(activeEmon, { ...details, [key]: next });
    if (next !== undefined && profile[flag] !== true) updateProfile({ [flag]: true });
  };
  const flagSelect = (flag: 'ev' | 'battery') => (
    <IonItem>
      <IonSelect
        label={t(`profile.${flag}`)}
        interface="popover"
        value={profile[flag] === undefined ? UNKNOWN : String(profile[flag])}
        onIonChange={(e) => {
          const value = e.detail.value as string;
          setFlag(flag, value === UNKNOWN ? undefined : value === 'true');
        }}
      >
        <IonSelectOption value={UNKNOWN}>{t('gas.unknown')}</IonSelectOption>
        <IonSelectOption value="true">{t('profile.yes')}</IonSelectOption>
        <IonSelectOption value="false">{t('profile.no')}</IonSelectOption>
      </IonSelect>
    </IonItem>
  );
  const detailInput = (
    flag: 'ev' | 'battery',
    key: 'evKw' | 'evKm' | 'batteryKwh',
    label: string,
    unit: string,
  ) => (
    <IonItem>
      <IonInput
        label={label}
        type="number"
        inputmode="decimal"
        min={0}
        className="profile-detail-input"
        placeholder={t('profile.optional')}
        value={details[key] ?? ''}
        onIonChange={(e) => setDetail(flag, key, String(e.detail.value ?? ''))}
      >
        <span slot="end">{unit}</span>
      </IonInput>
    </IonItem>
  );

  const select = <T extends string>(
    field: 'type' | 'area' | 'period' | 'residents' | 'heating' | 'hotWater',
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
          {select('hotWater', HOT_WATERS, (v) => t(`gas.hotWater.${v}`))}
          {flagSelect('ev')}
          {profile.ev === true && (
            <>
              {detailInput('ev', 'evKw', t('profile.evKw'), 'kW')}
              {detailInput('ev', 'evKm', t('profile.evKm'), 'km')}
            </>
          )}
          {flagSelect('battery')}
          {profile.battery === true &&
            detailInput('battery', 'batteryKwh', t('profile.batteryKwh'), 'kWh')}
          <IonItem lines="none">
            <IonLabel className="ion-text-wrap">
              <p>{t('gas.profileHelp')}</p>
            </IonLabel>
          </IonItem>
        </IonList>

        <IonList inset>
          <IonListHeader>{t('gas.location')}</IonListHeader>
          <LocationFields />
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
