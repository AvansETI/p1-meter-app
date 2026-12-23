import { IonIcon } from '@ionic/react';
import {
  installedKwp,
  type SolarOptionResult,
  type SolarScenarioResult,
  type SolarSettings,
} from '@p1/shared';
import { informationCircleOutline } from 'ionicons/icons';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paybackText } from '../battery/format';
import { formatEuro } from '../format';

const n = (v: number, digits = 1) => v.toLocaleString('nl-NL', { maximumFractionDigits: digits });

/** Name of an option: the panels alone, or with the battery strategy of that id. */
export const optionName = (t: TFunction, id: SolarOptionResult['id']) =>
  id === 'panels'
    ? t('solar.option.panels')
    : t('solar.option.withBattery', { strategy: t(`battery.strategy.${id}`) });

/** One option: choose it, and see how its result was calculated (the (i) button). */
export default function OptionCard({
  result,
  scenario,
  settings,
  applicable,
  selected,
  scenarioLabel,
  profileLabel,
  onSelect,
}: {
  result: SolarOptionResult;
  scenario: SolarScenarioResult;
  settings: SolarSettings;
  /** False for a strategy that needs a dynamic contract, on a profile without one. */
  applicable: boolean;
  selected: boolean;
  scenarioLabel: string;
  profileLabel: string;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const name = optionName(t, result.id);
  const last12 = result.last12;
  const baseline = scenario.baselineLast12Eur;
  const withBattery = result.id !== 'panels' && settings.battery !== undefined;
  const price = settings.priceEur + (withBattery ? settings.battery!.purchaseEur : 0);

  const lines: string[] = [];
  if (!applicable) {
    lines.push(t('solar.calc.needsDynamic'));
  } else if (last12 && baseline !== null) {
    const after = baseline - last12.yieldEur;
    const share = (v: number) => (last12.productionKwh > 0 ? (v / last12.productionKwh) * 100 : 0);
    lines.push(
      t('solar.calc.cost', { baseline: formatEuro(baseline), after: formatEuro(after) }),
      t('solar.calc.yield', {
        baseline: formatEuro(baseline),
        after: formatEuro(after),
        yield: formatEuro(last12.yieldEur),
      }),
      t('solar.calc.flows', {
        production: n(last12.productionKwh, 0),
        self: n(last12.selfConsumptionKwh, 0),
        selfPercent: n(share(last12.selfConsumptionKwh), 0),
        feedIn: n(last12.feedInKwh, 0),
        feedPercent: n(share(last12.feedInKwh), 0),
      }),
    );
    if (last12.validDays < 365) lines.push(t('solar.calc.scaled', { days: last12.validDays }));
    if (result.payback.state === 'years') {
      lines.push(
        withBattery
          ? t('solar.calc.paybackBattery', {
              panels: formatEuro(settings.priceEur),
              battery: formatEuro(settings.battery!.purchaseEur),
              price: formatEuro(price),
              yield: formatEuro(last12.yieldEur),
              years: n(result.payback.years),
            })
          : t('solar.calc.payback', {
              price: formatEuro(price),
              yield: formatEuro(last12.yieldEur),
              years: n(result.payback.years),
            }),
      );
    } else if (result.payback.state === 'never') {
      lines.push(t('solar.calc.paybackNever'));
    }
  } else {
    lines.push(t('solar.calc.paybackNone'));
  }
  if (result.id !== 'panels' && withBattery) lines.unshift(t(`battery.calc.method.${result.id}`));
  lines.push(
    t('solar.calc.installation', {
      panels: settings.panels,
      wp: settings.wattPeakPerPanel,
      kwp: n(installedKwp(settings), 2),
      direction: settings.azimuthDegrees,
      tilt: settings.tiltDegrees,
      shading: settings.shadingPercent,
    }),
    t('solar.calc.scenario', { scenario: scenarioLabel }),
    t('solar.calc.profile', { profile: profileLabel }),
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
                {t('solar.summary.yield')}: {last12 ? formatEuro(last12.yieldEur) : '—'}
              </span>
              <span>
                {t('solar.summary.payback')}: {paybackText(t, result.payback)}
              </span>
              {last12 && (
                <span>
                  {t('solar.summary.selfConsumption')}: {n(last12.selfConsumptionKwh, 0)} kWh ·{' '}
                  {t('solar.summary.feedIn')}: {n(last12.feedInKwh, 0)} kWh
                </span>
              )}
            </>
          ) : (
            <span>{t('solar.calc.needsDynamic').split('. ')[0]}.</span>
          )}
        </button>
        <button
          type="button"
          className="battery-info"
          aria-label={t('solar.calc.label', { option: name })}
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
