import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonPage,
  IonSkeletonText,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { type SolarOptionResult, type SolarSettings, type SolarSimulation } from '@p1/shared';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Busy from '../battery/Busy';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import FestiveDecoration from '../festive/FestiveDecoration';
import { formatEuro } from '../format';
import { stationOf } from '../gas/station';
import { useSession } from '../session/context';
import { useHousehold } from '../household/context';
import { useSettings } from '../settings/context';
import OptionCard, { optionName } from '../solar/OptionCard';
import { useSolarSettings, useSolarSimulation } from '../solar/queries';
import SettingsCard from '../solar/SettingsCard';

// ECharts is large; load the chart only when it is shown.
const SolarChart = lazy(() => import('../solar/SolarChart'));
const chartFallback = <IonSkeletonText animated className="history-chart" />;

type Scenario = 'net-metering' | 'no-net-metering';
const number = (v: number, digits = 0) =>
  v.toLocaleString('nl-NL', { maximumFractionDigits: digits });

/** Where the yield comes from, stated on the page (design §3a). */
function SourceNote({ data }: { data: SolarSimulation }) {
  const { t } = useTranslation();
  const { yield: source, orientationFactor } = data.basis;
  return (
    <>
      {source.kind === 'station' ? (
        <p className="history-hint">
          {t('solar.source.station', { station: stationName(source.station) })}
          {source.standardShare >= 0.02 && (
            <> {t('solar.source.stationGaps', { percent: number(source.standardShare * 100) })}</>
          )}
        </p>
      ) : (
        <p className="history-hint">{t(`solar.source.${source.reason}`)}</p>
      )}
      <p className="history-hint">
        {t('solar.source.orientation', { percent: number(orientationFactor * 100) })}
      </p>
    </>
  );
}

import { stationByCode } from '@p1/shared';
const stationName = (code: number) => stationByCode(code)?.name ?? String(code);

