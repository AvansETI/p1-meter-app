import {
  API_BASE,
  CapabilitiesSchema,
  ElectricityAnalysisSchema,
  ElectricityComparisonSchema,
  GasSeriesSchema,
  HistorySchema,
  HistoryPricesSchema,
  TariffsResponseSchema,
  BatterySettingsResponseSchema,
  BatterySimulationSchema,
  BatterySensitivitySchema,
  type BatterySettings,
  type BatterySettingsResponse,
  type BatterySimulation,
  type BatterySensitivity,
  type BatterySensitivityQuery,
  SolarSettingsResponseSchema,
  SolarSimulationSchema,
  type SolarSettings,
  type SolarSettingsResponse,
  type SolarSimulation,
  CostsTodaySchema,
  TariffVersionSchema,
  LiveSnapshotSchema,
  LogsResponseSchema,
  RecentSeriesSchema,
  PriceSeriesSchema,
  StatsResponseSchema,
  LiveRangeSchema,
  TodayTotalsSchema,
  ErrorResponseSchema,
  GasAnalysisSchema,
  GasComparisonSchema,
  GasHourlySchema,
  GasSettingsResponseSchema,
  GasSettingsSavedSchema,
  ElectricitySettingsResponseSchema,
  ProfileResponseSchema,
  ProfileSavedSchema,
  type ElectricitySettings,
  type ElectricitySettingsResponse,
  type ProfileBody,
  type ProfileResponse,
  type ProfileSaved,
  SESSION_HEADER,
  VERSION_HEADER,
  SessionResponseSchema,
  PresetTableSchema,
  NameResponseSchema,
  type ApiErrorCode,
  type ElectricityAnalysis,
  type ElectricityComparison,
  type HouseholdProfile,
  type NameResponse,
  type Capabilities,
  type GasSeries,
  type History,
  type HistoryPrices,
  type TariffProfiles,
  type CostsToday,
  type TariffsResponse,
  type TariffVersion,
  type Period,
  type LiveSnapshot,
  type LogLevel,
  type LogsResponse,
  type RecentSeries,
  type PriceSeries,
  type LiveRange,
  type TodayTotals,
  type SessionResponse,
  type StatsResponse,
  type GasAnalysis,
  type GasAnalysisQuery,
  type GasComparison,
  type GasHourly,
  GasProfileSchema,
  HouseholdProfileSchema,
  type GasProfile,
  type GasSettingsResponse,
  type GasSettingsSaved,
  type GasSharedSettings,
  type PresetTable,
} from '@p1/shared';
import { z } from 'zod';
import { reportServerVersion } from '../pwa/serverVersion';

/** Query string of the profile; empty fields are left out. */
function profileQuery(profile: GasProfile): string {
  // Only the CBS fields: the flags (ev, heat pump, battery) have no class there.
  return new URLSearchParams(
    Object.entries(GasProfileSchema.parse(profile)).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    ),
  ).toString();
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiErrorCode };

async function call<T>(
  path: string,
  init: RequestInit,
  schema: z.ZodType<T>,
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch {
    return { ok: false, error: 'upstream_unavailable' };
  }
  reportServerVersion(res.headers.get(VERSION_HEADER));
  const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (res.ok) {
    const parsed = schema.safeParse(body);
    return parsed.success
      ? { ok: true, data: parsed.data }
      : { ok: false, error: 'upstream_unavailable' };
  }
  const error = ErrorResponseSchema.safeParse(body);
  if (error.success) return { ok: false, error: error.data.error };
  return { ok: false, error: res.status === 429 ? 'rate_limited' : 'upstream_unavailable' };
}

export type PresetKind = 'national' | 'suppliers' | 'grids';

export interface FieldError {
  path: string;
  message: string;
}

/** Result of an admin write: field errors on 400, the preset ids still using it on 409. */
export type AdminWriteResult =
  { ok: true } | { ok: false; error: ApiErrorCode; fields?: FieldError[]; usedBy?: string[] };

const AdminErrorSchema = z.object({
  error: z.string(),
  fields: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  usedBy: z.array(z.string()).optional(),
});

async function adminWrite(path: string, init: RequestInit): Promise<AdminWriteResult> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, credentials: 'same-origin' });
  } catch {
    return { ok: false, error: 'upstream_unavailable' };
  }
  if (res.ok) return { ok: true };
  const body = AdminErrorSchema.safeParse(await res.json().catch(() => undefined));
  const { fields, usedBy } = body.success ? body.data : {};
  const known = ErrorResponseSchema.safeParse(body.success ? { error: body.data.error } : {});
  const error: ApiErrorCode = known.success
    ? known.data.error
    : res.status === 429
      ? 'rate_limited'
      : 'upstream_unavailable';
  return { ok: false, error, fields, usedBy };
}

