export interface SkippedDay {
  day: string;
  reason: 'no-price' | 'no-usage' | 'no-tariff';
}

export interface SkippedRange {
  from: string;
  to: string;
  reason: SkippedDay['reason'];
  days: number;
}

const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Consecutive left-out days with the same reason become one range (days may come in any order). */
export function groupSkipped(days: SkippedDay[]): SkippedRange[] {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const ranges: SkippedRange[] = [];
  for (const { day, reason } of sorted) {
    const last = ranges.at(-1);
    if (last && last.reason === reason && nextDay(last.to) === day) {
      last.to = day;
      last.days += 1;
    } else {
      ranges.push({ from: day, to: day, reason, days: 1 });
    }
  }
  return ranges;
}
