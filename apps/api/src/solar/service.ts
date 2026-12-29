import {
  activeCompare,
  addDays,
  formatPlainDate,
  stationByCode,
  type PlainDate,
  type SolarSettings,
  type SolarSimulation,
  type SolarSimulationQuery,
  type SolarYieldBasis,
  type BatteryStrategyId,
  type TariffPeriod,
  type Capabilities,
} from '@p1/shared';
import { physicsOf } from '../battery/executor';
import { BatteryService, dynamicOn, NoSettings, quoteOn, withOverrides } from '../battery/service';
import { simulateDays, type SimulatedDay } from '../battery/simulate';
import { STRATEGIES } from '../battery/strategies';
import type { DayUsage } from '../costs/engine';
import type { SolarRepository } from '../db/solar';
import type { TariffRepository } from '../db/tariffs';
import { zonedDate } from '../time';
import { optionResult, solarDayRows, withProduction } from './results';
import {
  joulePerCm2ToKwhPerM2,
  measuredProductionKwh,
  measuredQuarters,
  orientationFactor,
  standardProductionKwh,
} from './yield';

export { NoSettings };

const HOUR_MS = 3_600_000;
const QUARTER_MS = 900_000;
const key = (date: PlainDate) => formatPlainDate(date);

/** What the service needs from the weather data: the household's station and its radiation. */
export interface RadiationSource {
  /** The station picked by hand, else that of the household's postcode region; starts fetching its data. */
  stationOf(signature: string, picked?: number): number | undefined;
  /** Hour start (ms) → global radiation in J/cm² for the hours starting in [from, to). */
  hours(station: number, from: Date, to: Date): Promise<Map<number, number>>;
}

/** Production in kWh per quarter of one day, and how much of it came from the standard profile. */
function productionOf(
  day: DayUsage,
  settings: SolarSettings,
  measured: { lat: number; lon: number; hours: Map<number, number> } | null,
  planeCache: Map<number, number[]>,
  tally: { measured: number; standard: number },
): number[] {
  return day.quarters.map((q) => {
    if (!q) return 0;
    const hourStart = Math.floor(q.start / HOUR_MS) * HOUR_MS;
    const joules = measured?.hours.get(hourStart);
    if (measured && joules !== undefined) {
      let plane = planeCache.get(hourStart);
      if (!plane) {
        plane = measuredQuarters(
          { startMs: hourStart, ghiKwh: joulePerCm2ToKwhPerM2(joules) },
          measured,
          settings.azimuthDegrees,
          settings.tiltDegrees,
        );
        planeCache.set(hourStart, plane);
      }
      const kwh = measuredProductionKwh(
        plane[Math.floor((q.start - hourStart) / QUARTER_MS)] ?? 0,
        settings,
      );
      if (kwh > 0) tally.measured++;
      return kwh;
    }
    const kwh = standardProductionKwh(q.start, settings);
    if (kwh > 0) tally.standard++;
    return kwh;
  });
}

/** Simulates planned solar panels over past data (docs/design/2026-12-23-solar-panels.md §4, §5). */
export class SolarService {
  constructor(
    /** Range, usage loading and caching are the battery service's. */
    private readonly helper: BatteryService,
    private readonly tariffs: TariffRepository,
    private readonly solar: SolarRepository,
    private readonly radiation: RadiationSource,
  ) {}

  simulation(
    signature: string,
    capabilities: Capabilities,
    query: SolarSimulationQuery,
    now = Date.now(),
  ): Promise<SolarSimulation> {
    const saved = this.solar.get(signature);
    if (!saved.settings) return Promise.reject(new NoSettings());
    const tariffVersion = this.tariffs.get(signature).version;
    const cacheKey = JSON.stringify([
      'solar',
      signature,
      saved.version,
      tariffVersion,
      key(zonedDate(new Date(now))),
      query.from ?? null,
      query.to ?? null,
      query.station ?? null,
    ]);
    return this.helper.cached(cacheKey, now, () =>
      this.compute(
        signature,
        capabilities,
        query,
        saved.settings!,
        saved.version,
        tariffVersion,
        now,
      ),
    );
  }

