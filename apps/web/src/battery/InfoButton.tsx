import { IonIcon } from '@ionic/react';
import { informationCircleOutline } from 'ionicons/icons';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** An (i) button that shows or hides the explanation of a setting right below it. */
export function InfoLabel({
  label,
  info,
  children,
}: {
  label: string;
  info: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="battery-field">
      <div className="battery-field__head">
        <label>
          <span>{label}</span>
          {children}
        </label>
        <button
          type="button"
          className="battery-info"
          aria-label={t('battery.info.label', { setting: label })}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <IonIcon aria-hidden="true" icon={informationCircleOutline} />
        </button>
      </div>
      {open && <p className="history-hint battery-field__info">{info}</p>}
    </div>
  );
}
