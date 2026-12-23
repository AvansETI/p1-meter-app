import { useTranslation } from 'react-i18next';
import { InfoLabel } from './InfoButton';
import { MAIN, SCENARIO, type Field } from './draft';

/**
 * The battery's inputs with their (i) explanations: the same form on the battery page and in the
 * solar settings (docs/design/2026-12-23-solar-panels.md §3).
 */
export default function BatteryForm({
  draft,
  onChange,
}: {
  draft: Record<Field, string>;
  onChange: (field: Field, value: string) => void;
}) {
  const { t } = useTranslation();
  const field = (f: Field) => (
    <InfoLabel key={f} label={t(`battery.settings.${f}`)} info={t(`battery.info.${f}`)}>
      <input
        type="text"
        inputMode="decimal"
        value={draft[f]}
        onChange={(e) => onChange(f, e.target.value)}
      />
    </InfoLabel>
  );
  return (
    <>
      {MAIN.map(field)}
      <h3 className="battery-subheading">{t('battery.settings.scenarioTitle')}</h3>
      <p className="history-hint">{t('battery.settings.scenarioHint')}</p>
      {SCENARIO.map(field)}
    </>
  );
}
