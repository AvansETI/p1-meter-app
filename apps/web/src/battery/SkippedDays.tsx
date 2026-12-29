import { IonButton } from '@ionic/react';
import { useTranslation } from 'react-i18next';
import { groupSkipped, type SkippedDay } from './skipped';

/** The days left out of a solar or battery analysis, grouped by reason (#154). */
export function SkippedDays({ days }: { days: SkippedDay[] }) {
  const { t } = useTranslation();
  if (days.length === 0) return null;
  const ranges = groupSkipped(days);
  return (
    <details>
      <summary>{t('battery.skipped', { count: days.length })}</summary>
      <p className="history-hint">{t('battery.skippedHint')}</p>
      <ul>
        {ranges.map((r) => (
          <li key={`${r.from}-${r.reason}`}>
            {r.from === r.to ? r.from : `${r.from} – ${r.to}`}: {t(`battery.reason.${r.reason}`)}
          </li>
        ))}
      </ul>
      {days.some((d) => d.reason === 'no-tariff') && (
        <IonButton fill="outline" size="small" routerLink="/settings/tariffs">
          {t('battery.skippedTariffs')}
        </IonButton>
      )}
    </details>
  );
}
