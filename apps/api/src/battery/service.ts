import {
  addDays,
  activeCompare,
  formatPlainDate,
  periodOn,
  parsePlainDate,
  type BatterySettings,
  type BatterySensitivity,
  type BatterySensitivityQuery,
  type BatterySimulation,
  type BatterySimulationQuery,
  type BatteryStrategyId,
  type BatteryWarning,
  type Capabilities,
  type PlainDate,
  type TariffPeriod,
} from '@p1/shared';
import type { CostService } from '../costs/service';
import type { HouseholdDataSource } from '../data/source';
import type { BatteryRepository } from '../db/battery';
import type { TariffRepository } from '../db/tariffs';
import { zonedDate } from '../time';
import { physicsOf } from './executor';
import { marginalPrices } from '../costs/engine';
import { dayRows, last12, LAST12_DAYS, payback, strategyResult } from './results';
import { simulateDays, skipReason, type SkipReason } from './simulate';
import { STRATEGIES } from './strategies';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Longest run, days (about 8 years). */
const MAX_DAYS = 3000;

export class InvalidRange extends Error {
  override name = 'InvalidRange';
}
export class ProfileNotFound extends Error {
  override name = 'ProfileNotFound';
}
export class NoSettings extends Error {
  override name = 'NoSettings';
}

/** Capacities and efficiencies tried next to the saved ones (design §6.2). */
export const CAPACITY_LADDER_KWH = [2, 5, 10, 15];
export const EFFICIENCY_LADDER_PERCENT = [80, 85, 90, 95];
const ladder = (own: number, steps: number[]) =>
  [...new Set([own, ...steps])].sort((a, b) => a - b);
/** The purchase price scales linearly with the nominal capacity. */
const priceFor = (settings: BatterySettings, capacityKwh: number) =>
  (settings.purchaseEur / settings.capacityKwh) * capacityKwh;

const plain = (value: string): PlainDate => parsePlainDate(value)!;
const key = (date: PlainDate) => formatPlainDate(date);

/** Marginal prices per quarter for the price-aware plan, from the tariff in force that day. */
export const quoteOn =
  (periods: TariffPeriod[], netMetering: boolean) =>
  (day: { date: PlainDate }, quarter: { price?: number }) => {
    const period = periodOn(periods, key(day.date));
    return period && quarter.price !== undefined
      ? marginalPrices(period, quarter.price, netMetering)
      : undefined;
  };

/** Days on which the import price follows the market; only then do prices drive a plan. */
export const dynamicOn = (periods: TariffPeriod[]) => (day: { date: PlainDate }) =>
  periodOn(periods, key(day.date))?.electricity.type === 'dynamic';

/** Applies the scenario export overrides to a copy of the periods (design §3, §4.5). */
export function withOverrides(
  periods: TariffPeriod[],
  scenario: BatterySettings['scenario'],
): TariffPeriod[] {
  if (!scenario) return periods;
  return periods.map((period) => ({
    ...period,
    export: {
      ...period.export,
      ...(scenario.compensationPerKwh !== undefined &&
        period.electricity.type !== 'dynamic' && {
          compensationPerKwh: scenario.compensationPerKwh,
        }),
      ...(scenario.feePerKwh !== undefined && { feePerKwh: scenario.feePerKwh }),
    },
  }));
}

/** Simulates a virtual home battery over past data (docs/design/2026-12-23-home-battery.md). */
export class BatteryService {
  private readonly cache = new Map<string, { expires: number; run: Promise<unknown> }>();

  constructor(
    private readonly source: Pick<HouseholdDataSource, 'firstPoint'>,
    private readonly costs: Pick<CostService, 'usage'>,
    private readonly tariffs: TariffRepository,
    private readonly battery: BatteryRepository,
  ) {}

  /** Local range: default from the first data up to yesterday. `InvalidRange` for nonsense. */
  async range(
    signature: string,
    query: BatterySimulationQuery,
    now: number,
  ): Promise<{ from: PlainDate; to: PlainDate } | null> {
    const yesterday = addDays(zonedDate(new Date(now)), -1);
    const to = query.to ? plain(query.to) : yesterday;
    if (query.from && key(plain(query.from)) > key(to)) throw new InvalidRange();
    if (key(to) > key(yesterday)) throw new InvalidRange();
    const first = await this.source.firstPoint(signature);
    if (!first) return null;
    const firstDay = zonedDate(first);
    const from = query.from ? plain(query.from) : firstDay;
    const length =
      (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) /
        DAY_MS +
      1;
    if (length > MAX_DAYS) throw new InvalidRange();
    return { from: key(from) < key(firstDay) ? firstDay : from, to };
  }