function Results({
  data,
  hasSolarProfile,
  settings,
}: {
  data: SolarSimulation;
  hasSolarProfile: boolean;
  settings: SolarSettings;
}) {
  const { t } = useTranslation();
  const [scenario, setScenario] = useState<Scenario>('no-net-metering');
  const [profile, setProfile] = useState<'own' | 'compare'>('own');
  const [optionId, setOptionId] = useState<SolarOptionResult['id']>('panels');
  const available = data.profiles.filter((p) => !p.unknown);
  const comparable = data.profiles.some((p) => p.profile === 'compare');
  const chosen = data.profiles.find((p) => p.profile === profile) ?? data.profiles[0];
  const result = chosen?.scenarios.find((s) => s.netMetering === (scenario === 'net-metering'));
  const options = result?.options ?? [];
  const applicable = (id: string) => id === 'panels' || id === 'self' || chosen?.dynamic === true;
  const usable = options.filter((o) => applicable(o.id));
  const current = usable.find((o) => o.id === optionId) ?? usable[0];
  const notes: Array<'model' | 'has-solar' | 'battery'> = [
    'model' as const,
    ...(hasSolarProfile ? ['has-solar' as const] : []),
    ...(settings.battery ? ['battery' as const] : []),
  ];

  return (
    <>
      <section className="battery-results">
        <div className="gas-section-head">
          <h2 className="live__heading">{t('solar.summary.title')}</h2>
          <div className="gas-switch" role="group" aria-label={t('battery.scenario.label')}>
            {(['no-net-metering', 'net-metering'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={scenario === s}
                onClick={() => setScenario(s)}
              >
                {t(`battery.scenario.${s}`)}
              </button>
            ))}
          </div>
        </div>
        {comparable && (
          <div className="gas-switch" role="group" aria-label={t('battery.profile.label')}>
            {(['own', 'compare'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={profile === p}
                onClick={() => setProfile(p)}
              >
                {t(`battery.profile.${p}`)}
              </button>
            ))}
          </div>
        )}
        <SourceNote data={data} />
        {chosen?.unknown === 'no-tariff' || available.length === 0 ? (
          <>
            <p className="history-hint">{t('battery.noTariff')}</p>
          </>
        ) : (
          <>
            <div className="battery-cards">
              {options.map((o) => (
                <OptionCard
                  key={o.id}
                  result={o}
                  scenario={result!}
                  settings={settings}
                  applicable={applicable(o.id)}
                  selected={current?.id === o.id}
                  scenarioLabel={t(`battery.scenario.${scenario}`)}
                  profileLabel={t(`battery.profile.${chosen?.profile ?? 'own'}`)}
                  onSelect={() => setOptionId(o.id)}
                />
              ))}
            </div>
            {options.some((o) => o.payback.state === 'not-enough-data') && (
              <p className="history-hint">{t('solar.summary.notEnoughHint')}</p>
            )}
            {result?.baselineLast12Eur != null && (
              <p className="history-hint">
                {t('solar.summary.baseline', { eur: formatEuro(result.baselineLast12Eur) })}
              </p>
            )}
          </>
        )}
      </section>

      {current && current.months.length > 0 && (
        <section>
          <h2 className="live__heading">
            {t('solar.monthsTitle')}: {optionName(t, current.id)}
          </h2>
          <Suspense fallback={chartFallback}>
            <SolarChart option={current} />
          </Suspense>
        </section>
      )}

      {current && current.years.length > 0 && (
        <section>
          <h2 className="live__heading">
            {t('solar.yearsTitle')}: {optionName(t, current.id)}
          </h2>
          <table className="gas-years">
            <thead>
              <tr>
                <th>{t('solar.year')}</th>
                <th>{t('solar.production')}</th>
                <th>{t('solar.selfConsumption')}</th>
                <th>{t('solar.feedIn')}</th>
                <th>{t('solar.yieldShort')}</th>
              </tr>
            </thead>
            <tbody>
              {current.years.map((y) => (
                <tr key={y.period}>
                  <td>
                    {y.period}
                    {y.partial && <span className="history-hint"> ({t('solar.partial')})</span>}
                  </td>
                  <td>{number(y.productionKwh)} kWh</td>
                  <td>{number(y.selfConsumptionKwh)} kWh</td>
                  <td>{number(y.feedInKwh)} kWh</td>
                  <td>{formatEuro(y.yieldEur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h2 className="live__heading">{t('solar.notesTitle')}</h2>
        <ul>
          {notes.map((n) => (
            <li key={n} className="history-hint">
              {t(`solar.note.${n}`)}
            </li>
          ))}
        </ul>
        {data.basis.skippedDays.length > 0 && (
          <details>
            <summary>{t('battery.skipped', { count: data.basis.skippedDays.length })}</summary>
            <p className="history-hint">{t('battery.skippedHint')}</p>
            <ul>
              {data.basis.skippedDays.map((d) => (
                <li key={d.day}>
                  {d.day}: {t(`battery.reason.${d.reason}`)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}

/** Solar panel analysis (docs/design/2026-12-23-solar-panels.md §7). */
export default function SolarPage() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { gas, profile } = useHousehold();
  const { state } = useSession();
  const ready = state.status === 'ready';
  const stored = useSolarSettings(settings.emonId, ready);
  const version = stored.data?.version;
  const solarSettings = stored.data?.settings ?? null;
  const saved = solarSettings !== null;
  // The station picked on this device (or from the postcode region) is sent along.
  const { station, located } = stationOf(gas);
  const simulation = useSolarSimulation(
    settings.emonId,
    version,
    located ? station.code : undefined,
    ready && saved,
  );
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/analysis" text={t('analysis.title')} />
          </IonButtons>
          <IonTitle>{t('solar.title')}</IonTitle>
          <EmonSelector />
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent className="ion-padding">
        <div className="history gas">
          <p className="history-hint">{t('solar.intro')}</p>
          {stored.isError && <p className="live__error">{t('solar.unavailable')}</p>}
          {stored.isPending && chartFallback}
          {stored.data && (
            <div className="history-charts gas-sections history-columns">
              <SettingsCard emonId={settings.emonId} stored={stored.data} />
              {saved && simulation.isPending && <Busy message={t('solar.calculating')} />}
              {saved && simulation.isError && (
                <p className="live__error">{t('solar.unavailable')}</p>
              )}
              {solarSettings && simulation.data && (
                <Results
                  data={simulation.data}
                  hasSolarProfile={profile.solar === true}
                  settings={solarSettings}
                />
              )}
            </div>
          )}
        </div>
      </IonContent>
    </IonPage>
  );
}
