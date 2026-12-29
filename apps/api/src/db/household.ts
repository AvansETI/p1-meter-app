import type { DatabaseSync } from 'node:sqlite';
import {
  HouseholdProfileSchema,
  ProfileDetailsSchema,
  type AdminHousehold,
  type AdminHouseholdsQuery,
  type HouseholdProfile,
  type ProfileBody,
  type ProfileResponse,
} from '@p1/shared';

interface Row {
  signature: string;
  type: string | null;
  area: string | null;
  period: string | null;
  residents: string | null;
  solar: number | null;
  heating: string | null;
  ev: number | null;
  hot_water: string | null;
  battery: number | null;
  details: string;
  share: number;
  updated_at: string;
}

const COLUMNS =
  'signature, type, area, period, residents, solar, heating, ev, hot_water, battery, details, share, updated_at';
const flagOut = (value: boolean | undefined) => (value === undefined ? null : value ? 1 : 0);
const flagIn = (value: number | null) => (value === null ? undefined : value === 1);

function toProfile(row: Row): HouseholdProfile {
  return HouseholdProfileSchema.parse({
    type: row.type ?? undefined,
    area: row.area ?? undefined,
    period: row.period ?? undefined,
    residents: row.residents ?? undefined,
    solar: flagIn(row.solar),
    heating: row.heating ?? undefined,
    ev: flagIn(row.ev),
    hotWater: row.hot_water ?? undefined,
    battery: flagIn(row.battery),
  });
}

/**
 * The household profile, its details and the share switch per signature, so the profile can be
 * linked to a household for the admin (docs/design/2026-12-29-server-side-settings.md §3). The
 * hash-keyed `profiles` table is the published side: a row exists only while `share` is on and
 * never holds the details.
 */
export class HouseholdStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly hash: (signature: string) => string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get(signature: string): ProfileResponse {
    const row = this.row(signature) ?? this.adoptLegacy(signature);
    if (!row) return { settings: null, updatedAt: null };
    const details = ProfileDetailsSchema.safeParse(JSON.parse(row.details));
    return {
      settings: {
        profile: toProfile(row),
        details: details.success ? details.data : {},
        share: row.share === 1,
      },
      updatedAt: row.updated_at,
    };
  }

  /** Last write wins; the published row follows the share switch in the same transaction. */
  save(signature: string, body: ProfileBody): string {
    const at = this.now().toISOString();
    this.transaction(() => {
      this.write(signature, body, at);
      this.publish(signature, body, at);
    });
    return at;
  }

  /** Households whose profile matches every given filter, newest first. */
  list(query: AdminHouseholdsQuery): AdminHousehold[] {
    const where: string[] = [];
    const args: Array<string | number> = [];
    for (const key of ['ev', 'solar', 'battery'] as const) {
      if (query[key] !== undefined) {
        where.push(`${key} = ?`);
        args.push(query[key] === 'true' ? 1 : 0);
      }
    }
    if (query.heating) {
      where.push('heating = ?');
      args.push(query.heating);
    }
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM household_profiles ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY updated_at DESC`,
      )
      .all(...args) as unknown as Row[];
    return rows.map((row) => ({
      signature: row.signature,
      profile: toProfile(row),
      share: row.share === 1,
      updatedAt: row.updated_at,
    }));
  }

  private row(signature: string): Row | undefined {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM household_profiles WHERE signature = ?`)
      .get(signature) as Row | undefined;
  }

  private write(signature: string, body: ProfileBody, at: string): void {
    const p = body.profile;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO household_profiles (${COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        signature,
        p.type ?? null,
        p.area ?? null,
        p.period ?? null,
        p.residents ?? null,
        flagOut(p.solar),
        p.heating ?? null,
        flagOut(p.ev),
        p.hotWater ?? null,
        flagOut(p.battery),
        JSON.stringify(body.details),
        body.share ? 1 : 0,
        at,
      );
  }

  private publish(signature: string, body: ProfileBody, at: string): void {
    const hash = this.hash(signature);
    if (!body.share) {
      this.db.prepare('DELETE FROM profiles WHERE hash = ?').run(hash);
      return;
    }
    const p = body.profile;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO profiles
           (hash, type, area, period, residents, solar, heating, ev, hot_water, battery, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        hash,
        p.type ?? null,
        p.area ?? null,
        p.period ?? null,
        p.residents ?? null,
        flagOut(p.solar),
        p.heating ?? null,
        flagOut(p.ev),
        p.hotWater ?? null,
        flagOut(p.battery),
        at,
      );
  }

  /**
   * Before #152 the profile lived in the hash-keyed gas settings (with `share`) or only as a
   * published row. The first time the household asks, that becomes its row (details were never
   * on the server). The profile moves out of the legacy gas settings in `GasSettingsStore`.
   */
  private adoptLegacy(signature: string): Row | undefined {
    const hash = this.hash(signature);
    const legacy = this.db
      .prepare('SELECT settings, updated_at FROM gas_settings_legacy WHERE hash = ?')
      .get(hash) as { settings: string; updated_at: string } | undefined;
    let body: ProfileBody | undefined;
    let at = legacy?.updated_at ?? this.now().toISOString();
    if (legacy) {
      const parsed = HouseholdProfileSchema.strict().safeParse(
        (JSON.parse(legacy.settings) as { profile?: unknown }).profile ?? {},
      );
      const share = (JSON.parse(legacy.settings) as { share?: unknown }).share === true;
      if (parsed.success) body = { profile: parsed.data, details: {}, share };
    }
    if (!body) {
      const shared = this.db
        .prepare(
          'SELECT type, area, period, residents, solar, heating, ev, hot_water, battery, updated FROM profiles WHERE hash = ?',
        )
        .get(hash) as
        | (Omit<Row, 'signature' | 'details' | 'share' | 'updated_at'> & { updated: string })
        | undefined;
      if (!shared) return undefined;
      at = shared.updated;
      body = {
        profile: toProfile({ ...shared, signature, details: '{}', share: 1, updated_at: at }),
        details: {},
        share: true,
      };
    }
    this.write(signature, body, at);
    return this.row(signature);
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
