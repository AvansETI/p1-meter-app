import {
  GridPresetSchema,
  NationalValuesSchema,
  SupplierPresetSchema,
  presetTable,
  type PresetTable,
} from '@p1/shared';
import type { DatabaseSync } from 'node:sqlite';
import type { ZodType } from 'zod';

export type PresetKind = 'national' | 'suppliers' | 'grids';

const TABLES = {
  national: { table: 'preset_national', key: 'year', schema: NationalValuesSchema },
  suppliers: { table: 'preset_suppliers', key: 'id', schema: SupplierPresetSchema },
  grids: { table: 'preset_grids', key: 'id', schema: GridPresetSchema },
} as const;

export const PRESET_KINDS = Object.keys(TABLES) as PresetKind[];
export const presetSchema = (kind: PresetKind): ZodType => TABLES[kind].schema;

/** Thrown when deleting national values that supplier presets still need. */
export class PresetInUseError extends Error {
  override name = 'PresetInUseError';
  constructor(readonly ids: string[]) {
    super(`national values still used by ${ids.join(', ')}`);
  }
}

/** Editable tariff presets (#94 design §4). Rows hold the validated preset as JSON. */
export class PresetRepository {
  constructor(private readonly db: DatabaseSync) {
    this.seed();
  }

  /** Seeds the bundled table once, so a table the administrator emptied stays empty. */
  private seed(): void {
    const done = this.db.prepare("SELECT 1 FROM app_meta WHERE key = 'presets_seeded'").get();
    if (done) return;
    this.db.exec('BEGIN');
    try {
      for (const item of presetTable.national) this.put('national', item);
      for (const item of presetTable.suppliers) this.put('suppliers', item);
      for (const item of presetTable.grids) this.put('grids', item);
      this.db.exec("INSERT INTO app_meta (key, value) VALUES ('presets_seeded', '1')");
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  all(): PresetTable {
    const read = <T>(kind: PresetKind, schema: ZodType<T>): T[] =>
      (this.db.prepare(`SELECT json FROM ${TABLES[kind].table}`).all() as { json: string }[]).map(
        (row) => schema.parse(JSON.parse(row.json)),
      );
    return {
      national: read('national', NationalValuesSchema),
      suppliers: read('suppliers', SupplierPresetSchema),
      grids: read('grids', GridPresetSchema),
    };
  }

  /** Creates or replaces one preset; `item` must already be validated. */
  put(kind: PresetKind, item: unknown): void {
    const { table, key } = TABLES[kind];
    const id = (item as Record<string, string | number>)[key]!;
    this.db
      .prepare(
        `INSERT INTO ${table} (${key}, json) VALUES (?, ?)
         ON CONFLICT(${key}) DO UPDATE SET json = excluded.json`,
      )
      .run(id, JSON.stringify(item));
  }

  /** Deletes one preset; returns whether it existed. */
  delete(kind: PresetKind, id: string): boolean {
    const { table, key } = TABLES[kind];
    if (kind === 'national') {
      const year = Number(id);
      const users = this.all().suppliers.filter((s) => s.year === year);
      if (users.length > 0) throw new PresetInUseError(users.map((s) => s.id));
    }
    return this.db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(id).changes > 0;
  }
}
