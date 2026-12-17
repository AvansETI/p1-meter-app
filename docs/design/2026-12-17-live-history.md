# Live tab: look back per day (#119)

## Goal

The Live tab can show any earlier day: previous/next buttons, a date picker, a "Now" button and
(on touch screens) a horizontal swipe. Today stays the default and stays live.

## Behaviour

- **State:** the selected day is the query parameter `?dag=YYYY-MM-DD` on the Live route.
  Absent, invalid, in the future or equal to today = today (the parameter is dropped). Navigation
  uses `history.replace`, so the back button leaves the tab instead of stepping through days.
- **Navigation bar** (below the toolbar, inside the content): `‹` | date button | `›` | "Now"
  (only on a past day). The date button shows e.g. "di 15 dec" and opens `IonDatetime` in a modal
  with `min` = day of the first data point, `max` = today. `›` is disabled on today, `‹` on the
  first day with data.
- **Swipe:** a touch handler on the content container. Horizontal movement > 60 px and
  |dx| > 2 × |dy| switches day (swipe right = previous, left = next). Ignored when the touch
  starts inside a chart canvas, so tooltips and vertical scrolling are not disturbed.
- **Today** (no parameter): exactly as now; nothing changes.
- **Past day:**
  - The live card and `StatusLine` are replaced by a day summary: peak import, peak export (if
    the household exports) and mean net power over the day, taken from the day's series. No SSE
    updates are applied (the stream stays open but its values are not shown).
  - "Today" totals and costs get the day as heading ("Totals", "Costs", with the date in the nav
    bar) and show that day's numbers.
  - The power chart shows 00:00–24:00 local time in 5-minute steps; the gas chart shows that day's
    24 hours. DST days have 23/25 hours; the x-axis follows the actual range.
- **No data** on a day (before the first point or a gap): empty state "No data for this day"
  instead of the charts; the nav bar stays usable.
- **Resolution:** the 5-minute window mean is kept for every day (fixed, so no downsampling
  logic). If the bucket has coarser data for old days, the mean over the available points is
  used; gaps stay `null`.

## API

All four existing endpoints get an optional `date=YYYY-MM-DD` query parameter (Europe/Amsterdam
day). Without it the behaviour is unchanged. Validated with zod; a malformed date, a future date
or a date before the household's first point returns `400 invalid_format` / is clamped as for
the costs routes. Unknown signatures keep responding neutrally.

| Endpoint           | With `date`                                                                    |
| ------------------ | ------------------------------------------------------------------------------ |
| `GET /live/today`  | counter deltas between local midnight of `date` and the next midnight          |
| `GET /live/recent` | 5-minute means over that local day (`stepSec` 300)                             |
| `GET /live/gas`    | per-hour gas for that local day                                                |
| `GET /costs/today` | cost of that day via `CostService.days(date, date)`; no pro-rata for past days |

Plus one new small endpoint `GET /live/range` returning `{ firstDay: 'YYYY-MM-DD' }` (from
`HouseholdDataSource.firstPoint`, already cached by capabilities where possible) for the picker
`min`.

Implementation notes:

- `HouseholdDataSource.recentPower(signature)` becomes `recentPower(signature, from?, to?)`
  (default: last 24 h, as now). `counterDeltas` already takes `since`; add an optional `until`.
  `gasHourly(signature, from)` gets an optional `to`. `fake.ts` follows.
- `LiveService` cache keys become `signature` for today and `signature|date` for past days.
  Past days are immutable once complete, so they get a long TTL (1 h) and a small max; today keeps
  the 1-minute TTL. A past day within the last 15 minutes after midnight can still receive late
  points; the 1 h TTL is acceptable.
- The rolling "last 24 h" series of today is not changed: it remains the default view.
- Rate limiting: the existing per-session limits apply; a date cannot be used to enumerate
  anything because the signature still comes from the session.

## Frontend

- `useLiveDay()` hook: reads/writes `?dag=`, exposes `{ day, isToday, prev, next, set, now }`.
- Queries in `live/queries.ts` take `day` and include it in the query key; past days use
  `staleTime: Infinity`, today keeps the current refetch behaviour. Neighbouring days are not
  prefetched (keeps requests low; revisit if swiping feels slow).
- New components: `DayNav` (buttons + `IonDatetime` modal), `DaySummary`, `useSwipe`.
- i18n keys for nl/en (and the other existing languages): day navigation labels, "Now", "No data
  for this day", summary labels.
- Accessibility: buttons have labels, swipe is an extra, not the only way; date button is a real
  `<button>`.

## Tests

- API: date parsing/validation, local-day boundaries including both DST changes, cache key
  separation, unchanged behaviour without `date`.
- Web: `useLiveDay` URL handling (invalid/future → today), `DayNav` disabled states,
  `LivePage` shows summary instead of the live card on a past day, swipe thresholds.

## Open points

- Where the first-day lookup comes from in the lowest-cost way (existing `firstPoint` query is a
  full-range `first()`; cache per signature for a day).
- Whether to prefetch the previous day after load (decide after trying it on a phone).

## Out of scope

Other tabs, dragging/panning the chart, week/month views.