  private async compute(
    signature: string,
    capabilities: Capabilities,
    query: SolarSimulationQuery,
    settings: SolarSettings,
    settingsVersion: number,
    tariffVersion: number,
    now: number,
  ): Promise<SolarSimulation> {
    const range = await this.helper.range(signature, query, now);
    const profiles = this.tariffs.get(signature).profiles;
    const compare = activeCompare(profiles);
    const sets: Array<['own' | 'compare', typeof profiles.own.periods]> = [
      ['own', profiles.own.periods],
    ];
    if (compare) sets.push(['compare', compare.periods]);
    const factor = orientationFactor(settings.azimuthDegrees, settings.tiltDegrees);

    const station =
      settings.yieldSource === 'station'
        ? this.radiation.stationOf(signature, query.station)
        : undefined;
    const emptyBasis = (from: string, to: string, yieldBasis: SolarYieldBasis) => ({
      from,
      to,
      skippedDays: [],
      settingsVersion,
      tariffVersion,
      yield: yieldBasis,
      orientationFactor: factor,
    });
    const standardReason = (): SolarYieldBasis => ({
      kind: 'standard',
      reason: settings.yieldSource === 'standard' ? 'chosen' : 'no-station',
    });
    if (!range || key(range.from) > key(range.to)) {
      const day = key(addDays(zonedDate(new Date(now)), -1));
      return {
        basis: emptyBasis(day, day, standardReason()),
        profiles: sets.map(([profile, periods]) => ({
          profile,
          dynamic: periods.some((p) => p.electricity.type === 'dynamic'),
          ...(periods.length === 0 && { unknown: 'no-tariff' as const }),
          scenarios: [],
        })),
      };
    }

    const { usage, skippedDays, skipped } = await this.helper.load(
      signature,
      capabilities,
      range,
      sets.map(([, periods]) => periods),
      now,
    );

    // Measured radiation of the station when there is any; otherwise the standard profile.
    const first = usage[0]!.quarters.find((q) => q)?.start ?? Date.now();
    const point = station !== undefined ? stationByCode(station) : undefined;
    const hours =
      point && station !== undefined
        ? await this.radiation.hours(
            station,
            new Date(Math.floor(first / HOUR_MS) * HOUR_MS - 2 * HOUR_MS),
            new Date(now),
          )
        : new Map<number, number>();
    const measured = point && hours.size > 0 ? { lat: point.lat, lon: point.lon, hours } : null;
    const tally = { measured: 0, standard: 0 };
    const planeCache = new Map<number, number[]>();
    const productions = usage.map((day) =>
      skipped.has(key(day.date)) ? [] : productionOf(day, settings, measured, planeCache, tally),
    );
    const afterPanels = usage.map((day, i) => withProduction(day, productions[i]!));
    const yieldBasis: SolarYieldBasis =
      measured && station !== undefined
        ? {
            kind: 'station',
            station,
            standardShare: tally.standard / Math.max(1, tally.standard + tally.measured),
          }
        : {
            kind: 'standard',
            reason:
              settings.yieldSource === 'standard'
                ? 'chosen'
                : station === undefined
                  ? 'no-station'
                  : 'no-radiation',
          };

    // Without a battery the flows after the panels are final.
    const noBattery: SimulatedDay[] = afterPanels.map((usage) => ({
      usage,
      chargedKwh: 0,
      deliveredKwh: 0,
    }));
    // The battery sees a household with the net flows; plans depend on the tariff (dynamic or
    // not), and the price-aware one also on the scenario, as on the battery page.
    const physics = settings.battery ? physicsOf(settings.battery) : undefined;
    const ids = Object.keys(STRATEGIES) as BatteryStrategyId[];
    const memo = new Map<string, SimulatedDay[]>();
    const simulate = (
      id: BatteryStrategyId,
      profile: string,
      periods: TariffPeriod[],
      effective: TariffPeriod[],
      netMetering: boolean,
    ) => {
      const def = STRATEGIES[id];
      const memoKey =
        !def.plan && !def.selfPlan ? id : `${id}|${profile}|${def.selfPlan ? netMetering : ''}`;
      let days = memo.get(memoKey);
      if (!days) {
        days = simulateDays(
          afterPanels,
          physics!,
          def,
          skipped,
          (d) => key(d.date),
          dynamicOn(periods),
          def.selfPlan ? quoteOn(effective, netMetering) : undefined,
        );
        memo.set(memoKey, days);
      }
      return days;
    };

    return {
      basis: { ...emptyBasis(key(range.from), key(range.to), yieldBasis), skippedDays },
      profiles: sets.map(([profile, periods]) => {
        const dynamic = periods.some((p) => p.electricity.type === 'dynamic');
        if (periods.length === 0) {
          return { profile, dynamic, unknown: 'no-tariff' as const, scenarios: [] };
        }
        return {
          profile,
          dynamic,
          scenarios: [true, false].map((netMetering) => {
            const effective = netMetering
              ? periods
              : withOverrides(periods, settings.battery?.scenario);
            const options = [
              { id: 'panels' as const, days: noBattery, cost: settings.priceEur },
              ...(settings.battery
                ? ids.map((id) => ({
                    id,
                    days: simulate(id, profile, periods, effective, netMetering),
                    cost: settings.priceEur + settings.battery!.purchaseEur,
                  }))
                : []),
            ].map(({ id, days, cost }) => {
              const rows = solarDayRows(usage, productions, days, effective, netMetering, skipped);
              return optionResult(id, rows, range.to, cost);
            });
            return {
              netMetering,
              baselineLast12Eur: options[0]!.baselineLast12Eur,
              options: options.map((o) => o.option),
            };
          }),
        };
      }),
    };
  }
}
