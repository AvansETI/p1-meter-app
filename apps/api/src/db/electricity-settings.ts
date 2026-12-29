import type { DatabaseSync } from 'node:sqlite';
import {
  ElectricitySettingsSchema,
  type ElectricitySettings,
  type ElectricitySettingsResponse,
} from '@p1/shared';

/** Electricity settings per signature (docs/design/2026-12-29-server-side-settings.md §3). */
export class ElectricitySettingsStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get(signature: string): ElectricitySettingsResponse {
    const row = this.db
      .prepare('SELECT json, updated_at FROM electricity_settings WHERE signature = ?')
      .get(signature) as { json: string; updated_at: string } | undefined;
    const parsed = row && ElectricitySettingsSchema.safeParse(JSON.parse(row.json));
    return row && parsed?.success
      ? { settings: parsed.data, updatedAt: row.updated_at }
      : { settings: null, updatedAt: null };
  }

  /** Last write wins. */
  save(signature: string, settings: ElectricitySettings): string {
    const at = this.now().toISOString();
    this.db
      .prepare(
        'INSERT OR REPLACE INTO electricity_settings (signature, json, updated_at) VALUES (?, ?, ?)',
      )
      .run(signature, JSON.stringify(settings), at);
    return at;
  }
}
