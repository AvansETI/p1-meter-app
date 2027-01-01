import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Numbered migrations; applied once, in order, each in a transaction. */
const MIGRATIONS: string[] = [
  `CREATE TABLE tariff_sets (
     signature  TEXT PRIMARY KEY,
     profiles   TEXT NOT NULL,
     version    INTEGER NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE tariff_versions (
     signature  TEXT NOT NULL,
     version    INTEGER NOT NULL,
     profiles   TEXT NOT NULL,
     created_at TEXT NOT NULL,
     PRIMARY KEY (signature, version)
   );`,
  // Computed daily costs per tariff profile (costs phase 3, #42).
  `CREATE TABLE daily_costs (
     signature      TEXT NOT NULL,
     profile        TEXT NOT NULL,
     day            TEXT NOT NULL,
     tariff_version INTEGER NOT NULL,
     json           TEXT NOT NULL,
     PRIMARY KEY (signature, profile, day)
   );`,
  // Gap handling changed (#49): recompute all cached costs.
  `DELETE FROM daily_costs;`,
  // Active users (#63): a salted hash per household and its last day of use, no signature.
  `CREATE TABLE app_usage (
     hash     TEXT PRIMARY KEY,
     last_day TEXT NOT NULL
   );
   CREATE TABLE app_meta (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   );`,
  // Gas analysis (#68): weather stations in use, reference values and shared profiles, both
  // under the salted hash of the signature.
  `CREATE TABLE weather_stations (
     station  INTEGER PRIMARY KEY,
     added_at TEXT NOT NULL
   );
   CREATE TABLE gas_reference (
     hash        TEXT PRIMARY KEY,
     annual_m3   REAL NOT NULL,
     updated_day TEXT NOT NULL
   );
   CREATE TABLE gas_profiles (
     hash       TEXT PRIMARY KEY,
     profile    TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Gas analysis (#68): daily gas readings kept across restarts (reading them from InfluxDB
  // takes seconds per year) and the 2-digit postcode region for the household's own station.
  `CREATE TABLE gas_day_ends (
     hash    TEXT NOT NULL,
     day     TEXT NOT NULL,
     time    INTEGER NOT NULL,
     day_end INTEGER NOT NULL,
     value   REAL NOT NULL,
     PRIMARY KEY (hash, day)
   );
   CREATE TABLE gas_locations (
     hash       TEXT PRIMARY KEY,
     postcode   TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Gas analysis settings shared by every device of a household (#70).
  `CREATE TABLE gas_settings (
     hash       TEXT PRIMARY KEY,
     settings   TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Deleting tariff versions (#91): the highest number ever handed out, so numbers are never
  // reused after the current version is deleted.
  `ALTER TABLE tariff_sets ADD COLUMN last_version INTEGER;
   UPDATE tariff_sets SET last_version = version;`,
  // Editable tariff presets (#94); seeded from the bundled table at start-up.
  `CREATE TABLE preset_national  (year INTEGER PRIMARY KEY, json TEXT NOT NULL);
   CREATE TABLE preset_suppliers (id   TEXT    PRIMARY KEY, json TEXT NOT NULL);
   CREATE TABLE preset_grids     (id   TEXT    PRIMARY KEY, json TEXT NOT NULL);`,
  // EMON names, keyed by the signature hash (#103).
  `CREATE TABLE emon_names (
     hash       TEXT PRIMARY KEY,
     name       TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // One shared household profile for the gas and electricity analyses (#116), replacing
  // gas_profiles; the new flags start unknown (NULL).
  `CREATE TABLE profiles (
     hash       TEXT PRIMARY KEY,
     type       TEXT,
     area       TEXT,
     period     TEXT,
     residents  TEXT,
     solar      INTEGER,
     heating    TEXT,
     ev         INTEGER,
     heat_pump  INTEGER,
     battery    INTEGER,
     updated    TEXT NOT NULL
   );
   INSERT INTO profiles (hash, type, area, period, residents, solar, heating, updated)
     SELECT hash, json_extract(profile, '$.type'), json_extract(profile, '$.area'),
            json_extract(profile, '$.period'), json_extract(profile, '$.residents'),
            json_extract(profile, '$.solar'), json_extract(profile, '$.heating'), updated_at
     FROM gas_profiles;
   DROP TABLE gas_profiles;`,
  // Yearly import and export per household for the app comparison of the electricity
  // analysis (#116), under the salted hash of the signature.
  `CREATE TABLE electricity_reference (
     hash        TEXT PRIMARY KEY,
     import_kwh  REAL NOT NULL,
     export_kwh  REAL NOT NULL,
     updated_day TEXT NOT NULL
   );`,
  // Home battery settings per household (#125).
  `CREATE TABLE battery_settings (
     signature  TEXT PRIMARY KEY,
     json       TEXT NOT NULL,
     version    INTEGER NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Solar panel settings per household (#130).
  `CREATE TABLE solar_settings (
     signature  TEXT PRIMARY KEY,
     json       TEXT NOT NULL,
     version    INTEGER NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // One heating choice (#138): a full heat pump moves into `heating`, and hot water is new. The
  // old `heat_pump` column stays, unused.
  `ALTER TABLE profiles ADD COLUMN hot_water TEXT;
   UPDATE profiles SET heating = 'heatpump'
     WHERE heat_pump = 1 AND (heating IS NULL OR heating = 'boiler');`,
  // Everything per household on the server, under the signature (#152). The hash-keyed gas
  // settings and names become `*_legacy` and move lazily when the household asks; `profiles`
  // stays as the published, pseudonymous side of the comparison.
  `ALTER TABLE gas_settings RENAME TO gas_settings_legacy;
   ALTER TABLE emon_names RENAME TO emon_names_legacy;
   CREATE TABLE gas_settings (
     signature  TEXT PRIMARY KEY,
     settings   TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE emon_names (
     signature  TEXT PRIMARY KEY,
     name       TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE household_profiles (
     signature  TEXT PRIMARY KEY,
     type       TEXT,
     area       TEXT,
     period     TEXT,
     residents  TEXT,
     solar      INTEGER,
     heating    TEXT,
     ev         INTEGER,
     hot_water  TEXT,
     battery    INTEGER,
     details    TEXT NOT NULL,
     share      INTEGER NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE electricity_settings (
     signature  TEXT PRIMARY KEY,
     json       TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // A reading on a quarter boundary counts in the quarter that ends there (#164): recompute.
  `DELETE FROM daily_costs;`,
];

/** Opens (and migrates) the app database in `dir` (docs/design/2026-11-09-costs.md §5). */
export function openDatabase(dir: string): DatabaseSync {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dir === ':memory:' ? dir : path.join(dir, 'p1.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function migrate(db: DatabaseSync): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as {
    v: number | null;
  };
  for (let v = (row.v ?? 0) + 1; v <= MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v - 1]!);
      db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(v);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

/**
 * Writes a consistent copy to `<dir>/backups/p1-YYYY-MM-DD.db` once per day and keeps the
 * newest `keep` copies. Returns the file written, or undefined when today's backup exists.
 */
export function backupDaily(db: DatabaseSync, dir: string, now = new Date(), keep = 14) {
  const backups = path.join(dir, 'backups');
  mkdirSync(backups, { recursive: true });
  const file = path.join(backups, `p1-${now.toISOString().slice(0, 10)}.db`);
  const existing = readdirSync(backups).filter((f) => /^p1-\d{4}-\d{2}-\d{2}\.db$/.test(f));
  if (existing.includes(path.basename(file))) return undefined;
  db.prepare('VACUUM INTO ?').run(file);
  for (const old of [...existing, path.basename(file)].sort().reverse().slice(keep)) {
    rmSync(path.join(backups, old), { force: true });
  }
  return file;
}
