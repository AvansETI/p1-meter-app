import type { DatabaseSync } from 'node:sqlite';
import type { FastifyBaseLogger } from 'fastify';
import type { CapabilityService } from '../data/capabilities';
import type { HouseholdDataSource } from '../data/source';
import { zonedHour } from '../time';
import { dayKey } from '../usage/tracker';
import { REFERENCE_MAX_AGE_DAYS, type ElectricityService } from './service';

const DAY_MS = 86_400_000;
/** Same time as the gas job (design §6.3). */
const RUN_FROM_HOUR = 11;
/** Households with data in this many days take part. */
const WINDOW_DAYS = 7;
const META_KEY = 'electricity_reference_day';

/**
 * Nightly reference values for the app comparison (design §6.3): the yearly import and export of
 * every household with recent data, stored under its hash. Households are read one after another
 * with a pause, to keep the load on InfluxDB low.
 */
export class ElectricityReferenceJob {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly source: HouseholdDataSource,
    private readonly capabilities: CapabilityService,
    private readonly electricity: ElectricityService,
    private readonly db: DatabaseSync,
    private readonly log: FastifyBaseLogger,
    private readonly options: { pauseMs?: number; now?: () => Date } = {},
  ) {}

  start(intervalMs = 15 * 60_000): void {
    setTimeout(() => void this.tick(), 90_000).unref();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private now() {
    return this.options.now?.() ?? new Date();
  }

  private lastRun(): string | undefined {
    const row = this.db.prepare('SELECT value FROM app_meta WHERE key = ?').get(META_KEY) as
      { value: string } | undefined;
    return row?.value;
  }

  /** Runs once a day after 11:00, and right away when it never ran. */
  async tick(): Promise<void> {
    const now = this.now();
    const last = this.lastRun();
    if (last === dayKey(now) || (last && zonedHour(now) < RUN_FROM_HOUR)) return;
    await this.run();
  }

  async run(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const now = this.now();
      const signatures = await this.source.signatures(
        new Date(now.getTime() - WINDOW_DAYS * DAY_MS),
      );
      let stored = 0;
      for (const signature of signatures) {
        try {
          const capabilities = await this.capabilities.get(signature);
          if (
            capabilities &&
            (await this.electricity.updateReference(signature, capabilities, now.getTime()))
          ) {
            stored++;
          }
        } catch (error) {
          this.log.warn({ err: error }, 'electricity reference for a household failed');
        }
        await this.pause();
      }
      const stale = dayKey(new Date(now.getTime() - REFERENCE_MAX_AGE_DAYS * DAY_MS));
      this.db.prepare('DELETE FROM electricity_reference WHERE updated_day < ?').run(stale);
      this.db
        .prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)')
        .run(META_KEY, dayKey(now));
      this.log.info(
        { households: signatures.length, stored },
        'electricity reference values updated',
      );
      return stored;
    } catch (error) {
      this.log.warn({ err: error }, 'electricity reference run failed');
      return 0;
    } finally {
      this.running = false;
    }
  }

  private pause() {
    const ms = this.options.pauseMs ?? 1_000;
    return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
  }
}
