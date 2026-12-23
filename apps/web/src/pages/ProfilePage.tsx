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
import { homeCharging, kwpOf } from '../profile/details';
import { useSettings } from '../settings/context';
import type { ProfileDetails } from '../settings/storage';

type EvType = NonNullable<ProfileDetails['evType']>;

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

  type Flag = 'solar' | 'ev' | 'battery';
  type NumberKey = {
    [K in keyof ProfileDetails]-?: NonNullable<ProfileDetails[K]> extends number ? K : never;
  }[keyof ProfileDetails];
  /** Details that belong to a block; switching the block off clears all of them (design §1). */
  const BLOCK_DETAILS: Record<Flag, (keyof ProfileDetails)[]> = {
    solar: ['solarPanels', 'solarWp', 'solarKwp'],
    ev: ['evType', 'evKw', 'evKm', 'evHomeKwh'],
    battery: ['batteryKwh', 'batteryKw'],
  };
  const setBlock = (flag: Flag, on: boolean) => {
    updateProfile({ [flag]: on });
    if (!on && activeEmon) {
      const cleared = { ...details };
      for (const key of BLOCK_DETAILS[flag]) delete cleared[key];
      setProfileDetails(activeEmon, cleared);
    }
  };
  const patchDetails = (patch: Partial<ProfileDetails>) => {
    if (activeEmon) setProfileDetails(activeEmon, { ...details, ...patch });
  };
  const toNumber = (text: string) => {
    const value = Number(text.replace(',', '.'));
    return text.trim() === '' || !Number.isFinite(value) ? undefined : value;
  };
  const setDetail = (key: NumberKey, text: string) => {
    const value = toNumber(text);
    if (key === 'solarPanels' || key === 'solarWp') {
      const panels = key === 'solarPanels' ? value : details.solarPanels;
      const wp = key === 'solarWp' ? value : details.solarWp;
      patchDetails({ [key]: value, solarKwp: kwpOf(panels, wp) ?? details.solarKwp });
    } else if (key === 'solarKwp') {
      patchDetails({ solarKwp: value, solarPanels: undefined, solarWp: undefined });
    } else {
      patchDetails({ [key]: value });
    }
  };
  const blockSwitch = (flag: Flag) => (
    <IonItem>
      <IonToggle
        checked={profile[flag] === true}
        onIonChange={(e) => setBlock(flag, e.detail.checked)}
      >
        <IonLabel className="ion-text-wrap">{t(`profile.block.${flag}`)}</IonLabel>
      </IonToggle>
    </IonItem>
  );
  const numberInput = (key: NumberKey, label: string, unit: string, placeholder?: string) => (
    <IonItem>
      <IonInput
        label={label}
        type="number"
        inputmode="decimal"
        min={0}
        className="profile-detail-input"
        placeholder={placeholder ?? t('profile.optional')}
        value={details[key] ?? ''}
        onIonChange={(e) => setDetail(key, String(e.detail.value ?? ''))}
      >
        <span slot="end">{unit}</span>
      </IonInput>
    </IonItem>
  );
  const charging = homeCharging(profile, details);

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
          <IonListHeader>{t('profile.household')}</IonListHeader>
          {select('type', DWELLING_TYPES, (v) => t(`gas.type.${v}`))}
          {select('area', FLOOR_AREAS, (v) => t(`gas.area.${v}`))}
          {select('period', BUILD_PERIODS, (v) => t(`gas.period.${v}`))}
          {select('residents', RESIDENTS, (v) => t(`gas.residents.${v}`))}
          <IonItem lines="none">
            <IonLabel className="ion-text-wrap">
              <p>{t('gas.profileHelp')}</p>
            </IonLabel>
          </IonItem>
        </IonList>

        <IonList inset>
          <IonListHeader>{t('profile.solarTitle')}</IonListHeader>
          {blockSwitch('solar')}
          {profile.solar === true && (
            <>
              {numberInput('solarPanels', t('profile.solarPanels'), '')}
              {numberInput('solarWp', t('profile.solarWp'), 'Wp')}
              {numberInput('solarKwp', t('profile.solarKwp'), 'kWp')}
            </>
          )}
        </IonList>

        <IonList inset>
          <IonListHeader>{t('profile.heatingTitle')}</IonListHeader>
          {select('heating', HEATINGS, (v) => t(`gas.heating.${v}`))}
          {select('hotWater', HOT_WATERS, (v) => t(`gas.hotWater.${v}`))}
        </IonList>

        <IonList inset>
          <IonListHeader>{t('profile.evTitle')}</IonListHeader>
          {blockSwitch('ev')}
          {profile.ev === true && (
            <>
              <IonItem>
                <IonSelect
                  label={t('profile.evType')}
                  interface="popover"
                  value={details.evType ?? UNKNOWN}
                  onIonChange={(e) => {
                    const value = e.detail.value as string;
                    patchDetails({ evType: value === UNKNOWN ? undefined : (value as EvType) });
                  }}
                >
                  <IonSelectOption value={UNKNOWN}>{t('gas.unknown')}</IonSelectOption>
                  <IonSelectOption value="hybrid">{t('profile.evHybrid')}</IonSelectOption>
                  <IonSelectOption value="electric">{t('profile.evElectric')}</IonSelectOption>
                </IonSelect>
              </IonItem>
              {numberInput('evKw', t('profile.evKw'), 'kW')}
              {numberInput('evKm', t('profile.evKm'), 'km')}
              {numberInput(
                'evHomeKwh',
                t('profile.evHomeKwh'),
                'kWh',
                charging?.estimated ? String(charging.kwh) : undefined,
              )}
              {charging && (
                <IonItem lines="none">
                  <IonLabel className="ion-text-wrap">
                    <p>
                      {t(charging.estimated ? 'profile.homeEstimated' : 'profile.homeEntered', {
                        kwh: charging.kwh,
                      })}
                    </p>
                  </IonLabel>
                </IonItem>
              )}
            </>
          )}
        </IonList>

        <IonList inset>
          <IonListHeader>{t('profile.batteryTitle')}</IonListHeader>
          {blockSwitch('battery')}
          {profile.battery === true && (
            <>
              {numberInput('batteryKwh', t('profile.batteryKwh'), 'kWh')}
              {numberInput('batteryKw', t('profile.batteryKw'), 'kW')}
            </>
          )}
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
