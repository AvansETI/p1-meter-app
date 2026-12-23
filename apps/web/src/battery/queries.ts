import type { BatterySensitivityQuery, BatterySettings } from '@p1/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { unwrap } from '../api/unwrap';

/** The API caches until the next full hour; asking again within the hour is pointless. */
const STALE_MS = 15 * 60_000;

const settingsKey = (emonId: string | undefined) => ['battery-settings', emonId] as const;

export function useBatterySettings(emonId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: settingsKey(emonId),
    queryFn: () => unwrap(api.getBatterySettings()),
    enabled,
    staleTime: Infinity,
  });
}

/** Saves against the version it was based on; the results are reloaded afterwards. */
export function useSaveBatterySettings(emonId: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ settings, version }: { settings: BatterySettings; version: number }) =>
      unwrap(api.saveBatterySettings(settings, version)),
    onSuccess: (data) => client.setQueryData(settingsKey(emonId), data),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: settingsKey(emonId) }),
        client.invalidateQueries({ queryKey: ['battery-simulation', emonId] }),
        client.invalidateQueries({ queryKey: ['battery-sensitivity', emonId] }),
      ]),
  });
}

/** Results only exist once settings are saved; `version` makes a save start a new run. */
export function useBatterySimulation(
  emonId: string | undefined,
  version: number | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['battery-simulation', emonId, version],
    queryFn: () => unwrap(api.getBatterySimulation()),
    enabled: enabled && version !== undefined && version > 0,
    staleTime: STALE_MS,
    retry: false,
  });
}

export function useBatterySensitivity(
  emonId: string | undefined,
  version: number | undefined,
  query: BatterySensitivityQuery,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['battery-sensitivity', emonId, version, query],
    queryFn: () => unwrap(api.getBatterySensitivity(query)),
    enabled: enabled && version !== undefined && version > 0,
    staleTime: STALE_MS,
    retry: false,
  });
}
