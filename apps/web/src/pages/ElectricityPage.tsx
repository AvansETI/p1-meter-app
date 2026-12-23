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
import type { ElectricityAnalysis, Season } from '@p1/shared';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Comparison from '../electricity/Comparison';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import {
  loadThreshold,
  saveThreshold,
  THRESHOLDS,
  useElectricityAnalysis,
  useElectricityComparison,
} from '../electricity/queries';
import FestiveDecoration from '../festive/FestiveDecoration';
import { formatEuro, formatKwh } from '../format';
import { dateFormat } from '../i18n/dates';
import { homeCharging } from '../profile/details';
import { useSession } from '../session/context';
import { useSettings } from '../settings/context';

// ECharts is large; load the charts only when they are shown.
const charts = () => import('../electricity/ElectricityCharts');
const DayProfileChart = lazy(() => charts().then((m) => ({ default: m.DayProfileChart })));
const MonthsChart = lazy(() => charts().then((m) => ({ default: m.MonthsChart })));

const chartFallback = <IonSkeletonText animated className="history-chart" />;
const whole = (v: number) => Math.round(v).toLocaleString('nl-NL');
const kwh = (v: number) => `${formatKwh(v)} kWh`;
const monthName = (key: string) =>
  dateFormat({ month: 'long', year: 'numeric' }).format(new Date(`${key}-15T12:00:00`));
