import { addDays, formatPlainDate, type PlainDate } from '../calendar';

/** Easter Sunday (Gregorian, Meeus/Jones/Butcher algorithm). */
function easter(year: number): PlainDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { year, month, day };
}

/** Dutch public holidays of a year as YYYY-MM-DD (King's Day 27 April, 26 April on a Sunday). */
export function dutchHolidays(year: number): Set<string> {
  const e = easter(year);
  const days: PlainDate[] = [
    { year, month: 1, day: 1 },
    addDays(e, -2),
    e,
    addDays(e, 1),
    addDays(e, 39),
    addDays(e, 49),
    addDays(e, 50),
    { year, month: 12, day: 25 },
    { year, month: 12, day: 26 },
  ];
  const king = new Date(Date.UTC(year, 3, 27)).getUTCDay() === 0 ? 26 : 27;
  days.push({ year, month: 4, day: king });
  if (year % 5 === 0) days.push({ year, month: 5, day: 5 }); // Liberation Day, a full holiday every 5 years
  return new Set(days.map(formatPlainDate));
}

/** Whether a local date (YYYY-MM-DD) is a Dutch public holiday. */
export function isDutchHoliday(date: string): boolean {
  return dutchHolidays(Number(date.slice(0, 4))).has(date);
}
