import { IonInput, IonItem, IonLabel, IonSelect, IonSelectOption } from '@ionic/react';
import { postcodeRegion, STATIONS } from '@p1/shared';
import { useTranslation } from 'react-i18next';
import { stationOf } from './station';
import { useSettings } from '../settings/context';
import { useSyncedText } from '../settings/useSyncedText';

/**
 * The first two digits of the postcode: they select the nearest KNMI station, for the gas and
 * the solar analysis. Stored per EMON with the gas settings (docs/design/2026-12-23-solar-panels.md §3a).
 */
/** Postcode only: for places that need just the region (the solar page). */
export function PostcodeField() {
  const { t } = useTranslation();
  const { settings, setGas } = useSettings();
  const [postcode, setPostcode] = useSyncedText(
    settings.gas.postcode,
    (text) => postcodeRegion(text) ?? undefined,
    (value) => value ?? '',
  );
  return (
    <IonItem>
      <IonInput
        label={t('gas.postcode')}
        labelPlacement="stacked"
        type="text"
        inputmode="numeric"
        pattern="[0-9]{2}"
        maxlength={2}
        placeholder="35"
        value={postcode}
        helperText={t('gas.postcodeHelp')}
        errorText={t('gas.postcodeInvalid')}
        className={
          postcode.length === 2 && !postcodeRegion(postcode) ? 'ion-invalid ion-touched' : ''
        }
        onIonInput={(e) => {
          // Only two digits: anything else is removed while typing.
          const value = String(e.detail.value ?? '')
            .replace(/\D/g, '')
            .slice(0, 2);
          e.target.value = value;
          setPostcode(value);
          const region = value.length === 2 ? postcodeRegion(value) : null;
          if (region || value === '') setGas({ postcode: region ?? undefined });
        }}
      />
    </IonItem>
  );
}

const AUTO = 'auto';

/**
 * Location of the household for the weather: the postcode region picks the nearest KNMI station,
 * or a station is chosen by hand, which then wins (docs/design/2026-12-23-solar-panels.md §3a).
 */
export default function LocationFields() {
  const { t } = useTranslation();
  const { settings, setGas } = useSettings();
  const { gas } = settings;
  const { station, located } = stationOf(gas);
  return (
    <>
      <PostcodeField />
      <IonItem>
        <IonSelect
          label={t('gas.stationLabel')}
          interface="popover"
          value={gas.station ?? AUTO}
          onIonChange={(e) => {
            const value = e.detail.value as string | number;
            setGas({ station: value === AUTO ? undefined : Number(value) });
          }}
        >
          <IonSelectOption value={AUTO}>{t('gas.stationAuto')}</IonSelectOption>
          {[...STATIONS]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((s) => (
              <IonSelectOption key={s.code} value={s.code}>
                {s.name}
              </IonSelectOption>
            ))}
        </IonSelect>
      </IonItem>
      <IonItem lines="none">
        <IonLabel className="ion-text-wrap">
          <p>
            {located
              ? t('gas.stationInUse', { name: station.name })
              : t('gas.stationDefault', { name: station.name })}
          </p>
        </IonLabel>
      </IonItem>
    </>
  );
}
