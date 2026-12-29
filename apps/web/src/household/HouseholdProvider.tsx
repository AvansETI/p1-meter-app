import {
  DEFAULT_THRESHOLD_KW,
  type GasSettingsResponse,
  type HouseholdProfile,
  type ProfileBody,
  type ProfileDetails,
  type ProfileResponse,
} from '@p1/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type ApiResult } from '../api/client';
import { unwrap } from '../api/unwrap';
import { useSession } from '../session/context';
import { useSettings } from '../settings/context';
import {
  DEFAULT_GAS_SETTINGS,
  clearLegacy,
  readLegacy,
  type GasSettings,
} from '../settings/storage';
import { HouseholdContext, type HouseholdValue } from './context';

type Kind = 'gas' | 'profile' | 'electricity';
const FRESH_MS = 60_000;

const clean = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

/**
 * Loads the household's settings for the active EMON and saves changes as they happen. There is
 * no local copy and no queue: a change that cannot be saved is undone and reported
 * (docs/design/2026-12-29-server-side-settings.md §5). Old values from this device are uploaded
 * once when the server has none (§6).
 */
export function HouseholdProvider({ children }: { children: ReactNode }) {
  const { state } = useSession();
  const { activeEmon } = useSettings();
  const client = useQueryClient();
  const enabled = state.status === 'ready' && activeEmon !== undefined;
  const key = useCallback((kind: Kind) => ['household', kind, activeEmon] as const, [activeEmon]);

  const options = { enabled, staleTime: FRESH_MS, refetchOnWindowFocus: true } as const;
  const gasQuery = useQuery({
    ...options,
    queryKey: key('gas'),
    queryFn: () => unwrap(api.getGasSettings()),
  });
  const profileQuery = useQuery({
    ...options,
    queryKey: key('profile'),
    queryFn: () => unwrap(api.getProfile()),
  });
  const electricityQuery = useQuery({
    ...options,
    queryKey: key('electricity'),
    queryFn: () => unwrap(api.getElectricitySettings()),
  });
  const loaded = gasQuery.isSuccess && profileQuery.isSuccess && electricityQuery.isSuccess;

  const [pending, setPending] = useState(0);
  const [failedFor, setFailedFor] = useState<string | undefined>(undefined);
  const saveFailed = failedFor !== undefined && failedFor === activeEmon;
  // Saves go out one after another, so the last change is the last write (last write wins).
  const chain = useRef<Promise<void>>(Promise.resolve());
  // Raised when a save fails: saves queued before it belong to a state that no longer exists.
  const epoch = useRef(0);
  // The value the server confirmed last, per resource: what comes back when a save fails.
  const confirmed = useRef(new Map<string, unknown>());

  // A new EMON starts clean.
  useEffect(() => {
    confirmed.current.clear();
  }, [activeEmon]);
  // What the server last said, as long as no change of ours is on its way.
  useEffect(() => {
    if (pending > 0) return;
    if (gasQuery.data) confirmed.current.set('gas', gasQuery.data);
    if (profileQuery.data) confirmed.current.set('profile', profileQuery.data);
    if (electricityQuery.data) confirmed.current.set('electricity', electricityQuery.data);
  }, [pending, gasQuery.data, profileQuery.data, electricityQuery.data]);

  const save = useCallback(
    <T,>(kind: Kind, next: T, send: () => Promise<ApiResult<{ updatedAt: string }>>) => {
      if (!loaded) {
        setFailedFor(activeEmon);
        return;
      }
      const queryKey = key(kind);
      const previous = confirmed.current.get(kind) ?? client.getQueryData(queryKey);
      const queuedIn = epoch.current;
      setFailedFor(undefined);
      client.setQueryData(queryKey, { settings: next, updatedAt: null });
      setPending((n) => n + 1);
      chain.current = chain.current.then(async () => {
        try {
          if (queuedIn !== epoch.current) return;
          const result = await send().catch(() => undefined);
          if (result?.ok) {
            confirmed.current.set(kind, { settings: next, updatedAt: result.data.updatedAt });
            if (kind !== 'electricity') {
              void client.invalidateQueries({ queryKey: ['gas-comparison'] });
              void client.invalidateQueries({ queryKey: ['electricity-comparison'] });
            }
          } else {
            epoch.current += 1;
            client.setQueryData(queryKey, previous);
            setFailedFor(activeEmon);
          }
        } finally {
          setPending((n) => n - 1);
        }
      });
    },
    [loaded, key, client, activeEmon],
  );

  const gasData = gasQuery.data;
  const profileData = profileQuery.data;
  const electricityData = electricityQuery.data;
  const gas: GasSettings = gasData?.settings ?? DEFAULT_GAS_SETTINGS;
  const body = useMemo<ProfileBody>(
    () => profileData?.settings ?? { profile: {}, details: {}, share: false },
    [profileData],
  );
  const thresholdKw = electricityData?.settings?.thresholdKw ?? DEFAULT_THRESHOLD_KW;

  // Upload what an earlier version kept on this device, once per EMON and only where the
  // server has nothing (server wins).
  const migrated = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!loaded || !activeEmon || migrated.current === activeEmon) return;
    migrated.current = activeEmon;
    const legacy = readLegacy();
    if (!legacy) return;
    const mine =
      legacy.gas !== undefined && (!legacy.gas.emonId || legacy.gas.emonId === activeEmon);
    const details = legacy.details[activeEmon];
    void (async () => {
      let ok = true;
      const put = async (
        kind: Kind,
        next: unknown,
        send: () => Promise<ApiResult<{ updatedAt: string }>>,
      ) => {
        const result = await send();
        if (result.ok) {
          const value = { settings: next, updatedAt: result.data.updatedAt };
          confirmed.current.set(kind, value);
          client.setQueryData(key(kind), value);
        } else ok = false;
      };
      if (mine && legacy.gas?.settings && gasData?.settings === null) {
        const settings = legacy.gas.settings;
        await put('gas', settings, () => api.saveGasSettings(settings));
      }
      if (mine || details) {
        const server = profileData?.settings ?? null;
        if (!server) {
          const next: ProfileBody = {
            profile: legacy.gas?.profile ?? {},
            details: details ?? {},
            share: mine ? legacy.gas?.share === true : false,
          };
          await put('profile', next, () => api.saveProfile(next));
        } else if (details && Object.keys(server.details).length === 0) {
          // The server adopted the profile of the old gas settings, but never had the details.
          const next = { ...server, details };
          await put('profile', next, () => api.saveProfile(next));
        }
      }
      const kw = legacy.thresholdKw;
      if (kw !== undefined && kw >= 0.5 && kw <= 25 && electricityData?.settings === null) {
        await put('electricity', { thresholdKw: kw }, () =>
          api.saveElectricitySettings({ thresholdKw: kw }),
        );
      }
      if (ok) clearLegacy(activeEmon, { gas: mine, threshold: true });
    })();
  }, [loaded, activeEmon, gasData, profileData, electricityData, client, key]);

  const setProfileBody = useCallback(
    (patch: Partial<ProfileBody>) => {
      const current = client.getQueryData<ProfileResponse>(key('profile'))?.settings ?? body;
      const next = { ...current, ...patch };
      save('profile', next, () => api.saveProfile(next));
    },
    [client, key, body, save],
  );

  const value = useMemo<HouseholdValue>(
    () => ({
      loaded,
      gas,
      profile: body.profile,
      details: body.details,
      share: body.share,
      thresholdKw,
      saving: pending > 0,
      saveFailed,
      setGas: (patch) => {
        const current = client.getQueryData<GasSettingsResponse>(key('gas'))?.settings ?? gas;
        const next = clean({ ...current, ...patch });
        save('gas', next, () => api.saveGasSettings(next));
      },
      setProfile: (profile: HouseholdProfile) => setProfileBody({ profile: clean(profile) }),
      setDetails: (details: ProfileDetails) => setProfileBody({ details: clean(details) }),
      setShare: (share) => setProfileBody({ share }),
      setThreshold: (kw) => {
        const next = { thresholdKw: kw };
        save('electricity', next, () => api.saveElectricitySettings(next));
      },
    }),
    [loaded, gas, body, thresholdKw, pending, saveFailed, client, key, save, setProfileBody],
  );

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}
