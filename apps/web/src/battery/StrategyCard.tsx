import { IonIcon } from '@ionic/react';
import {
  usableCapacityKwh,
  type BatteryScenarioResult,
  type BatterySettings,
  type BatteryStrategyResult,
} from '@p1/shared';
import { informationCircleOutline } from 'ionicons/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEuro } from '../format';
import { paybackText } from './format';

const n = (v: number, digits = 1) => v.toLocaleString('nl-NL', { maximumFractionDigits: digits });

/** One strategy: choose it, and see how its result was calculated (the (i) button). */
export default function StrategyCard({
  result,
  scenario,
  settings,
  applicable,
  selected,
  scenarioLabel,
  profileLabel,
  onSelect,
}: {
  result: BatteryStrategyResult;
  scenario: BatteryScenarioResult;
  settings: BatterySettings;
  /** False for a strategy that needs a dynamic contract, on a profile without one. */
  applicable: boolean;
  selected: boolean;
  scenarioLabel: string;
  profileLabel: string;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const name = t(`battery.strategy.${result.id}`);
  const last12 = result.last12;
  const baseline = scenario.baselineLast12Eur;

  const lines: string[] = [t(`battery.calc.method.${result.id}`)];
  if (!applicable) {
    lines.push(t('battery.calc.needsDynamic'));
  } else if (last12 && baseline !== null) {
    const batteryEur = baseline - last12.yieldEur;
    lines.push(
      t('battery.calc.cost', { baseline: formatEuro(baseline), battery: formatEuro(batteryEur) }),
      t('battery.calc.yield', {
        baseline: formatEuro(baseline),
        battery: formatEuro(batteryEur),
        yield: formatEuro(last12.yieldEur),
      }),
    );
    if (last12.validDays < 365) {
      lines.push(t('battery.calc.scaled', { days: last12.validDays }));
    }
    if (result.payback.state === 'years') {
      lines.push(
        t('battery.calc.payback', {
          price: formatEuro(settings.purchaseEur),
          yield: formatEuro(last12.yieldEur),
          years: n(result.payback.years),
        }),
      );
    } else if (result.payback.state === 'never') {
      lines.push(t('battery.calc.paybackNever'));
    }
  } else {
    lines.push(t('battery.calc.paybackNone'));
  }
  lines.push(
    t('battery.calc.battery', {
      usable: n(usableCapacityKwh(settings), 2),
      capacity: n(settings.capacityKwh, 2),
      efficiency: n(settings.roundTripEfficiencyPercent),
      charge: n(settings.maxChargeW, 0),
      discharge: n(settings.maxDischargeW, 0),
    }),
    t('battery.calc.scenario', { scenario: scenarioLabel }),
    t('battery.calc.profile', { profile: profileLabel }),
  );

  return (
    <div className="battery-card" data-selected={selected}>
      <div className="battery-card__head">
        <button
          type="button"
          className="battery-card__select"
          aria-pressed={selected}
          disabled={!applicable}
          onClick={onSelect}
        >
          <strong>{name}</strong>
          {applicable ? (
            <>
              <span>
                {t('battery.summary.yield')}: {last12 ? formatEuro(last12.yieldEur) : '—'}
              </span>
              <span>
                {t('battery.summary.payback')}: {paybackText(t, result.payback)}
              </span>
            </>
          ) : (
            <span>{t('battery.calc.needsDynamic').split('. ')[0]}.</span>
          )}
        </button>
        <button
          type="button"
          className="battery-info"
          aria-label={t('battery.calc.label', { strategy: name })}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <IonIcon aria-hidden="true" icon={informationCircleOutline} />
        </button>
      </div>
      {open && (
        <div className="history-hint battery-card__info">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}
