import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonPage,
  IonSkeletonText,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  type BatteryScenarioResult,
  type BatteryStrategyId,
  type BatterySettings,
  type BatterySimulation,
} from '@p1/shared';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import Busy from '../battery/Busy';
import StrategyCard from '../battery/StrategyCard';
import { paybackText } from '../battery/format';
import {
  useBatterySensitivity,
  useBatterySettings,
  useBatterySimulation,
} from '../battery/queries';
import SettingsCard from '../battery/SettingsCard';
import FestiveDecoration from '../festive/FestiveDecoration';
import { formatEuro } from '../format';
import { useSession } from '../session/context';
import { useHousehold } from '../household/context';
import { useSettings } from '../settings/context';

// ECharts is large; load the chart only when it is shown.
const BatteryChart = lazy(() => import('../battery/BatteryChart'));
const chartFallback = <IonSkeletonText animated className="history-chart" />;

type Scenario = 'net-metering' | 'no-net-metering';
const number = (v: number, digits = 1) =>
  v.toLocaleString('nl-NL', { maximumFractionDigits: digits });

function Sensitivity({
  emonId,
  version,
  strategy,
  scenario,
  profile,
}: {
  emonId: string | undefined;
  version: number;
  strategy: BatteryStrategyId;
  scenario: Scenario;
  profile: 'own' | 'compare';
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const query = useBatterySensitivity(emonId, version, { strategy, scenario, profile }, shown);
  const data = query.data;
  return (
    <section>
      <h2 className="live__heading">{t('battery.sensitivityTitle')}</h2>
      <p className="history-hint">{t('battery.sensitivityHint')}</p>
      {!shown && (
        <IonButton fill="outline" size="small" onClick={() => setShown(true)}>
          {t('battery.sensitivityShow')}
        </IonButton>
      )}
      {shown && query.isPending && <Busy message={t('battery.calculatingSensitivity')} />}
      {shown && query.isError && (
        <p className="live__error">{t('battery.sensitivityUnavailable')}</p>
      )}
      {data && (
        <table className="gas-years battery-sensitivity">
          <thead>
            <tr>
              <th>
                {t('battery.capacity')} \ {t('battery.efficiency')}
              </th>
              {data.efficiencies.map((e) => (
                <th key={e}>{number(e)} %</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.capacities.map((c) => (
              <tr key={c}>
                <th scope="row">{number(c)} kWh</th>
                {data.efficiencies.map((e) => {
                  const cell = data.cells.find(
                    (x) => x.capacityKwh === c && x.efficiencyPercent === e,
                  );
                  const own = data.own.capacityKwh === c && data.own.efficiencyPercent === e;
                  return (
                    <td key={e} className={own ? 'battery-own' : undefined}>
                      {cell ? paybackText(t, cell.payback, true) : '—'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Results({
  emonId,
  version,
  data,
  hasBatteryProfile,
  settings,
}: {
  emonId: string | undefined;
  version: number;
  data: BatterySimulation;
  hasBatteryProfile: boolean;
  settings: BatterySettings;
}) {
  const { t } = useTranslation();
  const [scenario, setScenario] = useState<Scenario>('no-net-metering');
  const [profile, setProfile] = useState<'own' | 'compare'>('own');
  const [strategy, setStrategy] = useState<BatteryStrategyId>('self');
  const available = data.profiles.filter((p) => !p.unknown);
  const comparable = data.profiles.some((p) => p.profile === 'compare');
  const chosen = data.profiles.find((p) => p.profile === profile) ?? data.profiles[0];
  const result: BatteryScenarioResult | undefined = chosen?.scenarios.find(
    (s) => s.netMetering === (scenario === 'net-metering'),
  );
  const strategies = result?.strategies ?? [];
  const usable = strategies.filter((s) => s.id === 'self' || chosen?.dynamic);
  const current = usable.find((s) => s.id === strategy) ?? usable[0];
  const years = current?.years ?? [];
  const notes: Array<'model' | 'has-battery' | BatterySimulation['warnings'][number]> = [
    'model',
    ...(hasBatteryProfile ? (['has-battery'] as const) : []),
    ...data.warnings,
  ];

  return (
    <>
      <section className="battery-results">
        <div className="gas-section-head">
          <h2 className="live__heading">{t('battery.summary.title')}</h2>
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
        {chosen?.unknown === 'no-tariff' || available.length === 0 ? (
          <>
            <p className="history-hint">{t('battery.noTariff')}</p>
            <IonButton fill="outline" size="small" routerLink="/settings/tariffs">
              {t('battery.fillTariffs')}
            </IonButton>
          </>
        ) : (
          <>
            <div className="battery-cards">
              {strategies.map((s) => (
                <StrategyCard
                  key={s.id}
                  result={s}
                  scenario={result!}
                  settings={settings}
                  applicable={s.id === 'self' || chosen?.dynamic === true}
                  selected={current?.id === s.id}
                  scenarioLabel={t(`battery.scenario.${scenario}`)}
                  profileLabel={t(`battery.profile.${chosen?.profile ?? 'own'}`)}
                  onSelect={() => setStrategy(s.id)}
                />
              ))}
            </div>
            {strategies.some((s) => s.payback.state === 'not-enough-data') && (
              <p className="history-hint">{t('battery.summary.notEnoughHint')}</p>
            )}
            {result?.baselineLast12Eur != null && (
              <p className="history-hint">
                {t('battery.summary.baseline', { eur: formatEuro(result.baselineLast12Eur) })}
              </p>
            )}
            <p className="history-hint">{t(`battery.strategyHint.${current?.id ?? strategy}`)}</p>
          </>
        )}
      </section>

      {usable.some((s) => s.months.length > 0) && (
        <section>
          <h2 className="live__heading">{t('battery.monthsTitle')}</h2>
          <Suspense fallback={chartFallback}>
            <BatteryChart strategies={usable} />
          </Suspense>
        </section>
      )}

      {years.length > 0 && (
        <section>
          <h2 className="live__heading">
            {t('battery.yearsTitle')}: {t(`battery.strategy.${current?.id ?? strategy}`)}
          </h2>
          <table className="gas-years">
            <thead>
              <tr>
                <th>{t('battery.year')}</th>
                <th>{t('battery.cost')}</th>
                <th>{t('battery.costBattery')}</th>
                <th>{t('battery.yieldShort')}</th>
                <th>{t('battery.cycles')}</th>
              </tr>
            </thead>
            <tbody>
              {years.map((y) => (
                <tr key={y.period}>
                  <td>
                    {y.period}
                    {y.partial && <span className="history-hint"> ({t('battery.partial')})</span>}
                  </td>
                  <td>{formatEuro(y.baselineEur)}</td>
                  <td>{formatEuro(y.batteryEur)}</td>
                  <td>{formatEuro(y.yieldEur)}</td>
                  <td>{number(y.cycles, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {!chosen?.unknown && available.length > 0 && (
        <Sensitivity
          emonId={emonId}
          version={version}
          strategy={current?.id ?? strategy}
          scenario={scenario}
          profile={chosen?.profile ?? 'own'}
        />
      )}

      <section>
        <h2 className="live__heading">{t('battery.notesTitle')}</h2>
        <ul>
          {notes.map((n) => (
            <li key={n} className="history-hint">
              {t(`battery.note.${n}`)}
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

/** Home battery analysis (docs/design/2026-12-23-home-battery.md §8). */
export default function BatteryPage() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { profile } = useHousehold();
  const { state } = useSession();
  const ready = state.status === 'ready';
  const stored = useBatterySettings(settings.emonId, ready);
  const version = stored.data?.version;
  const batterySettings = stored.data?.settings ?? null;
  const saved = batterySettings !== null;
  const simulation = useBatterySimulation(settings.emonId, version, ready && saved);
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/analysis" text={t('analysis.title')} />
          </IonButtons>
          <IonTitle>{t('battery.title')}</IonTitle>
          <EmonSelector />
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent className="ion-padding">
        <div className="history gas">
          <p className="history-hint">{t('battery.intro')}</p>
          {stored.isError && <p className="live__error">{t('battery.unavailable')}</p>}
          {stored.isPending && chartFallback}
          {stored.data && (
            <div className="history-charts gas-sections battery-sections">
              <SettingsCard emonId={settings.emonId} stored={stored.data} />
              {saved && simulation.isPending && <Busy message={t('battery.calculating')} />}
              {saved && simulation.isError && (
                <p className="live__error">{t('battery.unavailable')}</p>
              )}
              {batterySettings && simulation.data && version !== undefined && (
                <Results
                  emonId={settings.emonId}
                  version={version}
                  data={simulation.data}
                  hasBatteryProfile={profile.battery === true}
                  settings={batterySettings}
                />
              )}
            </div>
          )}
        </div>
      </IonContent>
    </IonPage>
  );
}
