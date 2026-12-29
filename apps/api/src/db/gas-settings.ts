import type { DatabaseSync } from 'node:sqlite';
import {
  GasSharedSettingsSchema,
  type GasSettingsResponse,
  type GasSharedSettings,
} from '@p1/shared';
import type { HouseholdStore } from './household';

/**
 * Gas analysis settings per signature (docs/design/2026-12-29-server-side-settings.md §3). A row
 * still keyed by the salted hash (before #152) moves here the first time the household asks; its
 * profile and share switch have moved to the household profile by then.
 */
export class GasSettingsStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly hash: (signature: string) => string,
    private readonly households: HouseholdStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The household's settings, or null when no device has saved them yet. */
  get(signature: string): GasSettingsResponse {
    const row = this.row(signature) ?? (this.adoptLegacy(signature), this.row(signature));
    const parsed = row && GasSharedSettingsSchema.safeParse(JSON.parse(row.settings));
    return row && parsed?.success
      ? { settings: parsed.data, updatedAt: row.updated_at }
      : { settings: null, updatedAt: null };
  }

  /** Last write wins. */
  save(signature: string, settings: GasSharedSettings): string {
    const at = this.now().toISOString();
    this.db
      .prepare(
        'INSERT OR REPLACE INTO gas_settings (signature, settings, updated_at) VALUES (?, ?, ?)',
      )
      .run(signature, JSON.stringify(settings), at);
    this.db.prepare('DELETE FROM gas_settings_legacy WHERE hash = ?').run(this.hash(signature));
    return at;
  }

  private row(signature: string) {
    return this.db
      .prepare('SELECT settings, updated_at FROM gas_settings WHERE signature = ?')
      .get(signature) as { settings: string; updated_at: string } | undefined;
  }

  private adoptLegacy(signature: string): void {
    const hash = this.hash(signature);
    const old = this.db
      .prepare('SELECT settings, updated_at FROM gas_settings_legacy WHERE hash = ?')
      .get(hash) as { settings: string; updated_at: string } | undefined;
    if (!old) return;
    // The profile moves first: it is read from this very row.
    this.households.get(signature);
    const { profile, share, ...rest } = JSON.parse(old.settings) as Record<string, unknown>;
    void profile;
    void share;
    if (GasSharedSettingsSchema.safeParse(rest).success) {
      this.db
        .prepare(
          'INSERT OR IGNORE INTO gas_settings (signature, settings, updated_at) VALUES (?, ?, ?)',
        )
        .run(signature, JSON.stringify(rest), old.updated_at);
    }
    this.db.prepare('DELETE FROM gas_settings_legacy WHERE hash = ?').run(hash);
  }
}
