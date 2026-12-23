import {
  addDays,
  activeCompare,
  formatPlainDate,
  parsePlainDate,
  type BatterySettings,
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
import { dayRows, strategyResult } from './results';
import { simulateDays, skipReason, type SkipReason } from './simulate';
import { STRATEGIES } from './strategies';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Longest run, days (about 8 years). */
const MAX_DAYS = 3000;

export class InvalidRange extends Error {
  override name = 'InvalidRange';
}
export class NoSettings extends Error {
  override name = 'NoSettings';
}

const plain = (value: string): PlainDate => parsePlainDate(value)!;
const key = (date: PlainDate) => formatPlainDate(date);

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
  private readonly cache = new Map<string, { expires: number; run: Promise<BatterySimulation> }>();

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
    for (const [k, v] of this.cache) if (v.expires <= now) this.cache.delete(k);
    const hit = this.cache.get(cacheKey);
    if (hit) return hit.run;
    const run = this.compute(
      signature,
      capabilities,
      query,
      settings.settings,
      settings.version,
      tariffVersion,
      now,
    );
    this.cache.set(cacheKey, { expires: (Math.floor(now / HOUR_MS) + 1) * HOUR_MS, run });
    run.catch(() => this.cache.delete(cacheKey));
    return run;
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
        ...(periods.length === 0 && { unknown: 'no-tariff' as const }),
        scenarios: [],
      })),
      warnings,
    });
    if (!range || key(range.from) > key(range.to)) {
      const day = key(addDays(zonedDate(new Date(now)), -1));
      return empty(day, day);
    }

    const days: PlainDate[] = [];
    for (let d = range.from; key(d) <= key(range.to); d = addDays(d, 1)) days.push(d);
    const usage = await this.costs.usage(signature, capabilities, days, now);

    const skippedDays: Array<{ day: string; reason: SkipReason }> = [];
    for (const day of usage) {
      const reason = skipReason(day);
      if (reason) skippedDays.push({ day: key(day.date), reason });
    }
    const skipped = new Set(skippedDays.map((s) => s.day));

    const physics = physicsOf(settings);
    const ids = (Object.keys(STRATEGIES) as BatteryStrategyId[]).filter((id) => STRATEGIES[id]);
    const simulated = new Map(
      ids.map((id) => [
        id,
        simulateDays(usage, physics, STRATEGIES[id]!, skipped, (d) => key(d.date)),
      ]),
    );

    const result: BatterySimulation = {
      basis: {
        from: key(range.from),
        to: key(range.to),
        skippedDays,
        settingsVersion,
        tariffVersion,
      },
      profiles: sets.map(([profile, periods]) => {
        if (periods.length === 0) return { profile, unknown: 'no-tariff' as const, scenarios: [] };
        return {
          profile,
          scenarios: [true, false].map((netMetering) => {
            const effective = netMetering ? periods : withOverrides(periods, settings.scenario);
            let baselineLast12Eur: number | null = null;
            const strategies = ids.map((id) => {
              const rows = dayRows(usage, simulated.get(id)!, effective, netMetering, skipped);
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
