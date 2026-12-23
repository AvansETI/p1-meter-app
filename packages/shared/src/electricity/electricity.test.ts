import { describe, expect, it } from 'vitest';
import { addDays, formatPlainDate } from '../calendar';
import { electricityGroupCandidates, matchesElectricityGroup } from './group';
import {
  baseLoad,
  dayKind,
  electricityDayProfiles,
  electricityForecast,
  quarterPeaks,
  solarSummary,
  toHours,
  type MonthTotal,
  type QuarterRow,
} from './analysis';
import { dutchHolidays, isDutchHoliday } from './holidays';

/** Quarters of `days` days from 2026-01-01; `kwh(day, hour)` is the import per hour. */
function rows(
  days: number,
  kwh: (day: number, hour: number) => number,
  exportKwh: (day: number, hour: number) => number = () => 0,
): QuarterRow[] {
  const out: QuarterRow[] = [];
  for (let d = 0; d < days; d++) {
    const date = formatPlainDate(addDays({ year: 2026, month: 1, day: 1 }, d));
    for (let hour = 0; hour < 24; hour++) {
      for (let q = 0; q < 4; q++) {
        out.push({
          start: Date.UTC(2026, 0, 1 + d, hour, q * 15),
          date,
          hour,
          importKwh: kwh(d, hour) / 4,
          exportKwh: exportKwh(d, hour) / 4,
        });
      }
    }
  }
  return out;
}

describe('holidays', () => {
  it('knows fixed and Easter-based Dutch holidays', () => {
    expect(isDutchHoliday('2026-04-06')).toBe(true); // Easter Monday
    expect(isDutchHoliday('2026-04-27')).toBe(true); // King's Day
    expect(isDutchHoliday('2026-12-25')).toBe(true);
    expect(isDutchHoliday('2026-03-03')).toBe(false);
    expect(dutchHolidays(2025).has('2025-04-26')).toBe(true); // 27 April 2025 is a Sunday
    expect(dutchHolidays(2025).has('2025-05-05')).toBe(true); // 2025 % 5 === 0
  });
});

describe('toHours', () => {
  it('drops hours with a missing or unknown quarter', () => {
    const r = rows(1, () => 1);
    r.splice(0, 1);
    r[5]!.importKwh = null;
    const hours = toHours(r);
    expect(hours).toHaveLength(22);
    expect(hours[0]!.hour).toBe(2);
  });
});

describe('baseLoad', () => {
  it('takes the median of the lowest night hours', () => {
    const result = baseLoad(rows(40, (_d, h) => (h < 5 ? 0.1 + (h === 3 ? -0.04 : 0) : 0.5)));
    expect(result).toEqual({ watts: 60, kwhPerYear: 526, nights: 40 });
  });

  it('excludes nights with charging', () => {
    const r = rows(60, (d, h) => (h < 5 ? (d < 20 && h === 1 ? 7 : 0.1) : 0.5));
    const result = baseLoad(r)!;
    expect(result.nights).toBe(40);
    expect(result.watts).toBe(100);
  });

  it('needs 30 valid nights', () => {
    expect(baseLoad(rows(29, () => 0.1))).toBeNull();
    expect(baseLoad([])).toBeNull();
  });

  it('subtracts export so solar nights are not negative', () => {
    expect(
      baseLoad(
        rows(
          40,
          () => 0.1,
          () => 0.2,
        ),
      )?.watts,
    ).toBe(0);
  });
});

describe('electricityDayProfiles', () => {
  it('splits weekdays, weekends, holidays and seasons', () => {
    // 2026-01-01 (Thursday) is a holiday; 3-4 January are the weekend.
    const profiles = electricityDayProfiles(rows(60, (d, h) => (h === 12 ? 1 : 0.2)));
    expect(dayKind('2026-01-01')).toBe('holiday');
    expect(dayKind('2026-01-03')).toBe('weekend');
    expect(dayKind('2026-01-05')).toBe('weekday');
    expect(profiles.all.weekday[12]).toBe(1000);
    expect(profiles.all.weekday[3]).toBe(200);
    // Only one holiday day in the range: fewer than 5 samples.
    expect(profiles.all.holiday[12]).toBeNull();
    expect(profiles.winter.weekday[12]).toBe(1000);
    expect(profiles.summer.weekday[12]).toBeNull();
  });
});

