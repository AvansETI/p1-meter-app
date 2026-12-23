import type { DatabaseSync } from 'node:sqlite';
import { HouseholdProfileSchema, type HouseholdProfile } from '@p1/shared';

interface ProfileRow {
  hash: string;
  type: string | null;
  area: string | null;
  period: string | null;
  residents: string | null;
  solar: number | null;
  heating: string | null;
  ev: number | null;
  hot_water: string | null;
  battery: number | null;
}

/** Every shared household profile by hash; rows that no longer validate are skipped. */
export function loadSharedProfiles(db: DatabaseSync): Map<string, HouseholdProfile> {
  const rows = db
    .prepare(
      'SELECT hash, type, area, period, residents, solar, heating, ev, hot_water, battery FROM profiles',
    )
    .all() as unknown as ProfileRow[];
  const flag = (value: number | null) => (value === null ? undefined : value === 1);
  return new Map(
    rows.flatMap((row) => {
      const parsed = HouseholdProfileSchema.safeParse({
        type: row.type ?? undefined,
        area: row.area ?? undefined,
        period: row.period ?? undefined,
        residents: row.residents ?? undefined,
        solar: flag(row.solar),
        heating: row.heating ?? undefined,
        ev: flag(row.ev),
        hotWater: row.hot_water ?? undefined,
        battery: flag(row.battery),
      });
      return parsed.success ? [[row.hash, parsed.data] as const] : [];
    }),
  );
}
