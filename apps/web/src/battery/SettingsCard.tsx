import { IonButton, IonIcon } from '@ionic/react';
import { usableCapacityKwh, type BatterySettingsResponse } from '@p1/shared';
import { chevronDown, chevronForward } from 'ionicons/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../api/unwrap';
import Busy from './Busy';
import { InfoLabel } from './InfoButton';
import { draftOf, MAIN, SCENARIO, settingsOf, type Field } from './draft';
import { formatEuro } from '../format';
import { useSaveBatterySettings } from './queries';

export default function SettingsCard({
  emonId,
  stored,
}: {
  emonId: string | undefined;
  stored: BatterySettingsResponse;
}) {
  const { t } = useTranslation();
  const save = useSaveBatterySettings(emonId);
  // A new version from the server (after a save or a conflict) restarts the form.
  const [version, setVersion] = useState(stored.version);
  const [draft, setDraft] = useState(() => draftOf(stored.settings));
  // Open until the settings have been saved once; collapsed again after every save.
  const [open, setOpen] = useState(stored.settings === null);
  const [message, setMessage] = useState<'saved' | 'invalid' | 'conflict' | 'rate' | 'failed'>();
  if (version !== stored.version) {
    setVersion(stored.version);
    setDraft(draftOf(stored.settings));
  }

  const submit = () => {
    const settings = settingsOf(draft);
    if (!settings) return setMessage('invalid');
    save.mutate(
      { settings, version: stored.version },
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

  const field = (f: Field) => (
    <InfoLabel key={f} label={t(`battery.settings.${f}`)} info={t(`battery.info.${f}`)}>
      <input
        type="text"
        inputMode="decimal"
        value={draft[f]}
        onChange={(e) => {
          setDraft({ ...draft, [f]: e.target.value });
          setMessage(undefined);
        }}
      />
    </InfoLabel>
  );

  const current = stored.settings;
  return (
    <section>
      <h2 className="live__heading">
        <button
          type="button"
          className="battery-toggle"
          aria-expanded={open}
          aria-label={`${t('battery.settings.title')}: ${t(
            open ? 'battery.settings.collapse' : 'battery.settings.expand',
          )}`}
          onClick={() => setOpen((v) => !v)}
        >
          <IonIcon aria-hidden="true" icon={open ? chevronDown : chevronForward} />
          {t('battery.settings.title')}
        </button>
      </h2>
      {!open && current && (
        <p className="history-hint">
          {t('battery.settings.summary', {
            capacity: current.capacityKwh.toLocaleString('nl-NL'),
            usable: usableCapacityKwh(current).toLocaleString('nl-NL', {
              maximumFractionDigits: 2,
            }),
            price: formatEuro(current.purchaseEur),
          })}
        </p>
      )}
      {!open && message === 'saved' && (
        <p role="status" className="history-hint">
          {t('battery.settings.saved')}
        </p>
      )}
      {open && (
        <>
          <div className="battery-form">
            {MAIN.map(field)}
            <h3 className="battery-subheading">{t('battery.settings.scenarioTitle')}</h3>
            <p className="history-hint">{t('battery.settings.scenarioHint')}</p>
            {SCENARIO.map(field)}
          </div>
          <IonButton size="small" disabled={save.isPending} onClick={submit}>
            {t('battery.settings.save')}
          </IonButton>
          {save.isPending && <Busy message={t('battery.saving')} />}
          {message && (
            <p role="status" className={message === 'saved' ? 'history-hint' : 'live__error'}>
              {t(`battery.settings.${message === 'rate' ? 'rateLimited' : message}`)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