/** `?date=YYYY-MM-DD` for a past day on the Live tab (#119); empty for today. */
const dateQuery = (date?: string) => (date ? `?date=${date}` : '');

const JSON_HEADERS = { 'content-type': 'application/json' };

/**
 * Talks to the API. Holds the session in memory and, when the API has forgotten it
 * (restart, expiry), silently opens a new one for the stored EMON ID and retries once.
 */
export class ApiClient {
  private sessionId: string | undefined;
  private emonId: string | undefined;
  private opening: Promise<ApiResult<SessionResponse>> | undefined;

  async openSession(emonId: string): Promise<ApiResult<SessionResponse>> {
    const result = await call(
      '/session',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emonId }),
      },
      SessionResponseSchema,
    );
    if (result.ok) {
      this.sessionId = result.data.sessionId;
      this.emonId = result.data.signature;
    }
    return result;
  }

  /** Opens a session once for concurrent callers. */
  ensureSession(emonId: string): Promise<ApiResult<SessionResponse>> {
    this.opening ??= this.openSession(emonId).finally(() => (this.opening = undefined));
    return this.opening;
  }

  /** Active users and meter kits (#63); public, no session needed. */
  getStats(): Promise<ApiResult<StatsResponse>> {
    return call('/stats', {}, StatsResponseSchema);
  }

  getCapabilities(): Promise<ApiResult<Capabilities>> {
    return this.authorized('/capabilities', {}, CapabilitiesSchema);
  }

  getLive(): Promise<ApiResult<LiveSnapshot>> {
    return this.authorized('/live', {}, LiveSnapshotSchema);
  }

  getToday(date?: string): Promise<ApiResult<TodayTotals>> {
    return this.authorized(`/live/today${dateQuery(date)}`, {}, TodayTotalsSchema);
  }

  getCostsToday(date?: string): Promise<ApiResult<CostsToday>> {
    return this.authorized(`/costs/today${dateQuery(date)}`, {}, CostsTodaySchema);
  }

  getTariffs(): Promise<ApiResult<TariffsResponse>> {
    return this.authorized('/tariffs', {}, TariffsResponseSchema);
  }

  /** Saves if `version` is still current; otherwise the result is `conflict`. */
  saveTariffs(profiles: TariffProfiles, version: number): Promise<ApiResult<TariffsResponse>> {
    return this.authorized(
      '/tariffs',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': String(version) },
        body: JSON.stringify({ profiles }),
      },
      TariffsResponseSchema,
    );
  }

  getTariffVersions(): Promise<ApiResult<TariffVersion[]>> {
    return this.authorized('/tariffs/versions', {}, TariffVersionSchema.array());
  }

  restoreTariffVersion(version: number): Promise<ApiResult<TariffsResponse>> {
    return this.authorized(
      `/tariffs/versions/${version}/restore`,
      { method: 'POST' },
      TariffsResponseSchema,
    );
  }

  /** Deletes a version against the current version `current` (#91). */
  deleteTariffVersion(version: number, current: number): Promise<ApiResult<TariffsResponse>> {
    return this.authorized(
      `/tariffs/versions/${version}`,
      { method: 'DELETE', headers: { 'if-match': String(current) } },
      TariffsResponseSchema,
    );
  }

  getBatterySettings(): Promise<ApiResult<BatterySettingsResponse>> {
    return this.authorized('/battery/settings', {}, BatterySettingsResponseSchema);
  }

  /** Saves if `version` is still current (0 for the first save); otherwise `conflict`. */
  saveBatterySettings(
    settings: BatterySettings,
    version: number,
  ): Promise<ApiResult<BatterySettingsResponse>> {
    return this.authorized(
      '/battery/settings',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': String(version) },
        body: JSON.stringify(settings),
      },
      BatterySettingsResponseSchema,
    );
  }

  getBatterySimulation(): Promise<ApiResult<BatterySimulation>> {
    return this.authorized('/battery/simulation', {}, BatterySimulationSchema);
  }

  getBatterySensitivity(query: BatterySensitivityQuery): Promise<ApiResult<BatterySensitivity>> {
    const params = new URLSearchParams(query).toString();
    return this.authorized(`/battery/sensitivity?${params}`, {}, BatterySensitivitySchema);
  }

  getSolarSettings(): Promise<ApiResult<SolarSettingsResponse>> {
    return this.authorized('/solar/settings', {}, SolarSettingsResponseSchema);
  }

  /** Saves if `version` is still current (0 for the first save); otherwise `conflict`. */
  saveSolarSettings(
    settings: SolarSettings,
    version: number,
  ): Promise<ApiResult<SolarSettingsResponse>> {
    return this.authorized(
      '/solar/settings',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': String(version) },
        body: JSON.stringify(settings),
      },
      SolarSettingsResponseSchema,
    );
  }

  /** `station`: the weather station picked on this device, if any. */
  getSolarSimulation(station?: number): Promise<ApiResult<SolarSimulation>> {
    const query = station === undefined ? '' : `?station=${station}`;
    return this.authorized(`/solar/simulation${query}`, {}, SolarSimulationSchema);
  }

  getHistory(period: Period, date: string): Promise<ApiResult<History>> {
    const query = new URLSearchParams({ period, date }).toString();
    return this.authorized(`/history?${query}`, {}, HistorySchema);
  }

  getHistoryPrices(period: Period, date: string): Promise<ApiResult<HistoryPrices>> {
    const query = new URLSearchParams({ period, date }).toString();
    return this.authorized(`/history/prices?${query}`, {}, HistoryPricesSchema);
  }

  getGas(date?: string): Promise<ApiResult<GasSeries>> {
    return this.authorized(`/live/gas${dateQuery(date)}`, {}, GasSeriesSchema);
  }

  getGasAnalysis(query: GasAnalysisQuery): Promise<ApiResult<GasAnalysis>> {
    const params = new URLSearchParams(
      Object.entries(query).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, String(value)]],
      ),
    ).toString();
    return this.authorized(`/gas/analysis?${params}`, {}, GasAnalysisSchema);
  }

  getElectricityAnalysis(threshold?: number): Promise<ApiResult<ElectricityAnalysis>> {
    const params = threshold === undefined ? '' : `?threshold=${threshold}`;
    return this.authorized(`/electricity/analysis${params}`, {}, ElectricityAnalysisSchema);
  }

  /** Own yearly import and the CBS figures for the profile, all fields (design §6). */
  getElectricityComparison(
    profile: HouseholdProfile,
    homeChargingKwh?: number,
  ): Promise<ApiResult<ElectricityComparison>> {
    const entries = Object.entries(HouseholdProfileSchema.parse(profile)).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    );
    if (homeChargingKwh !== undefined) entries.push(['homeChargingKwh', String(homeChargingKwh)]);
    const query = new URLSearchParams(entries).toString();
    return this.authorized(`/electricity/comparison?${query}`, {}, ElectricityComparisonSchema);
  }

  getGasHourly(station: number): Promise<ApiResult<GasHourly>> {
    return this.authorized(`/gas/hourly?station=${station}`, {}, GasHourlySchema);
  }

  getGasComparison(profile: GasProfile): Promise<ApiResult<GasComparison>> {
    return this.authorized(`/gas/comparison?${profileQuery(profile)}`, {}, GasComparisonSchema);
  }

  /** Gas analysis settings shared by every device of the household. */
  getGasSettings(): Promise<ApiResult<GasSettingsResponse>> {
    return this.authorized('/gas/settings', {}, GasSettingsResponseSchema);
  }

  saveGasSettings(settings: GasSharedSettings): Promise<ApiResult<GasSettingsSaved>> {
    return this.authorized(
      '/gas/settings',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings }),
      },
      GasSettingsSavedSchema,
    );
  }

  /** Household profile with details and the sharing switch (docs/design/2026-12-29-server-side-settings.md). */
  getProfile(): Promise<ApiResult<ProfileResponse>> {
    return this.authorized('/profile', {}, ProfileResponseSchema);
  }

  saveProfile(body: ProfileBody): Promise<ApiResult<ProfileSaved>> {
    return this.authorized(
      '/profile',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      ProfileSavedSchema,
    );
  }

  getElectricitySettings(): Promise<ApiResult<ElectricitySettingsResponse>> {
    return this.authorized('/electricity/settings', {}, ElectricitySettingsResponseSchema);
  }

  saveElectricitySettings(settings: ElectricitySettings): Promise<ApiResult<ProfileSaved>> {
    return this.authorized(
      '/electricity/settings',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings }),
      },
      ProfileSavedSchema,
    );
  }

  getName(): Promise<ApiResult<NameResponse>> {
    return this.authorized('/name', {}, NameResponseSchema);
  }

  /** Sets the name of the active EMON; an empty name removes it. */
  putName(name: string): Promise<ApiResult<NameResponse>> {
    return this.authorized(
      '/name',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      },
      NameResponseSchema,
    );
  }

  /**
   * Sets the name of another EMON than the active one: a one-off session for it, so the active
   * session and the cached data stay untouched (docs/design/2026-12-08-multiple-emons.md §4a).
   */
  async putNameFor(emonId: string, name: string): Promise<ApiResult<NameResponse>> {
    const opened = await call(
      '/session',
      { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ emonId }) },
      SessionResponseSchema,
    );
    if (!opened.ok) return opened;
    const id = opened.data.sessionId;
    const result = await call(
      '/name',
      {
        method: 'PUT',
        headers: { ...JSON_HEADERS, [SESSION_HEADER]: id },
        body: JSON.stringify({ name }),
      },
      NameResponseSchema,
    );
    void fetch(`${API_BASE}/session`, {
      method: 'DELETE',
      headers: { [SESSION_HEADER]: id },
    }).catch(() => undefined);
    return result;
  }

  /** Presets for the period editor; public (#94). */
  getPresets(): Promise<ApiResult<PresetTable>> {
    return call('/presets', {}, PresetTableSchema);
  }

  /** Admin login; the session lives in an httpOnly cookie, never in the app (#94). */
  async adminLogin(password: string): Promise<boolean> {
    const result = await adminWrite('/admin/login', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ password }),
    });
    return result.ok;
  }

  async adminSession(): Promise<boolean> {
    const result = await adminWrite('/admin/session', {});
    return result.ok;
  }

  async adminLogout(): Promise<void> {
    await adminWrite('/admin/logout', { method: 'POST' });
  }

  /** Creates or replaces one preset; `id` is the year for national values. */
  savePreset(kind: PresetKind, id: string | number, preset: unknown): Promise<AdminWriteResult> {
    return adminWrite(`/admin/presets/${kind}/${encodeURIComponent(String(id))}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify(preset),
    });
  }

  deletePreset(kind: PresetKind, id: string | number): Promise<AdminWriteResult> {
    return adminWrite(`/admin/presets/${kind}/${encodeURIComponent(String(id))}`, {
      method: 'DELETE',
    });
  }

  getRecent(date?: string): Promise<ApiResult<RecentSeries>> {
    return this.authorized(`/live/recent${dateQuery(date)}`, {}, RecentSeriesSchema);
  }

  getPrices(date?: string): Promise<ApiResult<PriceSeries>> {
    return this.authorized(`/live/prices${dateQuery(date)}`, {}, PriceSeriesSchema);
  }

  /** First day with data, for the Live date picker (#119). */
  getLiveRange(): Promise<ApiResult<LiveRange>> {
    return this.authorized('/live/range', {}, LiveRangeSchema);
  }

  /** One page of kit logs, newest first; `before` is the `nextBefore` of the previous page. */
  getLogs(query: {
    minLevel: LogLevel;
    from: string;
    to: string;
    before?: string;
    limit?: number;
  }): Promise<ApiResult<LogsResponse>> {
    const params = new URLSearchParams(
      Object.entries(query).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, String(value)]],
      ),
    ).toString();
    return this.authorized(`/logs?${params}`, {}, LogsResponseSchema);
  }

  /** URL of the log event stream; only entries newer than `after` are delivered. */
  logStreamUrl(after?: string): string | undefined {
    if (!this.sessionId) return undefined;
    const params = new URLSearchParams({ session: this.sessionId });
    if (after) params.set('after', after);
    return `${API_BASE}/logs/stream?${params.toString()}`;
  }

  /** URL of the live event stream; EventSource cannot send headers, so the session is a query parameter. */
  streamUrl(): string | undefined {
    return this.sessionId
      ? `${API_BASE}/live/stream?session=${encodeURIComponent(this.sessionId)}`
      : undefined;
  }

  async closeSession(): Promise<void> {
    const id = this.sessionId;
    this.sessionId = undefined;
    this.emonId = undefined;
    if (id)
      await fetch(`${API_BASE}/session`, {
        method: 'DELETE',
        headers: { [SESSION_HEADER]: id },
      }).catch(() => undefined);
  }

  private async authorized<T>(
    path: string,
    init: RequestInit,
    schema: z.ZodType<T>,
  ): Promise<ApiResult<T>> {
    const send = () =>
      call(
        path,
        { ...init, headers: { ...init.headers, [SESSION_HEADER]: this.sessionId ?? '' } },
        schema,
      );
    const first = await send();
    if (first.ok || first.error !== 'session_expired' || !this.emonId) return first;
    const reopened = await this.ensureSession(this.emonId);
    return reopened.ok ? send() : { ok: false, error: reopened.error };
  }
}

export const api = new ApiClient();
