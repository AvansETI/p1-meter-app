import { formatPlainDate, parsePlainDate, type PlainDate } from '@p1/shared';
import { useSearchParams } from 'react-router-dom';
import { today } from '../history/dates';

export interface LiveDay {
  /** The selected past day; undefined = today, live. */
  day: PlainDate | undefined;
  /** `YYYY-MM-DD` of `day` for API calls; undefined for today. */
  key: string | undefined;
  /** Selects a day; today (or later) clears the parameter. Replaces, so Back leaves the tab. */
  select: (date: PlainDate | undefined) => void;
}

/** The day shown on the Live tab lives in `?dag=YYYY-MM-DD` (#119). */
export function useLiveDay(now = new Date()): LiveDay {
  const [params, setParams] = useSearchParams();
  const todayKey = formatPlainDate(today(now));
  const requested = parsePlainDate(params.get('dag') ?? '');
  const day = requested && formatPlainDate(requested) < todayKey ? requested : undefined;
  const select = (date: PlainDate | undefined) => {
    const next = new URLSearchParams(params);
    if (date && formatPlainDate(date) < todayKey) next.set('dag', formatPlainDate(date));
    else next.delete('dag');
    setParams(next, { replace: true });
  };
  return { day, key: day ? formatPlainDate(day) : undefined, select };
}
