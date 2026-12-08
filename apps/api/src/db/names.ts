import type { DatabaseSync } from 'node:sqlite';

/** EMON names, keyed by the salted signature hash because a name is personal data. */
export class NameStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly hash: (signature: string) => string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get(signature: string): string | null {
    const row = this.db
      .prepare('SELECT name FROM emon_names WHERE hash = ?')
      .get(this.hash(signature)) as { name: string } | undefined;
    return row?.name ?? null;
  }

  /** An empty name removes the row. */
  set(signature: string, name: string): void {
    const hash = this.hash(signature);
    if (name === '') {
      this.db.prepare('DELETE FROM emon_names WHERE hash = ?').run(hash);
      return;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO emon_names (hash, name, updated_at) VALUES (?, ?, ?)')
      .run(hash, name, this.now().toISOString());
  }
}
