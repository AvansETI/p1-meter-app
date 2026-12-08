import type { LogEntry } from '@p1/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { LogService } from './service';

export type LogListener = (entries: LogEntry[]) => void;

/**
 * One poller for all open log streams: every tick a single query fetches the entries newer
 * than the oldest cursor of every subscribed household. Each listener only receives what is
 * newer than its own cursor, so InfluxDB load does not grow with the number of open tabs.
 */
export class LogPoller {
  /** Per household: listener → time (ms) of the newest entry it has seen. */
  private readonly listeners = new Map<string, Map<LogListener, number>>();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly logs: LogService,
    private readonly log: FastifyBaseLogger,
    private readonly intervalMs = 10_000,
  ) {}

  get running(): boolean {
    return this.timer !== undefined;
  }

  /**
   * Subscribes to entries newer than `after` (ms, default now); nothing is replayed.
   * Returns the unsubscribe function.
   */
  subscribe(signature: string, listener: LogListener, after = Date.now()): () => void {
    let set = this.listeners.get(signature);
    if (!set) {
      set = new Map();
      this.listeners.set(signature, set);
    }
    set.set(listener, after);
    this.timer ??= setInterval(() => void this.tick(), this.intervalMs);

    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(signature);
      if (this.listeners.size === 0) this.stop();
    };
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private ticking = false;

  async tick(): Promise<void> {
    // A slow query must not overlap the next tick: both would deliver the same entries.
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.poll();
    } finally {
      this.ticking = false;
    }
  }

  private async poll(): Promise<void> {
    const signatures = [...this.listeners.keys()];
    if (signatures.length === 0) return;
    const cursors = new Map(
      signatures.map((signature) => [
        signature,
        Math.min(...(this.listeners.get(signature) ?? new Map<LogListener, number>()).values()),
      ]),
    );
    try {
      const entries = await this.logs.since(signatures, cursors);
      for (const [signature, fresh] of entries) {
        const set = this.listeners.get(signature);
        if (!set) continue;
        for (const [listener, cursor] of [...set]) {
          const unseen = fresh.filter((entry) => Date.parse(entry.time) > cursor);
          const newest = unseen.at(-1);
          if (!newest) continue;
          set.set(listener, Date.parse(newest.time));
          listener(unseen);
        }
      }
    } catch (error) {
      // Clients keep what they have and catch up on the next tick.
      this.log.warn({ err: error }, 'log poll failed');
    }
  }
}
