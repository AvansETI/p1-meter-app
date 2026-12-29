# Solar and battery analysis: skip a day only for a real reason

Issue: #154. Status: proposed.

## 1. Problem

The solar and the home battery analysis (they share `BatteryService.load`) drop days from every
figure. Two things go wrong for a household whose data starts before its tariffs or before the
market prices:

1. A day is skipped when any quarter lacks a market price (`skipReason`, `battery/simulate.ts`).
   Market prices are only backfilled from August 2023 (`BACKFILL_FROM`, `prices/job.ts`), and the
   quarter price comes from nowhere else. A day on a **fixed** tariff never needs a market price,
   yet it is skipped as "no prices". Example: data from March 2023, a fixed contract: every day
   before August 2023 disappears.
2. A day without a tariff period is dropped **silently**: `dayRows` (`battery/results.ts`)
   discards any day for which `dayCost` returns a string (`no-tariff`). It is not in
   `skippedDays`, so the page just starts at the first tariff and the user is not told why
   (reported: "only 2026", tariffs started in 2026).

## 2. Decision

`skipReason` takes the tariff periods and decides per day:

| Day                                    | Reason                                         |
| -------------------------------------- | ---------------------------------------------- |
| no tariff period covers the day        | `no-tariff` (new)                              |
| no quarter has usage                   | `no-usage`                                     |
| dynamic period, a quarter has no price | `no-price`                                     |
| fixed period                           | never `no-price`: the market price is not used |

The tariff check comes first, so a day before the first tariff period is explained by the tariffs,
not by prices. The rule for `no-price` is the one used today, restricted to dynamic periods; the
cost engine (`electricity()` in `costs/engine.ts`) already ignores prices for fixed periods.

`dayRows` keeps its guard, but every day it would drop is now already in `skipped`. Days whose
cost the engine cannot compute for another reason are reported with the nearest existing reason
instead of vanishing (to check while building: whether gas can still make `dayCost` return
`no-usage` for the electricity-only analyses; the gas part is not used there).

## 3. API

- `skippedDays[].reason` in the battery and solar simulation responses gets the value
  `no-tariff` (`packages/shared/src/battery/api.ts`, `solar/api.ts`). Old clients only show an
  unknown reason text; no field is removed.
- `SkipReason` in `battery/simulate.ts` and the sensitivity run use the same function, so the
  battery sensitivity table gets the same days.
- No change to cache keys: the result changes only with the data, the tariffs and the settings,
  which the keys already hold.

## 4. App

A multi-year range would make today's list of one line per day hundreds of lines long (the
reported page shows ~900). The list is grouped:

- Consecutive days with the same reason become one line: `2023-03-03 – 2023-07-31: no market
prices (market prices exist from August 2023)`.
- `no-tariff` reads "no tariff entered for these days" and links to the tariffs page, so the
  user can add a period and see the years appear.
- The summary keeps counting days ("{{count}} days left out").

Texts: `battery.reason.no-tariff` (nl/en) and the range line; `battery.skippedHint` mentions tariffs.
The app manual (solar and battery chapters) states the three reasons and the August 2023 limit.

## 5. Consequences

- A household on a fixed tariff with tariff periods back to its first data gets the full history
  in the solar and battery analysis, also before August 2023.
- Dynamic contracts are unchanged: they still need prices, so they start in August 2023.
- Figures for existing households change on the next load (more days included). Nothing is
  stored, so nothing is migrated.

## 6. Tests

- `skipReason`: fixed period without prices → not skipped; dynamic without prices → `no-price`;
  no period → `no-tariff`; no usage → `no-usage`; tariff wins over price.
- Solar and battery service: days before the first tariff period are in `skippedDays` with
  `no-tariff`, not dropped silently; fixed tariff days before August 2023 count in the totals.
- Web: grouping of consecutive days into ranges; the tariffs link for `no-tariff`.

## 7. Out of scope

- Estimating prices before August 2023 for dynamic contracts.
- The gas and electricity cost analyses, and the history page: they have their own handling of
  missing tariffs and prices.
- Backfilling market prices before August 2023.