const moment = (iso: string) =>
  dateFormat({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

/** Solar households show the feed-in part; "estimate" labels are part of the figures (§5.4). */
function Solar({
  solar,
  battery,
}: {
  solar: NonNullable<ElectricityAnalysis['solar']>;
  battery: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section>
      <h2 className="live__heading">{t('electricity.solarTitle')}</h2>
      <p>
        {t('electricity.feedIn', { kwh: kwh(solar.exportKwh) })}
        {solar.exportToImport !== null &&
          ` · ${t('electricity.feedInShare', { percent: whole(solar.exportToImport * 100) })}`}
        {solar.daytimeExportShare !== null &&
          ` · ${t('electricity.daytimeExport', { percent: whole(solar.daytimeExportShare * 100) })}`}
      </p>
      <p>
        <strong>{t('electricity.selfUseEstimate', { kwh: kwh(solar.selfUseKwh) })}</strong>
      </p>
      <p className="history-hint">{t('electricity.selfUseNote')}</p>
      {battery && <p className="history-hint">{t('electricity.batteryNote')}</p>}
      <table className="gas-years">
        <thead>
          <tr>
            <th>{t('electricity.month')}</th>
            <th>{t('history.export')}</th>
            <th>{t('electricity.selfUseShort')}</th>
          </tr>
        </thead>
        <tbody>
          {solar.months.map((m) => (
            <tr key={m.month}>
              <td>{monthName(m.month)}</td>
              <td>{kwh(m.exportKwh)}</td>
              <td>≥ {kwh(m.selfUseKwh)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Costs({ costs }: { costs: ElectricityAnalysis['costs'] }) {
  const { t } = useTranslation();
  if (!costs.configured) {
    return (
      <>
        <p className="history-hint">{t('electricity.costsNoTariff')}</p>
        <IonButton fill="outline" size="small" routerLink="/settings/tariffs">
          {t('electricity.fillTariffs')}
        </IonButton>
      </>
    );
  }
  const perMonth = new Map<string, number>();
  for (const day of costs.days) {
    if (day.eur === null) continue;
    const key = day.date.slice(0, 7);
    perMonth.set(key, (perMonth.get(key) ?? 0) + day.eur);
  }
  const hours = costs.hours.filter((h) => h.eur !== null);
  const hourFormat = dateFormat({ hour: '2-digit', minute: '2-digit' });
  return (
    <>
      <p>
        <strong>{costs.totalEur === null ? '—' : formatEuro(costs.totalEur)}</strong>{' '}
        {costs.complete ? t('electricity.costsTotal') : t('electricity.costsTotalPartial')}
      </p>
      <table className="gas-years">
        <thead>
          <tr>
            <th>{t('electricity.month')}</th>
            <th>{t('electricity.costs')}</th>
          </tr>
        </thead>
        <tbody>
          {[...perMonth].map(([key, eur]) => (
            <tr key={key}>
              <td>{monthName(key)}</td>
              <td>{formatEuro(eur)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hours.length > 0 && (
        <details>
          <summary>{t('electricity.costsHours', { day: costs.days.at(-1)?.date })}</summary>
          <table className="gas-years">
            <tbody>
              {hours.map((h) => (
                <tr key={h.start}>
                  <td>{hourFormat.format(new Date(h.start))}</td>
                  <td>{formatEuro(h.eur!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

export default function ElectricityPage() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { state } = useSession();
  const [season, setSeason] = useState<Season>('all');
  const [threshold, setThreshold] = useState(loadThreshold);
  const ready = state.status === 'ready';
  const analysis = useElectricityAnalysis(settings.emonId, threshold, ready);
  const data = analysis.data;
  const details = settings.emons.find((emon) => emon.id === settings.emonId)?.details ?? {};
  const charging = homeCharging(settings.gas.profile, details);
  const comparison = useElectricityComparison(
    settings.emonId,
    settings.gas.profile,
    ready,
    charging?.kwh,
  );
  const battery = settings.gas.profile.battery === true;
  // Feed-in is shown for solar households, or when the household has exported on 30+ days (§5.4).
  const showSolar =
    data?.solar !== undefined &&
    (settings.gas.profile.solar === true || data.solar.exportDays >= 30);

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/analysis" text={t('analysis.title')} />
          </IonButtons>
          <IonTitle>{t('electricity.title')}</IonTitle>
          <EmonSelector />
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent className="ion-padding">
        <div className="history gas">
          {analysis.isError && <p className="live__error">{t('electricity.unavailable')}</p>}
          {analysis.isPending && chartFallback}
          {data && (
            <div className="history-charts gas-sections history-columns">
              <section>
                <h2 className="live__heading">{t('electricity.baseTitle')}</h2>
                {data.baseLoad ? (
                  <>
                    <p>
                      <strong>{whole(data.baseLoad.watts)} W</strong>
                      {' · '}
                      {t('electricity.basePerYear', { kwh: whole(data.baseLoad.kwhPerYear) })}
                    </p>
                    <p className="history-hint">
                      {t('electricity.baseHint', { nights: data.baseLoad.nights })}
                    </p>
                  </>
                ) : (
                  <p className="history-hint">{t('electricity.notEnoughData')}</p>
                )}
              </section>

              <section>
                <div className="gas-section-head">
                  <h2 className="live__heading">{t('electricity.profileTitle')}</h2>
                  <div
                    className="gas-switch"
                    role="group"
                    aria-label={t('electricity.profileTitle')}
                  >
                    {(['all', 'winter', 'summer'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={season === s}
                        onClick={() => setSeason(s)}
                      >
                        {t(`electricity.season.${s}`)}
                      </button>
                    ))}
                  </div>
                </div>
                {Object.values(data.profiles[season]).some((line) =>
                  line.some((v) => v !== null),
                ) ? (
                  <Suspense fallback={chartFallback}>
                    <DayProfileChart profile={data.profiles[season]} />
                  </Suspense>
                ) : (
                  <p className="history-hint">{t(`electricity.profileEmpty.${season}`)}</p>
                )}
                <p className="history-hint">{t('electricity.profileHint')}</p>
              </section>

              <section>
                <h2 className="live__heading">{t('electricity.trendTitle')}</h2>
                {data.months.length > 0 && (
                  <Suspense fallback={chartFallback}>
                    <MonthsChart months={data.months} hasExport={data.hasExport} />
                  </Suspense>
                )}
                <p className="history-hint">
                  {data.forecast
                    ? t('electricity.forecast', {
                        kwh: whole(data.forecast.kwh),
                        years: data.forecast.basisYears,
                      })
                    : t('electricity.noForecast')}
                </p>
              </section>

              {showSolar && data.solar && <Solar solar={data.solar} battery={battery} />}

              <section>
                <div className="gas-section-head">
                  <h2 className="live__heading">{t('electricity.peaksTitle')}</h2>
                  <label className="history-hint">
                    {t('electricity.threshold')}{' '}
                    <select
                      value={threshold}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        setThreshold(value);
                        saveThreshold(value);
                      }}
                    >
                      {THRESHOLDS.map((v) => (
                        <option key={v} value={v}>
                          {v.toLocaleString('nl-NL')} kW
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {data.peaks.top.length === 0 ? (
                  <p className="history-hint">{t('electricity.notEnoughData')}</p>
                ) : (
                  <ol>
                    {data.peaks.top.map((p) => (
                      <li key={p.start}>
                        <strong>{p.kw.toLocaleString('nl-NL')} kW</strong> · {moment(p.start)}
                      </li>
                    ))}
                  </ol>
                )}
                <table className="gas-years">
                  <thead>
                    <tr>
                      <th>{t('electricity.month')}</th>
                      <th>{t('electricity.peak')}</th>
                      <th>{t('electricity.hoursAbove', { kw: threshold })}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.peaks.months.map((m) => (
                      <tr key={m.month}>
                        <td>{monthName(m.month)}</td>
                        <td>{m.peak ? `${m.peak.kw.toLocaleString('nl-NL')} kW` : '—'}</td>
                        <td>
                          {(m.quartersAbove / 4).toLocaleString('nl-NL')}{' '}
                          {t('electricity.hoursUnit')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="history-hint">{t('electricity.peaksHint')}</p>
              </section>

              <section>
                <h2 className="live__heading">{t('electricity.costsTitle')}</h2>
                <Costs costs={data.costs} />
              </section>

              {comparison.data && (
                <section>
                  <h2 className="live__heading">{t('electricity.compareTitle')}</h2>
                  <Comparison
                    comparison={comparison.data}
                    profile={settings.gas.profile}
                    homeEstimated={charging?.estimated}
                  />
                </section>
              )}
            </div>
          )}
        </div>
      </IonContent>
    </IonPage>
  );
}
