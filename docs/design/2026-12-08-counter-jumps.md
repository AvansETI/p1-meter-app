# Counter jumps in the totals

Issue: #105. Status: approved; scope narrowed (see §1a).

## 1. Problem

On 2026-12-08 a household with a 2026 kit (V3.x) showed 54,622 kWh of return and a net of
-54,570 kWh in the day view. Data from the API for that day:

- Hours before 13:00 look normal (1-8 kWh per hour); the hour containing ~13:00 local time has
  `import = null` and `export = 54,615 kWh`; hours after that are normal again.
- The week before (since the first data on 2026-12-02) has small, plausible daily totals.

So one counter jumped up by ~54.6 MWh within one hour while the other went down. That is a
counter that was **re-based**: the kit started reporting different counter values (here: the
meter's real lifetime totals in place of the values it reported before; it coincides with a
firmware change). The first reading of a signature is _not_ the problem: `bucketDeltas` already
leaves a bucket without a baseline empty (`null`).

A negative step is already handled (`null`, the new value becomes the baseline). A jump **up**
is not: it is indistinguishable from real use, except that it is physically impossible.

## 1a. Root cause and scope (added after approval)

The jump is caused by replacing the old `emon2influx` parser by the new one on 2026-12-08 around
13:00 UTC. The old parser wrote production and consumption the wrong way round for the households
detected as `swapped`; the new one writes them as named. At the switch one counter jumps up by the
whole lifetime total and the other drops, for every household with swapped data (the 2019 and
2026 kits of the same household showed identical figures).

The proper fix is to correct the stored data (rewrite the swapped points in the bucket); that is
done outside this app and takes time. Until then and as a general safeguard, this change only
makes the app robust against an impossible step. It does **not** add a cut-over moment: the
orientation detection stays as it is and follows the corrected data. Readings after the switch
stay mis-oriented until the data is fixed.

## 2. Rule

A step of a counter is **implausible** when it exceeds what the household connection can deliver
in the time between the two readings:

- electricity (`energy_consumed`, `energy_produced`): more than **55 kW** x elapsed hours
  (the largest connection, 3 x 80 A, is ~55 kW),
- gas (`gas_delivered`): more than **100 m3/h** x elapsed hours.

An implausible step is treated exactly like a counter replacement (negative step today): that
bucket is `null`, the new value becomes the baseline for the next bucket, and totals that include
it are marked incomplete as today. No data is invented and nothing is written back.

The limits are constants in `packages/shared` (one place, documented), the electricity limit is the largest household connection: a
false positive hides real use for one bucket, a false negative shows nonsense for a day.

## 3. Where it applies

| Place                                                         | Change                                                                                                                                                                                              |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `history/buckets.ts` `bucketDeltas` (day to year views)       | after the negative check, `null` when `delta > MAX x hours` between the previous known bucket start and this bucket's end; needs the counter kind (electricity or gas) as a parameter               |
| `costs/usage.ts` `dayUsages` (quarter counters, costs, year)  | the same check per quarter step                                                                                                                                                                     |
| `live/service.ts` today totals via `counterDeltas` (`spread`) | replace `spread()` by a step-wise sum: `elapsed()` + `difference()`, keep steps with `0 <= delta <= MAX x elapsed`; the live "today" figure then also ignores a jump (verify the Flux on real data) |
| `data/orientation.ts` (swapped counters)                      | check that a jump cannot flip the detection; if it can, ignore implausible steps there too                                                                                                          |

## 4. Not changed

- Stored data in InfluxDB is never touched.
- The first reading of a signature stays a baseline only (existing behaviour, now covered by a test).
- A genuinely implausible figure for a day shows as incomplete, like a gap or a replaced meter.

## 5. Tests

- `bucketDeltas`: normal steps, negative step, jump up (null, next bucket correct), jump after a
  gap (limit uses the elapsed time, so a long offline period with real use is not hidden), first
  reading only, gas limit.
- `dayUsages`: a jump in one quarter does not reach the day, month or year totals or the costs.
- History service: day view with the shape of the report (import null and export jump in one
  hour) gives realistic export and `complete: false`.
- Live today: fake source with a jump.

## 6. Build order

1. Constants in `packages/shared`, `bucketDeltas` with tests.
2. `dayUsages` with tests.
3. Live `counterDeltas` (Flux) with tests.
4. Orientation check; release notes.
