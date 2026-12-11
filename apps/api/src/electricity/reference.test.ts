import type { Capabilities } from '@p1/shared';
import { describe, expect, it } from 'vitest';
import { CapabilityService } from '../data/capabilities';
import { FakeDataSource } from '../data/fake';
import type { CounterField } from '../data/source';
import { openDatabase } from '../db/database';
import { zonedToUtc } from '../time';
import { ElectricityReferenceJob } from './reference';
import { ElectricityService } from './service';

const SIG = '2026-MNEXT-EMON-V02-A1B2C3-000000';
const QUARTER = 15 * 60_000;
const now = new Date('2026-12-10T12:00:00Z');
const log = { warn: () => {}, info: () => {} } as never;

function setup() {
  const quarters = new Map<number, Partial<Record<CounterField, number>>>();
  let imp = 1000;
  for (
    let t = zonedToUtc({ year: 2025, month: 10, day: 1 }).getTime();
    t < now.getTime();
    t += QUARTER
  ) {
    imp += 0.05;
    quarters.set(t, { energy_consumed: imp });
  }
  const capabilities: Capabilities = {
    hasGas: false,
    hasExport: false,
    hasLogs: false,
    lastSeen: '2026-12-10T11:55:00Z',
  };
  const source = new FakeDataSource({
    [SIG]: { capabilities, quarters, firstPoint: new Date(0), counters: new Map() },
  });
  const db = openDatabase(':memory:');
  const service = new ElectricityService(source, {} as never, () => Promise.resolve([]), {
    db,
    hash: (sig) => `h-${sig}`,
  });
  const job = new ElectricityReferenceJob(source, new CapabilityService(source), service, db, log, {
    pauseMs: 0,
    now: () => now,
  });
  return { db, job };
}

describe('ElectricityReferenceJob', () => {
  it('stores the yearly import of every household and runs once a day', async () => {
    const { db, job } = setup();
    expect(await job.run()).toBe(1);
    const row = db.prepare('SELECT * FROM electricity_reference').get() as {
      hash: string;
      import_kwh: number;
      updated_day: string;
    };
    expect(row.hash).toBe(`h-${SIG}`);
    expect(row.import_kwh).toBeCloseTo(1752, -1); // 0.05 kWh a quarter: 4.8 kWh a day
    expect(row.updated_day).toBe('2026-12-10');

    db.exec('DELETE FROM electricity_reference');
    await job.tick(); // already ran today
    expect(db.prepare('SELECT COUNT(*) AS n FROM electricity_reference').get()).toEqual({ n: 0 });
  });
});