  /** Cached until the next full hour; concurrent requests share one run. */
  simulation(
    signature: string,
    capabilities: Capabilities,
    query: BatterySimulationQuery,
    now = Date.now(),
  ): Promise<BatterySimulation> {
    const settings = this.battery.get(signature);
    if (!settings.settings) return Promise.reject(new NoSettings());
    const tariffVersion = this.tariffs.get(signature).version;
    const cacheKey = JSON.stringify([
      signature,
      settings.version,
      tariffVersion,
      key(zonedDate(new Date(now))),
      query.from ?? null,
      query.to ?? null,
    ]);
    return this.cached(cacheKey, now, () =>
      this.compute(
        signature,
        capabilities,
        query,
        settings.settings!,
        settings.version,
        tariffVersion,
        now,
      ),
    );
  }

  /** Cached until the next full hour; concurrent requests share one run. */
  cached<T>(cacheKey: string, now: number, make: () => Promise<T>): Promise<T> {
    for (const [k, v] of this.cache) if (v.expires <= now) this.cache.delete(k);
    const hit = this.cache.get(cacheKey);
    if (hit) return hit.run as Promise<T>;
    const run = make();
    this.cache.set(cacheKey, { expires: (Math.floor(now / HOUR_MS) + 1) * HOUR_MS, run });
    run.catch(() => this.cache.delete(cacheKey));
    return run;
  }

  /** Quarter-hour usage with prices for a range, and the days that are skipped (§4.4). */
  async load(
    signature: string,
    capabilities: Capabilities,
    range: { from: PlainDate; to: PlainDate },
    periodSets: TariffPeriod[][],
    now: number,
  ) {
    const days: PlainDate[] = [];
    for (let d = range.from; key(d) <= key(range.to); d = addDays(d, 1)) days.push(d);
    const usage = await this.costs.usage(signature, capabilities, days, now);
    const skippedDays: Array<{ day: string; reason: SkipReason }> = [];
    for (const day of usage) {
      const reason = skipReason(day, periodSets);
      if (reason) skippedDays.push({ day: key(day.date), reason });
    }
    return { usage, skippedDays, skipped: new Set(skippedDays.map((s) => s.day)) };
  }

  /**
   * Payback for other capacities and round-trip efficiencies, for one strategy, scenario and
   * tariff profile over the last 365 days (design §6.2). `ProfileNotFound` for an absent
   * comparison profile.
   */
  sensitivity(
    signature: string,
    capabilities: Capabilities,
    query: BatterySensitivityQuery,
    now = Date.now(),
  ): Promise<BatterySensitivity> {
    const saved = this.battery.get(signature);
    if (!saved.settings) return Promise.reject(new NoSettings());
    const stored = this.tariffs.get(signature);
    const cacheKey = JSON.stringify([
      'sensitivity',
      signature,
      saved.version,
      stored.version,
      key(zonedDate(new Date(now))),
      query.strategy,
      query.scenario,
      query.profile,
    ]);
    return this.cached(cacheKey, now, () =>
      this.computeSensitivity(signature, capabilities, query, saved.settings!, now),
    );
  }

  private async computeSensitivity(
    signature: string,
    capabilities: Capabilities,
    query: BatterySensitivityQuery,
    settings: BatterySettings,
    now: number,
  ): Promise<BatterySensitivity> {
    const profiles = this.tariffs.get(signature).profiles;
    const periods =
      query.profile === 'own' ? profiles.own.periods : activeCompare(profiles)?.periods;
    if (!periods) throw new ProfileNotFound();
    const netMetering = query.scenario === 'net-metering';
    const effective = netMetering ? periods : withOverrides(periods, settings.scenario);

    const capacities = ladder(settings.capacityKwh, CAPACITY_LADDER_KWH);
    const efficiencies = ladder(settings.roundTripEfficiencyPercent, EFFICIENCY_LADDER_PERCENT);
    const result: BatterySensitivity = {
      strategy: query.strategy,
      scenario: query.scenario,
      profile: query.profile,
      own: {
        capacityKwh: settings.capacityKwh,
        efficiencyPercent: settings.roundTripEfficiencyPercent,
      },
      capacities,
      efficiencies,
      cells: [],
    };
    const yesterday = addDays(zonedDate(new Date(now)), -1);
    const range = await this.range(
      signature,
      { from: key(addDays(yesterday, -(LAST12_DAYS - 1))) },
      now,
    );
    if (!range || periods.length === 0) {
      for (const capacityKwh of capacities) {
        for (const efficiencyPercent of efficiencies) {
          result.cells.push({
            capacityKwh,
            efficiencyPercent,
            purchaseEur: priceFor(settings, capacityKwh),
            yieldEur: null,
            payback: { state: 'not-enough-data' },
          });
        }
      }
      return result;
    }

    const own = this.tariffs.get(signature).profiles;
    const periodSets = [
      own.own.periods,
      ...(activeCompare(own) ? [activeCompare(own)!.periods] : []),
    ];
    const { usage, skipped } = await this.load(signature, capabilities, range, periodSets, now);
    for (const capacityKwh of capacities) {
      for (const efficiencyPercent of efficiencies) {
        // One cell is CPU work: let other requests in between.
        await new Promise((resolve) => setImmediate(resolve));
        const variant: BatterySettings = {
          ...settings,
          capacityKwh,
          roundTripEfficiencyPercent: efficiencyPercent,
        };
        const physics = physicsOf(variant);
        const simulated = simulateDays(
          usage,
          physics,
          STRATEGIES[query.strategy],
          skipped,
          (d) => key(d.date),
          dynamicOn(periods),
          quoteOn(effective, netMetering),
        );
        const rows = dayRows(usage, simulated, effective, netMetering, skipped);
        const window = last12(rows, range.to);
        const purchaseEur = priceFor(settings, capacityKwh);
        result.cells.push({
          capacityKwh,
          efficiencyPercent,
          purchaseEur,
          yieldEur: window?.yieldEur ?? null,
          payback: payback(window, purchaseEur),
        });
      }
    }
    return result;
  }

