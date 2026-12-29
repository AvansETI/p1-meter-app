import type { DatabaseSync } from 'node:sqlite';

/**
 * EMON names per signature (docs/design/2026-12-29-server-side-settings.md). A row still keyed by
 * the salted hash (before #152) moves to the signature the first time the household asks.
 */
export class NameStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly hash: (signature: string) => string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get(signature: string): string | null {
    const row = this.db
      .prepare('SELECT name FROM emon_names WHERE signature = ?')
      .get(signature) as { name: string } | undefined;
    return row ? row.name : this.adoptLegacy(signature);
  }

  /** An empty name removes the row. */
  set(signature: string, name: string): void {
    this.db.prepare('DELETE FROM emon_names_legacy WHERE hash = ?').run(this.hash(signature));
    if (name === '') {
      this.db.prepare('DELETE FROM emon_names WHERE signature = ?').run(signature);
      return;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO emon_names (signature, name, updated_at) VALUES (?, ?, ?)')
      .run(signature, name, this.now().toISOString());
  }

  private adoptLegacy(signature: string): string | null {
    const hash = this.hash(signature);
    const old = this.db
      .prepare('SELECT name, updated_at FROM emon_names_legacy WHERE hash = ?')
      .get(hash) as { name: string; updated_at: string } | undefined;
    if (!old) return null;
    this.db
      .prepare('INSERT OR IGNORE INTO emon_names (signature, name, updated_at) VALUES (?, ?, ?)')
      .run(signature, old.name, old.updated_at);
    this.db.prepare('DELETE FROM emon_names_legacy WHERE hash = ?').run(hash);
    return old.name;
  }
}
