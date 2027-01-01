import {
  IonButton,
  IonContent,
  IonHeader,
  IonPage,
  IonSkeletonText,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  addDays,
  formatPlainDate,
  parsePlainDate,
  type LiveSnapshot,
  type LiveStatus,
  type PlainDate,
  type TodayTotals,
} from '@p1/shared';
import { createGesture } from '@ionic/react';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Hourglass from '../components/Hourglass';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import FestiveDecoration from '../festive/FestiveDecoration';
import { useDelayed } from '../components/useDelayed';
import CostTile from '../costs/CostTile';
import { today as amsterdamToday } from '../history/dates';
import { useCostsToday } from '../costs/queries';
import TariffHint from '../costs/TariffHint';
import { formatKwh, formatM3, formatMoment, formatPower } from '../format';
import {
  useFirstDay,
  useGasSeries,
  usePriceSeries,
  useRecentSeries,
  useTodayTotals,
} from '../live/queries';
import DayNav from '../live/DayNav';
import DaySummary from '../live/DaySummary';
import { hasPrice, type PriceKey } from '../live/priceAxis';
import { useLiveDay } from '../live/useLiveDay';
import { useLiveSnapshot } from '../live/useLiveSnapshot';
import { useSession } from '../session/context';
import { shouldShowBanner } from '../install/banner';
import InstallBanner from '../install/InstallBanner';
import InstallSheet from '../install/InstallSheet';
import { useInstall } from '../install/useInstall';
import { useSettings } from '../settings/context';

const SWIPE_DISTANCE = 60;
const todayDate = () => amsterdamToday();
const formatKey = formatPlainDate;

// ECharts is large; load it only when the Live page shows the chart.
const RecentChart = lazy(() => import('../live/RecentChart'));
const GasChart = lazy(() => import('../live/GasChart'));

const MANUAL_URL = 'https://github.com/AvansETI/SmartMeter_DIY/wiki/6.-Gebruiksaanwijzing';

function StatusLine({ status, snapshot }: { status: LiveStatus; snapshot: LiveSnapshot }) {
  const { t } = useTranslation();
  const moment = formatMoment(snapshot.time);
  return (
    <p className={`live-status live-status--${status}`}>
      <span className="live-status__dot" aria-hidden="true" />
      {status === 'live'
        ? t('live.statusLive', { time: moment })
        : t('live.statusStale', { time: moment })}
    </p>
  );
}

function NetTile({ snapshot, muted }: { snapshot: LiveSnapshot; muted: boolean }) {
  const { t } = useTranslation();
  const exporting = snapshot.netKw < 0;
  const power = formatPower(snapshot.netKw);
  return (
    <section className={`net-tile ${muted ? 'net-tile--muted' : ''}`} aria-live="off">
      <p className="net-tile__label">
        <span
          className={exporting ? 'marker marker--export' : 'marker marker--import'}
          aria-hidden="true"
        >
          {exporting ? '▲' : '▼'}
        </span>
        {exporting ? t('live.toGrid') : t('live.fromGrid')}
      </p>
      <p className="net-tile__value">
        {power.value}
        <small>{power.unit}</small>
      </p>
    </section>
  );
}

function OfflineNotice({ snapshot }: { snapshot: LiveSnapshot }) {
  const { t } = useTranslation();
  return (
    <section className="offline-notice" role="status">
      <p className="offline-notice__title">
        {t('live.offlineTitle', { time: formatMoment(snapshot.time) })}
      </p>
      <p>{t('live.offlineHelp')}</p>
      <a href={MANUAL_URL} target="_blank" rel="noreferrer">
        {t('live.offlineLink')}
      </a>
    </section>
  );
}

