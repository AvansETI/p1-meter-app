import { IonButton } from '@ionic/react';
import type { BatterySettingsResponse } from '@p1/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../api/unwrap';
import Busy from './Busy';
import { InfoLabel } from './InfoButton';
import { draftOf, MAIN, SCENARIO, settingsOf, type Field } from './draft';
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
        onSuccess: () => setMessage('saved'),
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

  return (
    <section>
      <h2 className="live__heading">{t('battery.settings.title')}</h2>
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
    </section>
  );
}