  private async compute(
    signature: string,
    capabilities: Capabilities,
    query: BatterySimulationQuery,
    settings: BatterySettings,
    settingsVersion: number,
    tariffVersion: number,
    now: number,
  ): Promise<BatterySimulation> {
    const range = await this.range(signature, query, now);
    const profiles = this.tariffs.get(signature).profiles;
    const compare = activeCompare(profiles);
    const sets: Array<['own' | 'compare', TariffPeriod[]]> = [['own', profiles.own.periods]];
    if (compare) sets.push(['compare', compare.periods]);

    const warnings: BatteryWarning[] = [];
    if (settings.scenario && Object.values(settings.scenario).some((v) => v !== undefined)) {
      warnings.push('export-override');
    }
    if (!sets.some(([, periods]) => periods.some((p) => p.electricity.type === 'dynamic'))) {
      warnings.push('no-dynamic-profile');
    }

    const empty = (from: string, to: string): BatterySimulation => ({
      basis: { from, to, skippedDays: [], settingsVersion, tariffVersion },
      profiles: sets.map(([profile, periods]) => ({
        profile,
        dynamic: periods.some((p) => p.electricity.type === 'dynamic'),
        ...(periods.length === 0 && { unknown: 'no-tariff' as const }),
        scenarios: [],
      })),
      warnings,
    });
    if (!range || key(range.from) > key(range.to)) {
      const day = key(addDays(zonedDate(new Date(now)), -1));
      return empty(day, day);
    }

    const { usage, skippedDays, skipped } = await this.load(
      signature,
      capabilities,
      range,
      sets.map(([, periods]) => periods),
      now,
    );

    const physics = physicsOf(settings);
    const ids = Object.keys(STRATEGIES) as BatteryStrategyId[];
    // Strategies with a price plan depend on the tariff (dynamic or not), and the price-aware one
    // also on the scenario; the others do not depend on either.
    const memo = new Map<string, ReturnType<typeof simulateDays>>();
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
          usage,
          physics,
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

    const result: BatterySimulation = {
      basis: {
        from: key(range.from),
        to: key(range.to),
        skippedDays,
        settingsVersion,
        tariffVersion,
      },
      profiles: sets.map(([profile, periods]) => {
        const dynamic = periods.some((p) => p.electricity.type === 'dynamic');
        if (periods.length === 0) {
          return { profile, dynamic, unknown: 'no-tariff' as const, scenarios: [] };
        }
        return {
          profile,
          dynamic,
          scenarios: [true, false].map((netMetering) => {
            const effective = netMetering ? periods : withOverrides(periods, settings.scenario);
            let baselineLast12Eur: number | null = null;
            const strategies = ids.map((id) => {
              const rows = dayRows(
                usage,
                simulate(id, profile, periods, effective, netMetering),
                effective,
                netMetering,
                skipped,
              );
              const { baselineLast12Eur: baseline, ...strategy } = strategyResult(
                id,
                rows,
                range.to,
                physics.usableKwh,
                settings.purchaseEur,
              );
              baselineLast12Eur = baseline;
              return strategy;
            });
            return { netMetering, baselineLast12Eur, strategies };
          }),
        };
      }),
      warnings,
    };
    return result;
  }
}
