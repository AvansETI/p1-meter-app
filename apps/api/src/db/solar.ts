import { SolarSettingsSchema, type SolarSettings, type SolarSettingsResponse } from '@p1/shared';
import type { DatabaseSync } from 'node:sqlite';
import { VersionConflictError } from './tariffs';

/** Solar panel settings per household (docs/design/2026-12-23-solar-panels.md §3). */
export class SolarRepository {
  constructor(private readonly db: DatabaseSync) {}

  get(signature: string): SolarSettingsResponse {
    const row = this.db
      .prepare('SELECT json, version, updated_at FROM solar_settings WHERE signature = ?')
      .get(signature) as { json: string; version: number; updated_at: string } | undefined;
    if (!row) return { settings: null, version: 0, updatedAt: null };
    return {
      settings: SolarSettingsSchema.parse(JSON.parse(row.json)),
      version: row.version,
      updatedAt: row.updated_at,
    };
  }

  /** Saves the settings if `expectedVersion` is still current; returns the new state. */
  save(
    signature: string,
    settings: SolarSettings,
    expectedVersion: number,
    now = new Date(),
  ): SolarSettingsResponse {
    const at = now.toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const current = this.get(signature).version;
      if (current !== expectedVersion) throw new VersionConflictError(`version is ${current}`);
      const version = current + 1;
      this.db
        .prepare(
          `INSERT INTO solar_settings (signature, json, version, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(signature) DO UPDATE SET json = excluded.json,
             version = excluded.version, updated_at = excluded.updated_at`,
        )
        .run(signature, JSON.stringify(settings), version, at);
      this.db.exec('COMMIT');
      return { settings, version, updatedAt: at };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