function TodayGrid({ totals }: { totals: TodayTotals }) {
  const { t } = useTranslation();
  const items: Array<{ key: string; label: string; value: string; unit: string; marker: string }> =
    [
      {
        key: 'import',
        label: t('live.todayImport'),
        value: formatKwh(totals.importKwh),
        unit: 'kWh',
        marker: 'import',
      },
    ];
  if (totals.exportKwh !== undefined && totals.netKwh !== undefined) {
    items.push(
      {
        key: 'export',
        label: t('live.todayExport'),
        value: formatKwh(totals.exportKwh),
        unit: 'kWh',
        marker: 'export',
      },
      {
        key: 'net',
        label: t('live.todayNet'),
        value: formatKwh(totals.netKwh),
        unit: 'kWh',
        marker: 'net',
      },
    );
  }
  if (totals.gasM3 !== undefined) {
    items.push({
      key: 'gas',
      label: t('live.todayGas'),
      value: formatM3(totals.gasM3),
      unit: 'm³',
      marker: 'gas',
    });
  }
  return (
    <div className="today-grid">
      {items.map((item) => (
        <div key={item.key} className="today-item">
          <span className="today-item__label">
            <span className={`marker marker--${item.marker}`} aria-hidden="true" />
            {item.label}
          </span>
          <span className="today-item__value">
            {item.value}
            <small>{item.unit}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Names the dash styles of the price lines in a chart; nothing without prices. */
function PriceLegend({ keys }: { keys: PriceKey[] }) {
  const { t } = useTranslation();
  const labels = { buy: t('live.priceBuy'), sell: t('live.priceSell'), gas: t('live.priceGas') };
  if (keys.length === 0) return null;
  return (
    <p className="price-legend">
      {keys.map((key) => (
        <span key={key}>
          <span className={`price-legend__line price-legend__line--${key}`} aria-hidden="true" />
          {labels[key]}
        </span>
      ))}
    </p>
  );
}

export default function LivePage() {
  const { t } = useTranslation();
  const { settings, dismissInstallHint } = useSettings();
  const { state } = useSession();
  const install = useInstall();
  const ready = state.status === 'ready';
  const hasExport = ready && state.capabilities.hasExport;
  const hasGas = ready && state.capabilities.hasGas;

  const { day, key: dayKey, select } = useLiveDay();
  const isToday = !day;
  const first = useFirstDay(settings.emonId, ready);
  const firstDay = first.data?.firstDay ? parsePlainDate(first.data.firstDay) : null;

  const live = useLiveSnapshot(ready);
  const today = useTodayTotals(settings.emonId, ready, dayKey);
  const recent = useRecentSeries(settings.emonId, ready, dayKey);
  const gas = useGasSeries(settings.emonId, hasGas, dayKey);
  const prices = usePriceSeries(settings.emonId, ready, dayKey).data?.points;
  const powerPrices = (['buy', 'sell'] as const).filter(
    (key) => (key === 'buy' || hasExport) && hasPrice(prices, key),
  );
  const costs = useCostsToday(settings.emonId, ready, dayKey);

  // Horizontal swipe: previous / next day. Starts inside a chart are left to the chart.
  const liveRef = useRef<HTMLDivElement>(null);
  const navRef = useRef({ day, firstDay, select });
  useEffect(() => {
    navRef.current = { day, firstDay, select };
  });
  useEffect(() => {
    const element = liveRef.current;
    if (!element) return;
    const gesture = createGesture({
      el: element,
      gestureName: 'live-swipe',
      direction: 'x',
      threshold: 15,
      canStart: ({ event }) => !(event.target as Element | null)?.closest?.('canvas'),
      onEnd: ({ deltaX, deltaY }) => {
        const { day: current, firstDay: min, select: go } = navRef.current;
        if (Math.abs(deltaX) < SWIPE_DISTANCE || Math.abs(deltaX) < 2 * Math.abs(deltaY)) return;
        if (deltaX > 0) {
          const shown: PlainDate | undefined = current;
          if (!shown) go(addDays(todayDate(), -1));
          else if (!min || formatKey(shown) > formatKey(min)) go(addDays(shown, -1));
        } else if (current) go(addDays(current, 1));
      },
    });
    gesture.enable();
    return () => gesture.destroy();
  }, []);
  // The first computation can take a few seconds (e.g. after a tariff change, #52).
  const costsSlow = useDelayed(ready && costs.isPending);
  const showBanner = shouldShowBanner({
    method: install.method,
    liveStatus: live.status,
    dismissedAt: settings.installHintDismissedAt,
  });

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('live.title')}</IonTitle>
          <EmonSelector />
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent className={showBanner ? 'ion-padding live-content--banner' : 'ion-padding'}>
        <div className="live" ref={liveRef}>
          <DayNav day={day} firstDay={firstDay} onSelect={select} />
          <div className="live__now">
            {!isToday ? (
              recent.data ? (
                <DaySummary series={recent.data} hasExport={hasExport} />
              ) : (
                <IonSkeletonText animated className="today-grid--skeleton" />
              )
            ) : live.snapshot && live.status ? (
              <>
                <StatusLine status={live.status} snapshot={live.snapshot} />
                {live.status === 'offline' ? (
                  <OfflineNotice snapshot={live.snapshot} />
                ) : (
                  <NetTile snapshot={live.snapshot} muted={live.status === 'stale'} />
                )}
              </>
            ) : (
              <IonSkeletonText animated className="net-tile net-tile--skeleton" />
            )}
          </div>

          <section className="live__today">
            <h2 className="live__heading">{isToday ? t('live.today') : t('live.totals')}</h2>
            {today.data && <TodayGrid totals={today.data} />}
            {today.isPending && <IonSkeletonText animated className="today-grid--skeleton" />}
            {today.isError && (
              <p className="live__error">
                {t('live.loadError')}{' '}
                <IonButton size="small" fill="clear" onClick={() => void today.refetch()}>
                  {t('live.retry')}
                </IonButton>
              </p>
            )}
          </section>

          {/* Costs only once known to be configured: without tariffs nothing is shown (#49). */}
          {costs.data?.configured && (
            <section className="live__costs">
              <h2 className="live__heading">{isToday ? t('costs.today') : t('live.costs')}</h2>
              <CostTile costs={costs.data} />
            </section>
          )}
          {costsSlow && (
            <section className="live__costs">
              <h2 className="live__heading">{isToday ? t('costs.today') : t('live.costs')}</h2>
              <Hourglass label={t('costs.calculating')} />
            </section>
          )}
          {costs.data?.configured === false && <TariffHint />}

          <section className="live__recent">
            <h2 className="live__heading">
              {isToday ? t('live.recent') : t('live.recentDay')} <small>kW</small>
            </h2>
            <PriceLegend keys={powerPrices} />
            {recent.data && (
              <Suspense fallback={<IonSkeletonText animated className="recent-chart" />}>
                <RecentChart series={recent.data} hasExport={hasExport} prices={prices} />
              </Suspense>
            )}
            {recent.isPending && <IonSkeletonText animated className="recent-chart" />}
            {recent.isError && (
              <p className="live__error">
                {t('live.loadError')}{' '}
                <IonButton size="small" fill="clear" onClick={() => void recent.refetch()}>
                  {t('live.retry')}
                </IonButton>
              </p>
            )}
          </section>

          {hasGas && (
            <section className="live__gas">
              <h2 className="live__heading">
                {t('live.gas')} <small>m³</small>
              </h2>
              <PriceLegend keys={hasPrice(prices, 'gas') ? ['gas'] : []} />
              {gas.data && (
                <Suspense fallback={<IonSkeletonText animated className="recent-chart" />}>
                  <GasChart series={gas.data} prices={prices} />
                </Suspense>
              )}
              {gas.isPending && <IonSkeletonText animated className="recent-chart" />}
              {gas.isError && (
                <p className="live__error">
                  {t('live.loadError')}{' '}
                  <IonButton size="small" fill="clear" onClick={() => void gas.refetch()}>
                    {t('live.retry')}
                  </IonButton>
                </p>
              )}
            </section>
          )}
        </div>
        {showBanner && (
          <div slot="fixed" className="install-banner-slot">
            <InstallBanner
              method={install.method}
              onInstall={install.start}
              onDismiss={dismissInstallHint}
            />
          </div>
        )}
        <InstallSheet
          method={install.method}
          isOpen={install.sheetOpen}
          onClose={install.closeSheet}
        />
      </IonContent>
    </IonPage>
  );
}
