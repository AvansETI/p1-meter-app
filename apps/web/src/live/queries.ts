import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { unwrap } from '../api/unwrap';

const MINUTE_MS = 60_000;
/** Past days are final: no polling, never stale (#119). */
const pastOptions = (day: string | undefined) =>
  day ? { staleTime: Infinity, refetchInterval: false as const } : { refetchInterval: MINUTE_MS };

export function useTodayTotals(emonId: string | undefined, enabled: boolean, day?: string) {
  return useQuery({
    queryKey: ['today', emonId, day],
    queryFn: () => unwrap(api.getToday(day)),
    enabled,
    ...pastOptions(day),
  });
}

export function useGasSeries(emonId: string | undefined, enabled: boolean, day?: string) {
  return useQuery({
    queryKey: ['gas', emonId, day],
    queryFn: () => unwrap(api.getGas(day)),
    enabled,
    ...pastOptions(day),
  });
}

export function useRecentSeries(emonId: string | undefined, enabled: boolean, day?: string) {
  return useQuery({
    queryKey: ['recent', emonId, day],
    queryFn: () => unwrap(api.getRecent(day)),
    enabled,
    ...pastOptions(day),
  });
}

export function usePriceSeries(emonId: string | undefined, enabled: boolean, day?: string) {
  return useQuery({
    queryKey: ['prices', emonId, day],
    queryFn: () => unwrap(api.getPrices(day)),
    enabled,
    ...pastOptions(day),
  });
}

/** First day with data of the active household; null without data. */
export function useFirstDay(emonId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['live-range', emonId],
    queryFn: () => unwrap(api.getLiveRange()),
    enabled,
    staleTime: 60 * MINUTE_MS,
  });
}
