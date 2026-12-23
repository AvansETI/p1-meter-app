import type { SolarSettings } from '@p1/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { unwrap } from '../api/unwrap';

/** The API caches until the next full hour; asking again within the hour is pointless. */
const STALE_MS = 15 * 60_000;

const settingsKey = (emonId: string | undefined) => ['solar-settings', emonId] as const;

export function useSolarSettings(emonId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: settingsKey(emonId),
    queryFn: () => unwrap(api.getSolarSettings()),
    enabled,
    staleTime: Infinity,
  });
}

/** Saves against the version it was based on; the results are reloaded afterwards. */
export function useSaveSolarSettings(emonId: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ settings, version }: { settings: SolarSettings; version: number }) =>
      unwrap(api.saveSolarSettings(settings, version)),
    onSuccess: (data) => client.setQueryData(settingsKey(emonId), data),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: settingsKey(emonId) }),
        client.invalidateQueries({ queryKey: ['solar-simulation', emonId] }),
      ]),
  });
}

/** Results only exist once settings are saved; `version` makes a save start a new run. */
export function useSolarSimulation(
  emonId: string | undefined,
  version: number | undefined,
  station: number | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['solar-simulation', emonId, version, station],
    queryFn: () => unwrap(api.getSolarSimulation(station)),
    enabled: enabled && version !== undefined && version > 0,
    staleTime: STALE_MS,
    retry: false,
  });
}
