import { IonButton, IonIcon, IonList } from '@ionic/react';
import { installedKwp, type SolarSettingsResponse, type YieldSource } from '@p1/shared';
import { chevronDown, chevronForward } from 'ionicons/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../api/unwrap';
import BatteryForm from '../battery/BatteryForm';
import { InfoLabel } from '../battery/InfoButton';
import { formatEuro } from '../format';
import { PostcodeField } from '../gas/LocationFields';
import { stationOf } from '../gas/station';
import { useSettings } from '../settings/context';
import { draftKwp, SOLAR_FIELDS, solarDraftOf, solarSettingsOf, type SolarField } from './draft';
import { useSaveSolarSettings } from './queries';

type Message = 'saved' | 'invalid' | 'conflict' | 'rate' | 'failed';

/** The solar settings, with the optional battery in the same form as the battery page. */
export default function SettingsCard({
  emonId,
  stored,
}: {
  emonId: string | undefined;
  stored: SolarSettingsResponse;
}) {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { station, located } = stationOf(settings.gas);
  const save = useSaveSolarSettings(emonId);
  // A new version from the server (after a save or a conflict) restarts the form.
  const [version, setVersion] = useState(stored.version);
  const [draft, setDraft] = useState(() => solarDraftOf(stored.settings));
  // Open until the settings have been saved once; collapsed again after every save.
  const [open, setOpen] = useState(stored.settings === null);
  const [message, setMessage] = useState<Message>();
  if (version !== stored.version) {
    setVersion(stored.version);
    setDraft(solarDraftOf(stored.settings));
  }
  const change = (next: typeof draft) => {
    setDraft(next);
    setMessage(undefined);
  };

  const submit = () => {
    const parsed = solarSettingsOf(draft);
    if (!parsed) return setMessage('invalid');
    save.mutate(
      { settings: parsed, version: stored.version },
      {
        onSuccess: () => {
          setMessage('saved');
          setOpen(false);
        },
        onError: (error) => {
          const code = error instanceof ApiError ? error.code : undefined;
          setMessage(
            code === 'conflict' ? 'conflict' : code === 'rate_limited' ? 'rate' : 'failed',
          );
        },
      },
    );
  };

  const field = (f: SolarField) => (
    <InfoLabel key={f} label={t(`solar.settings.${f}`)} info={t(`solar.info.${f}`)}>
      <input
        type="text"
        inputMode="decimal"
        value={draft.fields[f]}
        onChange={(e) => change({ ...draft, fields: { ...draft.fields, [f]: e.target.value } })}
      />
    </InfoLabel>
  );

  const current = stored.settings;
  const kwp = draftKwp(draft);
  return (
    <section>
      <h2 className="live__heading">
        <button
          type="button"
          className="battery-toggle"
          aria-expanded={open}
          aria-label={`${t('solar.settings.title')}: ${t(
            open ? 'solar.settings.collapse' : 'solar.settings.expand',
          )}`}
          onClick={() => setOpen((v) => !v)}
        >
          <IonIcon aria-hidden="true" icon={open ? chevronDown : chevronForward} />
          {t('solar.settings.title')}
        </button>
      </h2>
      {!open && current && (
        <p className="history-hint">
          {t('solar.settings.summary', {
            panels: current.panels,
            kwp: installedKwp(current).toLocaleString('nl-NL', { maximumFractionDigits: 2 }),
            direction: current.azimuthDegrees,
            tilt: current.tiltDegrees,
            price: formatEuro(current.priceEur),
          })}
        </p>
      )}
      {!open && message === 'saved' && (
        <p role="status" className="history-hint">
          {t('solar.settings.saved')}
        </p>
      )}
      {open && (
        <>
          <div className="battery-form">
            {SOLAR_FIELDS.map(field)}
            {kwp !== null && (
              <p className="history-hint">
                {t('solar.settings.totalKwp', {
                  kwp: kwp.toLocaleString('nl-NL', { maximumFractionDigits: 2 }),
                })}
              </p>
            )}
            <InfoLabel label={t('solar.settings.yieldTitle')} info={t('solar.info.yield')}>
              <select
                value={draft.yieldSource}
                onChange={(e) => change({ ...draft, yieldSource: e.target.value as YieldSource })}
              >
                {(['station', 'standard'] as const).map((source) => (
                  <option key={source} value={source}>
                    {t(`solar.settings.yield.${source}`)}
                  </option>
                ))}
              </select>
            </InfoLabel>
            {draft.yieldSource === 'station' &&
              (located ? (
                <p className="history-hint">
                  {t('solar.settings.stationInUse', { station: station.name })}
                </p>
              ) : (
                <>
                  <p className="history-hint">{t('solar.settings.locationHint')}</p>
                  <IonList inset>
                    <PostcodeField />
                  </IonList>
                </>
              ))}
            <label className="battery-check">
              <input
                type="checkbox"
                checked={draft.withBattery}
                onChange={(e) => change({ ...draft, withBattery: e.target.checked })}
              />
              <span>{t('solar.settings.addBattery')}</span>
            </label>
            {draft.withBattery && (
              <>
                <h3 className="battery-subheading">{t('solar.settings.batteryTitle')}</h3>
                <BatteryForm
                  draft={draft.battery}
                  onChange={(f, value) =>
                    change({ ...draft, battery: { ...draft.battery, [f]: value } })
                  }
                />
              </>
            )}
          </div>
          <IonButton size="small" disabled={save.isPending} onClick={submit}>
            {t('solar.settings.save')}
          </IonButton>
          {message && (
            <p role="status" className={message === 'saved' ? 'history-hint' : 'live__error'}>
              {t(`solar.settings.${message === 'rate' ? 'rateLimited' : message}`)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