describe('electricityForecast', () => {
  const year = (y: number, kwh: number): MonthTotal[] =>
    Array.from({ length: 12 }, (_, i) => ({ year: y, month: i + 1, importKwh: kwh, exportKwh: 0 }));

  it('scales the earlier years by this year’s ratio', () => {
    const months = [
      ...year(2025, 100),
      ...[1, 2, 3].map((m) => ({ year: 2026, month: m, importKwh: 120, exportKwh: 0 })),
    ];
    // 3 completed months at 120 + 9 remaining months at 100 × 1.2
    expect(electricityForecast(months, 2026, 4)).toEqual({ kwh: 360 + 9 * 120, basisYears: 1 });
  });

  it('uses the actual of the current month when it is higher', () => {
    const months = [...year(2025, 100), { year: 2026, month: 1, importKwh: 500, exportKwh: 0 }];
    expect(electricityForecast(months, 2026, 1)?.kwh).toBe(500 + 11 * 100);
  });

  it('needs a full earlier year', () => {
    expect(electricityForecast(year(2026, 100).slice(0, 3), 2026, 4)).toBeNull();
    const partial = year(2025, 100).slice(2);
    expect(electricityForecast(partial, 2026, 1)).toBeNull();
  });
});

describe('solarSummary', () => {
  it('estimates the lower bound from base load × export hours', () => {
    const r = rows(
      10,
      (_d, h) => (h >= 10 && h <= 14 ? 0 : 0.3),
      (_d, h) => (h >= 10 && h <= 14 ? 1 : 0),
    );
    const s = solarSummary(r, 100);
    expect(s.months).toHaveLength(1);
    expect(s.months[0]).toMatchObject({ month: '2026-01', exportHours: 50, selfUseKwh: 5 });
    expect(s.exportKwh).toBe(50);
    expect(s.daytimeExportShare).toBe(0.5);
    expect(s.exportDays).toBe(10);
    expect(s.exportToImport).toBeCloseTo(50 / (19 * 0.3 * 10 + 0), 1);
  });

  it('has no feed-in without export', () => {
    const s = solarSummary(
      rows(3, () => 0.3),
      100,
    );
    expect(s).toMatchObject({ exportKwh: 0, selfUseKwh: 0, exportDays: 0 });
  });
});

describe('quarterPeaks', () => {
  it('finds the peak, the top 3 and quarters above the threshold', () => {
    const r = rows(40, () => 0.4); // 0.1 kWh per quarter = 0.4 kW
    r[10]!.importKwh = 1.5; // 6 kW
    r[20]!.importKwh = 1; // 4 kW
    r[3000]!.importKwh = 0.8; // 3.2 kW, February
    r[3001]!.importKwh = 0.7; // 2.8 kW: below
    const peaks = quarterPeaks(r, 3);
    expect(peaks.top.map((p) => p.kw)).toEqual([6, 4, 3.2]);
    expect(peaks.months[0]).toMatchObject({ month: '2026-01', quartersAbove: 2 });
    expect(peaks.months[0]!.peak?.kw).toBe(6);
    expect(peaks.months[1]).toMatchObject({ month: '2026-02', quartersAbove: 1 });
    expect(peaks.top[0]!.start).toBe(new Date(r[10]!.start).toISOString());
  });
});

describe('electricityGroupCandidates', () => {
  it('drops the flags first, then the CBS classes, and never uses heating', () => {
    const candidates = electricityGroupCandidates({
      type: 'terraced',
      residents: '2',
      solar: true,
      ev: true,
      battery: false,
      heating: 'hybrid',
    });
    expect(candidates).toEqual([
      { type: 'terraced', residents: '2', solar: true, ev: true, battery: false, heatPump: false },
      { type: 'terraced', residents: '2', solar: true, ev: true, heatPump: false },
      { type: 'terraced', residents: '2', solar: true, heatPump: false },
      { type: 'terraced', residents: '2', solar: true },
      { type: 'terraced', residents: '2' },
      { type: 'terraced' },
    ]);
  });

  it('forms a heat pump step from the heating choice', () => {
    expect(electricityGroupCandidates({ type: 'terraced', heating: 'heatpump' })).toEqual([
      { type: 'terraced', heatPump: true },
      { type: 'terraced' },
    ]);
    expect(electricityGroupCandidates({ type: 'terraced', heating: 'district' })[0]).toEqual({
      type: 'terraced',
      heatPump: false,
    });
    expect(matchesElectricityGroup({ heating: 'heatpump' }, { heatPump: true })).toBe(true);
    expect(matchesElectricityGroup({ heating: 'hybrid' }, { heatPump: true })).toBe(false);
    expect(electricityGroupCandidates({ hotWater: 'gas', type: 'terraced' })).toEqual([
      { type: 'terraced' },
    ]);
  });

  it('has no group for an empty profile and matches on the fields a group sets', () => {
    expect(electricityGroupCandidates({ hotWater: 'gas' })).toEqual([]);
    expect(matchesElectricityGroup({ residents: '2', ev: true }, { residents: '2' })).toBe(true);
    expect(matchesElectricityGroup({ residents: '2' }, { residents: '2', ev: true })).toBe(false);
  });
});
