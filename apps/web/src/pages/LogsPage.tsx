import {
  IonBackButton,
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonNote,
  IonPage,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { LOG_LEVELS, type LogEntry, type LogLevel } from '@p1/shared';
import { pauseOutline, playOutline } from 'ionicons/icons';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api/client';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import FestiveDecoration from '../festive/FestiveDecoration';
import { dateFormat } from '../i18n/dates';
import { useLogStream } from '../logs/useLogStream';
import { useSession } from '../session/context';

const MAX_ENTRIES = 1000;
const PAGE_SIZE = 100;

const LEVEL_FILTERS = { all: 'debug', warning: 'warning', error: 'error' } as const;
type LevelFilter = keyof typeof LEVEL_FILTERS;

const HOUR_MS = 3_600_000;
const PERIODS = { hour: HOUR_MS, day: 24 * HOUR_MS, week: 7 * 24 * HOUR_MS } as const;
type PeriodFilter = keyof typeof PERIODS;

const BADGE_COLOR = {
  debug: 'medium',
  info: 'primary',
  warning: 'warning',
  error: 'danger',
} as const satisfies Record<LogLevel, string>;

const MESSAGE_STYLE = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const;
const FILTERS_STYLE = { display: 'flex', flexDirection: 'column', gap: '8px' } as const;

interface Page {
  key: string;
  range: { from: string; to: string };
  entries: LogEntry[];
  nextBefore: string | null;
  failed: boolean;
}

const severity = (level: LogLevel) => LOG_LEVELS.indexOf(level);
const entryKey = (entry: LogEntry) => `${entry.time}\u0000${entry.message}`;

/** Appends entries that are not in the list yet, keeping the list within the cap. */
function merge(current: LogEntry[], added: LogEntry[], where: 'start' | 'end'): LogEntry[] {
  const known = new Set(current.map(entryKey));
  const fresh = added.filter((entry) => {
    const key = entryKey(entry);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
  const merged = where === 'start' ? [...fresh, ...current] : [...current, ...fresh];
  return merged.slice(0, MAX_ENTRIES);
}

function formatUptime(ms: number): string {
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [
    days > 0 ? `${days}d` : '',
    days + hours > 0 ? `${hours}h` : '',
    `${minutes}m`,
    `${seconds}s`,
  ]
    .filter(Boolean)
    .join(' ');
}

const time = () => dateFormat({ dateStyle: 'short', timeStyle: 'medium' });

/** Event log of the kit, newest first, with live updates (docs/design/2026-12-08-logs.md). */
export default function LogsPage() {
  const { t } = useTranslation();
  const { state } = useSession();
  const ready = state.status === 'ready';
  const [level, setLevel] = useState<LevelFilter>('all');
  const [period, setPeriod] = useState<PeriodFilter>('day');
  const [paused, setPaused] = useState(false);
  const [page, setPage] = useState<Page>();
  const [more, setMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const key = `${level}|${period}`;

  useEffect(() => {
    if (!ready) return;
    let stale = false;
    const to = new Date();
    const range = {
      from: new Date(to.getTime() - PERIODS[period]).toISOString(),
      to: to.toISOString(),
    };
    void api
      .getLogs({ minLevel: LEVEL_FILTERS[level], ...range, limit: PAGE_SIZE })
      .then((result) => {
        if (stale) return;
        setMoreFailed(false);
        setPage({
          key: `${level}|${period}`,
          range,
          entries: result.ok ? result.data.entries : [],
          nextBefore: result.ok ? result.data.nextBefore : null,
          failed: !result.ok,
        });
      });
    return () => {
      stale = true;
    };
  }, [ready, level, period]);

  // A page of another filter is still on screen while the new one loads.
  const current = page?.key === key ? page : undefined;
  const loading = !current;
  const entries = current?.entries ?? [];
  const failed = (current?.failed ?? false) || moreFailed;

  const loadMore = async () => {
    if (!current?.nextBefore) return;
    setMore(true);
    const result = await api.getLogs({
      minLevel: LEVEL_FILTERS[level],
      ...current.range,
      before: current.nextBefore,
      limit: PAGE_SIZE,
    });
    setMore(false);
    if (!result.ok) {
      setMoreFailed(true);
      return;
    }
    const { entries: older, nextBefore } = result.data;
    setPage((prev) =>
      prev?.key === key
        ? { ...prev, entries: merge(prev.entries, older, 'end'), nextBefore }
        : prev,
    );
  };

  const prepend = useCallback(
    (added: LogEntry[]) => {
      const wanted = added.filter(
        (entry) => severity(entry.level) >= severity(LEVEL_FILTERS[level]),
      );
      // The stream delivers oldest first; the list is newest first.
      if (wanted.length === 0) return;
      setPage((prev) =>
        prev?.key === key
          ? { ...prev, entries: merge(prev.entries, [...wanted].reverse(), 'start') }
          : prev,
      );
    },
    [key, level],
  );
  // Resumes from the newest entry of the freshly loaded page; duplicates are dropped by `merge`.
  useLogStream(
    ready && !paused && !loading,
    current?.entries[0]?.time ?? current?.range.to,
    prepend,
  );

  const levelBadge = {
    debug: t('logs.levelBadge.debug'),
    info: t('logs.levelBadge.info'),
    warning: t('logs.levelBadge.warning'),
    error: t('logs.levelBadge.error'),
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/settings" text={t('settings.title')} />
          </IonButtons>
          <IonTitle>{t('logs.title')}</IonTitle>
          <EmonSelector />
          <IonButtons slot="end">
            <IonButton
              onClick={() => setPaused((value) => !value)}
              aria-label={paused ? t('logs.resume') : t('logs.pause')}
              aria-pressed={paused}
            >
              <IonIcon slot="icon-only" icon={paused ? playOutline : pauseOutline} />
            </IonButton>
          </IonButtons>
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent>
        <div className="ion-padding" style={FILTERS_STYLE}>
          <IonSegment
            aria-label={t('logs.level')}
            value={level}
            onIonChange={(event) => setLevel(event.detail.value as LevelFilter)}
          >
            <IonSegmentButton value="all">
              <IonLabel>{t('logs.levelAll')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="warning">
              <IonLabel>{t('logs.levelWarning')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="error">
              <IonLabel>{t('logs.levelError')}</IonLabel>
            </IonSegmentButton>
          </IonSegment>
          <IonSegment
            aria-label={t('logs.period')}
            value={period}
            onIonChange={(event) => setPeriod(event.detail.value as PeriodFilter)}
          >
            <IonSegmentButton value="hour">
              <IonLabel>{t('logs.periodHour')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="day">
              <IonLabel>{t('logs.periodDay')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="week">
              <IonLabel>{t('logs.periodWeek')}</IonLabel>
            </IonSegmentButton>
          </IonSegment>
          {paused && <IonNote>{t('logs.paused')}</IonNote>}
        </div>

        {failed && (
          <p className="ion-padding" role="alert">
            {t('logs.error')}
          </p>
        )}
        {!loading && !failed && entries.length === 0 && (
          <p className="ion-padding ion-text-center">
            <IonNote>{t('logs.empty')}</IonNote>
          </p>
        )}
        {entries.length > 0 && (
          <IonList lines="full">
            {entries.map((entry) => (
              <IonItem key={entryKey(entry)}>
                <IonLabel className="ion-text-wrap">
                  <p>
                    <time dateTime={entry.time}>{time().format(new Date(entry.time))}</time>{' '}
                    <IonBadge color={BADGE_COLOR[entry.level]}>{levelBadge[entry.level]}</IonBadge>
                  </p>
                  <p style={MESSAGE_STYLE}>{entry.message}</p>
                  <p>
                    <IonNote>
                      {t('logs.meta', { fw: entry.fw, uptime: formatUptime(entry.uptimeMs) })}
                    </IonNote>
                  </p>
                </IonLabel>
              </IonItem>
            ))}
          </IonList>
        )}
        {(loading || more) && (
          <div className="ion-padding ion-text-center">
            <IonSpinner />
          </div>
        )}
        {!loading && !more && current?.nextBefore && (
          <div className="ion-padding ion-text-center">
            <IonButton fill="outline" onClick={() => void loadMore()}>
              {t('logs.loadMore')}
            </IonButton>
          </div>
        )}
      </IonContent>
    </IonPage>
  );
}
