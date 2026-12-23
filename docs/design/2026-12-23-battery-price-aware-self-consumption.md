# Home battery: price-aware self-consumption

Status: approved (2026-12-23). Extends `2026-12-23-home-battery.md` (#125). Issue: #126.

## 1. Goal

Strategy 1 (self-consumption) stores surplus as soon as it appears and gives it back as soon as
power is used. With a dynamic contract the value of a kWh differs per quarter hour, so this can
be wrong: surplus at 10:00 may be fed in at a good price, while at 13:00 the price is low or
negative and the battery is already full. Add a strategy that decides **in which quarters the
surplus is stored** and **in which quarters the stored energy covers your use**, using the
day-ahead prices.

## 2. Decisions

- A **fourth strategy**, `self-price` ("Self-consumption, price-aware"), next to the existing
  three. Strategies 1 to 3 stay as they are, so results remain comparable.
- It only applies to profiles with a dynamic import tariff (like strategies 2 and 3); otherwise
  the card says "needs a dynamic contract". With a fixed price and net metering feed-in is worth
  the same every quarter and the result would equal strategy 1.
- No grid charging and no feeding the battery into the grid: the battery only stores your own
  surplus and only covers your own use. This keeps it a self-consumption strategy; grid charging
  stays with strategy 3.
- Prices are known (day-ahead, today and tomorrow). Your use and surplus of the day are taken
  from the meter data of that day (perfect knowledge of that day). A real inverter does not
  know them in advance; this is stated on the page as an upper limit for this strategy, in the
  explanation behind its (i) button.

## 3. Model

Per local day, per quarter `i` (92/96/100), with known net import `imp_i` and surplus `exp_i`
(kWh) from the meter data, effective prices from the tariff in force:

- `buy_i`: what one more kWh imported costs (market price, supplier markup, energy tax, VAT);
- `sell_i`: what one more kWh fed in earns (market price or fixed compensation, minus selling
  fee, plus the markup refund under net metering where the contract has one).

The battery state is `soc` in kWh within `[0, U]` (usable capacity). Per quarter:

- store `c_i` from the surplus: `0 ≤ c_i ≤ min(exp_i, cMax·0.25/1000)`, `soc` rises by `c_i·η`;
- cover use `d_i` from the battery: `0 ≤ d_i ≤ min(imp_i, dMax·0.25/1000)`, `soc` falls by
  `d_i/η`, with `η = √roundTrip` as in the main design;
- time share `c/cMax + d/dMax ≤ 1` and discharge before charge, as in the main design.

Value of a quarter: `d_i·buy_i − c_i·sell_i`. The plan maximises the sum over the day by
dynamic programming over a grid of `soc` levels (same step rule and level cap as `planDay`), with
a terminal value for energy left at the end of the day of `η · mean(buy)` of the next day's
quarters in which use is expected (the quarters with the highest use share of the last 7
days, as for the reserve of strategy 3); if tomorrow's prices are unknown the terminal value is 0.
Ties go to doing nothing. A quarter without a price is simulated as self-consumption of strategy 1
(no plan for that quarter).

The plan is made once per day from the real `soc` at the start of the day, like `planDay`, then
executed per quarter with the same physics (`executeQuarter`).

> **Changed during implementation (#126):** the plan is a table of the value of the rest of the day
> over the state of charge, read with interpolation, instead of a grid of fixed steps: in a linear
> price world each quarter either idles, stores as much surplus as fits or covers as much use as
> the battery holds. Under net metering a fed-in kWh also saves the energy tax, so `sell` includes
> it while the year's net import is positive. The terminal value is tomorrow's mean import price.

## 4. Where it changes the code

- `apps/api/src/battery/plan.ts`: `planSelf(physics, soc, quarters)` next to `planDay`.
- `apps/api/src/battery/strategies.ts`: `self-price` in `STRATEGIES`, `plan: true`.
- A function in the cost engine module that gives `buy_i` and `sell_i` per quarter from a
  `TariffPeriod` and the net metering flag, built from the same terms `dayCost` uses, so plan and
  bill cannot disagree. A test checks that `d·buy − c·sell` equals the `dayCost` difference for a
  single quarter.
- `packages/shared/src/battery/api.ts`: `BATTERY_STRATEGIES` gets `'self-price'`; i18n names,
  hint and `calc.method` text (nl/en) for the (i) explanation.
- The simulation is already per profile for strategies with a plan; `dynamic` gates the card.

## 5. Tests

- `planSelf` with hand-computed days: a high price at 10:00 and a low one at 13:00 gives
  "export at 10:00, store at 13:00"; equal prices give the same result as strategy 1; a
  negative sell price at 13:00 stores everything that fits.
- Invariants for random days: `soc` within `[0, U]`, never more stored than surplus, never more
  delivered than use, energy balance with `η`.
- The result of `self-price` is never lower than strategy 1 on a dynamic profile, when the plan
  has the same terminal value assumptions (property test on random data); this is the check that
  would have caught the earlier problem with strategy 3.
- Service and web tests: four cards, "needs a dynamic contract" on a fixed profile.

## 6. Open points

- Terminal value (§3): last-7-days use pattern, or simply the mean buy price of tomorrow. The
  simple version first, if the property test in §5 holds.
- Whether strategy 3 should reuse the price-aware storing instead of its reserve rule. Not in
  this change.

## 7. Out of scope

Forecasting the sun, grid charging in this strategy, controlling a real inverter.
