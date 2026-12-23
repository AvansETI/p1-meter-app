import { IonInput, IonItem } from '@ionic/react';
import { postcodeRegion } from '@p1/shared';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../settings/context';
import { useSyncedText } from '../settings/useSyncedText';

/**
 * The first two digits of the postcode: they select the nearest KNMI station, for the gas and
 * the solar analysis. Stored per EMON with the gas settings (docs/design/2026-12-23-solar-panels.md §3a).
 */
export default function PostcodeField() {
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
        inputmode="numeric"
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
