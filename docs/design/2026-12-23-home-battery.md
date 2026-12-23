# Home battery analysis

- Issue: #125
- Status: **approved** (2026-12-23)
- Date: 2026-12-23
- Builds on: [costs](2026-11-09-costs.md), [electricity analysis](2026-12-11-electricity-analysis.md),
  [tariff fields](2026-11-17-tariff-fields.md), [multiple EMONs](2026-12-08-multiple-emons.md)

## 1. Goal

Let the user define a virtual home battery and replay it over the past meter data, as if it had
been installed. The page answers: what would it have earned per month and per year, per strategy,
with and without net metering, and what is the payback time. Nothing here controls a real battery
and nothing forecasts future prices.

## 2. Decisions

| Topic               | Decision                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Yield               | Cost of the household **without** battery minus cost **with** battery, both from the existing cost engine (§4.5). No second price model |
| Time step           | One local quarter hour, the same quarters as the cost engine (92, 96 or 100 per day)                                                    |
| Input               | Quarter-hour `importKwh` / `exportKwh` and the day-ahead price, as produced by `dayUsages` for the costs                                |
| Real battery        | The meter data are assumed to be **without** battery. A household with `battery` = yes in its profile gets a warning (§8)               |
| Strategies          | Three: self-consumption, day-ahead trading, self-consumption plus cheap buying (§5)                                                     |
| Scenarios           | Every strategy runs with net metering (rules until 2026, applied to all years) and without (rules from 2027, applied to all years)      |
| Tariff profile      | Results for the own tariff profile and, when set, the comparison profile. No new tariff inputs (§4.6)                                   |
| Where the code runs | Simulation in `apps/api/src/battery/` (next to the cost engine); schemas and settings types in `packages/shared/src/battery/`           |
| Determinism         | No randomness, no clock inside the simulation; same input gives the same output                                                         |
| Not an optimum      | Strategies 1 and 3 are rules, strategy 2 is a plan on known prices. The page says that results are an indication                        |

## 3. Settings (per EMON, on the server)

| Field                         | Default | Range        | Notes                                                                          |
| ----------------------------- | ------- | ------------ | ------------------------------------------------------------------------------ |
| `capacityKwh`                 | —       | 0.5 – 100    | Nominal (rated) capacity. Required                                             |
| `depthOfDischarge`            | 90 %    | 10 – 100 %   | Share of the nominal capacity that is used; usable `U = capacity × DoD` (§4.2) |
| `purchaseEur`                 | —       | 0 – 100 000  | Required; used for payback only                                                |
| `roundTripEfficiency`         | 85 %    | 50 – 100 %   | Whole cycle, AC to AC (§4.2)                                                   |
| `maxChargeW`                  | 2000    | 100 – 20 000 | AC power drawn from house/grid                                                 |
| `maxDischargeW`               | 800     | 100 – 20 000 | AC power delivered (plug-in battery class)                                     |
| `scenario.compensationPerKwh` | tariff  | 0 – 1        | Optional override, scenario without net metering, fixed tariffs only           |
| `scenario.feePerKwh`          | tariff  | -1 – 1       | Optional override, scenario without net metering, all tariffs                  |

- Storage: SQLite table `battery_settings(signature PRIMARY KEY, json, version, updated_at)`, one
  numbered migration. Optimistic saving with `If-Match: <version>` and `409`, like the tariffs. No
  version history.
- Validation with zod in `packages/shared/src/battery/settings.ts`; unknown keys are rejected.
- Same rules as tariffs for writes: any valid session may save, 30 saves per hour per household,
  masked signature in logs.
- Until capacity and purchase price are saved the page shows the form only.
- The overrides change only the simulated no-net-metering scenario; the saved tariffs are never
  touched, and the page shows when an override is active.

## 4. Simulation model

### 4.1 State and flows per quarter

Per quarter `q` of length `h = 0.25` h the model has:

- household flows from the meter, **without** battery: `imp` and `exp` (kWh, both ≥ 0; both can
  be above zero in one quarter because the meter counts the directions separately);
- the day-ahead price `p` (EUR/kWh excl. VAT), possibly missing;
- the state of charge `soc` (kWh, 0 ≤ soc ≤ `U`, the usable capacity `capacityKwh × depthOfDischarge`), carried from quarter to quarter.

A strategy decides two AC-side energies for the quarter: `c` (charged) and `d` (delivered).
The result is the modified flows `imp'` and `exp'` that go to the cost engine.

### 4.2 Physics (identical for every strategy)

- `η = sqrt(roundTripEfficiency)`; charging stores `c × η`, delivering `d` takes `d / η` from the
  store. One cycle therefore returns `η²` = the configured round-trip efficiency. Standby losses
  are not modelled (§11).
- Power limits per quarter: `c ≤ maxChargeW × h / 1000`, `d ≤ maxDischargeW × h / 1000`.
- Time share: `c / cMax + d / dMax ≤ 1`, because a battery cannot charge and deliver at the same
  moment. When a strategy wants both in one quarter, `d` is served first and `c` gets what is left
  of the time share.
- Capacity: `c ≤ (U − soc) / η`, `d ≤ soc × η`.
- Update: `soc' = soc + c × η − d / η`. The executor clamps every request to these limits, so a
  strategy can ask for too much and the balance still holds (tested as an invariant).

### 4.3 Effect on the meter flows

The battery first serves the household and only then the grid, in both directions:

```
d to house = min(d, imp)            imp' = imp − d to house + c from grid
d to grid  = d − d to house         exp' = exp − c from surplus + d to grid
c from surplus = min(c, exp)
c from grid    = c − c from surplus
```

(`d` is applied before `c`.) Energy bookkeeping check per quarter:
`(imp' − exp') − (imp − exp) = c − d`.

### 4.4 Gaps and missing data

- Quarter with unknown usage (`null`): the battery stays idle, `soc` unchanged, the quarter
  counts as 0 for the engine exactly as in the baseline.
- The engine already spreads use over a gap (costs design §3.2); those quarters are simulated as
  normal and the day keeps its `estimated` flag.
- A day with **a missing price** for any quarter that has usage is **skipped for every strategy and
  for the baseline**, so strategies stay comparable and a fixed-tariff run is not ahead of a
  dynamic one by having more days. A skipped day is idle for the battery (`soc` unchanged) and is
  reported with its date and reason (`no-price`, `no-usage`) in the response.
- The run starts at the first day with data, with an empty battery (`soc = 0`).

### 4.5 Cost with and without battery

For one tariff profile, one scenario and one strategy, days are processed in order within every
calendar year (net metering needs the running year balance from 1 January):

1. `baseline`: `dayCost(usage, periods, balance)` on the unmodified quarters.
2. `battery`: the same call on the quarters with `imp'`/`exp'`, with its own running balance.
3. `yield(day) = baseline cost − battery cost`; months and years are sums of days.

Changes to the existing engine (small, no change in behaviour for the costs pages):

- `dayCost` gets an optional `netMetering?: boolean`. Default stays `year ≤ LAST_NET_METERING_YEAR`.
  The simulation sets it to `true` or `false` for the whole run, for every year.
- The export overrides of §3 are applied by passing a copy of the tariff period with the changed
  `export` fields; the engine itself does not know about them.

Fixed costs, tax reduction and gas are identical with and without battery, so they cancel in the
yield; the yield is computed on the electricity part (energy, netting, export compensation, fee).
Under net metering the yield therefore includes the year balance effect: charging from surplus
reduces export, which changes what is left to net against import over the year.

### 4.6 Tariff profiles

Results are produced for the profile `own` and, when the household has one, `compare` (the
second profile from the tariff screen, [costs](2026-11-09-costs.md) §5). This is how "own tariff
versus a dynamic contract" becomes visible: the user stores a dynamic contract as the comparison
profile. Without a dynamic profile the page links to the tariff screen to add one. No new tariff
fields are introduced.

## 5. Strategies

A strategy is a function from `(soc, imp, exp, plan)` to a request `(c, d)` for one quarter; the
executor of §4.2 and §4.3 does the rest. Two strategies need a price plan (§5.4).

### 5.1 Strategy 1: maximise self-consumption (reactive, no prices)

```
d = imp          (cover all import)
c = exp          (store all export)
```

Both are requested every quarter and clamped by §4.2. The strategy never imports to charge, so
without export it never does anything. Prices are not used to decide; the engine values the result.

### 5.2 Strategy 2: day-ahead trading (planned on prices, ignores the house)

A stand-alone trader: it knows the prices but not the household use.

- The plan of §5.4 says per quarter: charge from the grid, deliver, or idle.
- `charge`: request `c = cMax` (the plan's energy), `d = 0`. `deliver`: `d = dMax`, `c = 0`.
- Delivered energy first lowers the household's import (§4.3) and the rest is exported, so the
  battery earns the import price where the house uses power and the export price otherwise. The
  engine values both with the real tariff.
- With a fixed tariff the day-ahead plan has no counterpart in the price the household pays; the
  result is then small or negative. That is the intended comparison with a dynamic contract.

### 5.3 Strategy 3: self-consumption plus cheap buying

Strategy 1 as the base, extended with grid charging:

- In quarters the plan of §5.4 marks `charge`: `c = max(exp, plan energy)` and `d = 0`.
- In every other quarter: strategy 1 (`d = imp`, `c = exp`).
- Planned `deliver` quarters are ignored; discharge stays reactive (the house decides when).
- **Room for the sun:** grid charging stops at `U − reserve`, where `reserve` is the mean
  daily export of the previous 7 days in stored energy (`× η`), capped at `U`. Without
  export the reserve is 0. This keeps the battery from being full when the surplus arrives.
  Only past data are used.
- Reactive discharge is also held back in a quarter where `p` is below the day's charge
  threshold (§5.4), so the battery does not empty itself at the moment it would be recharged
  cheaply.

### 5.4 Price plan (strategies 2 and 3)

The plan is made per local day from the day-ahead prices only. Prices of the next day are known
from ~13:00, so at midnight both days are known: the plan covers **the day and the next day** (up
to 200 quarters) and only today's part is executed; without next-day prices the plan covers today.

- Signal: day-ahead price `p` (EUR/kWh excl. VAT), independent of the tariff. The plan is the
  same for every tariff profile; only the valuation differs.
- Dynamic programme over the quarters; state is `soc` in `N = 40` equal steps; an action is a
  charge or discharge to any reachable level within the power limits (bounded number of
  transitions per quarter because of §4.2). The value per quarter is `−p × c + p × d`.
- A cycle must pay for its losses: a discharge is only planned when `p_discharge × η² − p_charge >
minSpread`, with `minSpread = 0.02` EUR/kWh (constant, excl. VAT, avoids cycling on noise).
  Enforced by charging `minSpread` per kWh charged.
- Terminal value 0 at the end of the horizon; start state is the real `soc` of the simulation, so
  days run in order and depend on earlier days. Planned intentions are executed by §4.2, so a
  plan that is wrong about the household simply under-delivers.
- Per day the plan yields `charge quarters`, `deliver quarters` and the `charge threshold` (the
  highest price of a planned charge quarter, used in §5.3).
- **Changed during implementation (#125):** the number of steps is not fixed at 40: the step is
  the smallest of `U / 40` and half the energy that one quarter can move in either direction
  (at most 400 steps), so a slow discharge power still gets at least one step per quarter. A
  quarter without a known price (usage unknown) is never traded in, but energy is held through it.
  Measured: 0.2 s per simulated year at 5-10 kWh and 0.7 s at 40 kWh, per strategy.
- Cost: about `200 × 40 × 10` operations per day; one year of one strategy stays well under a
  second. To be measured in the build; if too slow, the number of steps `N` is the knob.

### 5.5 What a strategy never does

Never exceeds the usable capacity `U` or the power limits, never has `soc < 0`, never charges and delivers in the same
moment (time share), never uses data of a later quarter than the plan allows (prices of the next
day yes, household flows of the future no).

## 6. Results

### 6.1 Per scenario, strategy and profile

| Output         | Definition                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `months`       | per calendar month: baseline cost, battery cost, yield (EUR), kWh charged, kWh delivered, cycles |
| `years`        | the same per calendar year (partial years marked)                                                |
| `last12`       | yield over the last 365 complete days that are not skipped                                       |
| `paybackYears` | `purchaseEur / last12.yield`                                                                     |

- Cycles = `delivered kWh / U`.
- **Last 12 months:** needs at least 300 valid days in the 365; the yield is scaled by
  `365 / validDays` (same rule as the reference value of the electricity design §6.1). Less data:
  `payback = null`, reason `not-enough-data`.
- **Payback states:** `years` (one decimal) when the yield is positive; `never` when the yield is
  zero or negative, with the message "The battery would not have earned its cost back with this
  strategy"; `>30` shown when the payback exceeds 30 years.
- Payback ignores degradation, price changes and interest; the page says so.

### 6.2 Sensitivity

For one chosen strategy, scenario and profile, a grid of payback years:

- capacities: the own capacity plus 2, 5, 10 and 15 kWh (unique values, sorted);
- round-trip efficiencies: the own efficiency plus 80 %, 85 %, 90 %, 95 % (unique values, sorted).
- The purchase price scales **linearly** with nominal capacity (`purchaseEur / capacityKwh × capacity`);
  stated on the page. Efficiency does not change the price.
- Each cell is a full run over the last 365 days (at most 25 cells per request: 5 capacities ×
  5 efficiencies). Cells use the same skip and scale rules as `last12`; without 300 valid days
  every cell says `not-enough-data`. Depth of discharge, powers and the scenario overrides are
  those of the saved settings.
- The cells run one after the other and give the server back to other requests in between,
  because a run is CPU work (a few seconds in the worst case for strategies 2 and 3).

## 7. API

All endpoints need a session, return the neutral answer for unknown signatures, use zod schemas
from `packages/shared/src/battery/api.ts` and reject unknown parameters with `invalid_format`.

| Endpoint                          | Query / body                                             | Response                                                |
| --------------------------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| `GET /api/v1/battery/settings`    | —                                                        | `{ settings \| null, version }`                         |
| `PUT /api/v1/battery/settings`    | settings, header `If-Match`                              | `{ settings, version }`; `409` on conflict              |
| `GET /api/v1/battery/simulation`  | `from?`, `to?` (days, default: all data up to yesterday) | results of §6.1 for all strategies, scenarios, profiles |
| `GET /api/v1/battery/sensitivity` | `strategy`, `scenario`, `profile`                        | grid of §6.2                                            |

`simulation` response shape (abridged):

```
{
  basis: { from, to, validDays, skippedDays: [{ day, reason }], settingsVersion, tariffVersion },
  profiles: [{
    profile: 'own' | 'compare',
    scenarios: [{
      netMetering: true | false,
      baseline: { last12Eur },
      strategies: [{ id: 'self' | 'trade' | 'self-cheap', months, years, last12, payback }]
    }]
  }],
  warnings: ['has-battery', 'export-override', 'no-dynamic-profile', ...]
}
```

- Without saved settings: `404`-style neutral error code `no_settings`.
- A missing tariff makes the profile `unknown: 'no-tariff'` instead of failing the request.
- **Caching:** in memory per `(signature, settingsVersion, tariffVersion, last complete day, from, to)`
  until the next full hour, with single-flight so concurrent requests share one run.
- **Rate limit:** 10 `simulation` and 10 `sensitivity` requests per hour per household (heavier
  than the other analysis endpoints), 30/hour for settings writes.
- **Usage loading:** the quarter-hour usage with prices comes from the same loader as
  `/costs/days`; if that code is private to `CostService`, it is extracted into a method both use
  (no change in behaviour, covered by the existing tests).

## 8. Screens

New entry **Home battery** (`/analysis/battery`, id `battery`) under Analyse in `ANALYSIS_ITEMS`
(`apps/web/src/navigation.ts`), after Electricity. It follows the visibility rules of the
electricity design §3.3 (Analyse switch on, electricity data present). The Gas-only rule does
not apply. Mobile: listed on the Analyse overview; desktop: indented in the side menu.

Page, top to bottom (one column on mobile, two on desktop from `lg`):

1. **Battery settings** card: capacity, depth of discharge, purchase price, efficiency, max
   charge and discharge power, and a collapsed "Scenario without net metering" part with the two export overrides.
   Saving per field group; errors in the same style as the tariff screen. **Every setting has
   an info button** (an "i" in a circle, `informationCircleOutline`) next to its label that opens
   a short explanation (popover on desktop, sheet on mobile; keyboard and screen-reader
   accessible, `aria-label` "Explanation: <setting>"). The texts live in the i18n files (Dutch
   and English):

   | Setting                         | Explanation                                                                                                                                                                                                  |
   | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | Capacity                        | The rated capacity of the battery in kWh, as on the data sheet. Not all of it is used, see depth of discharge.                                                                                               |
   | Depth of discharge              | The share of the capacity that is actually used. 90 % means the battery is never charged above or discharged below the outer 10 %, which protects its life. Usable capacity = capacity × depth of discharge. |
   | Purchase price                  | What the battery costs, including installation and VAT. Only used to calculate the payback time.                                                                                                             |
   | Round-trip efficiency           | The share of the energy you put in that comes back out, over a full charge and discharge, including converter losses. 85 % means 15 % is lost.                                                               |
   | Max charge power                | The most power the battery can draw from your home or the grid, in watts. Limits how fast it fills.                                                                                                          |
   | Max discharge power             | The most power the battery can deliver, in watts. Plug-in batteries are often limited to 800 W. Limits how much consumption it can cover.                                                                    |
   | Feed-in compensation (scenario) | What you get per kWh delivered to the grid in the scenario without net metering. Empty uses the value from your tariffs.                                                                                     |
   | Feed-in fee (scenario)          | What the supplier charges per kWh delivered, in the scenario without net metering. A negative value is a bonus. Empty uses your tariffs.                                                                     |

2. **Summary**: one card per strategy with the yield of the last 12 months for both scenarios
   (net metering / without) and the payback; a segmented control for the tariff profile (own /
   comparison, only when a comparison profile exists); a hint to add a dynamic contract when none
   of the profiles is dynamic.
3. **Yield chart** (echarts, like the history charts): grouped bars per month per strategy, a
   toggle net metering / without. Tapping a month shows baseline cost, battery cost, yield, kWh
   charged and delivered.
4. **Years table**: per year and strategy, both scenarios side by side.
5. **Sensitivity**: strategy selector and the capacity × efficiency table of payback years; the
   own setting is highlighted.
6. **Notes**: results are an indication; no degradation, standby losses or price changes;
   skipped days (count, expandable list); the warnings of §7. For a household with `battery` = yes
   in its profile: "Your meter data already include your battery, so this simulation is not
   reliable." The page still works.

States: loading uses the existing hourglass; `no_settings` shows only card 1; `not-enough-data`
and `never` show the messages of §6.1 instead of a number; results are calculated on the server,
the app only draws them. Texts in Dutch and English in the existing i18n files.

> **Changed during implementation (#125):** the explanation of a setting opens inline below the
> field (toggle button with `aria-expanded`) instead of in a popover or sheet, so it works the
> same on iOS, Android and desktop. The sensitivity table is only requested when the user asks
> for it (it is the heaviest call). The comparison profile switch is shown only when the API
> returns a comparison profile.

> **Existing battery (#125):** with `battery` set in the profile the page tells the user to enter
> only the extra battery and to read the result as an upper limit (the first battery's behaviour
> is unknown and two batteries steering each other is not modelled).

> **Plans follow the tariff (#125):** the price plan of strategies 2 and 3 only uses the day-ahead
> prices on days where the import tariff of the profile is dynamic. With a fixed tariff the market
> price changes nothing on the bill, so strategy 2 does nothing and strategy 3 equals strategy 1
> (before, grid charging on market prices lost the round-trip losses on a fixed tariff). The
> strategies with a plan are therefore simulated per profile.

> **Result cards (#125):** every profile result carries `dynamic` (some period has a dynamic import
> tariff). Without it strategies 2 and 3 are shown as "needs a dynamic contract" instead of
> numbers, and left out of the chart. Every strategy card has an (i) button that shows how its
> figures came about: method, costs without and with the battery, the yield, the scaling to a full
> year, the payback calculation and the battery assumptions.

## 9. Tests

Pure functions (Vitest, no clock, no network):

- Executor: power limits, time share, capacity bounds, efficiency (one full cycle returns the
  round-trip efficiency), `soc` never outside `[0, U]`, DoD 100 % and 50 % (property-style loop over random
  but seeded input), bookkeeping identity of §4.3.
- Strategies: each rule on small hand-made days (surplus then evening import; flat prices;
  steep prices; no export; no import).
- Price plan: known small price curves with a hand-computed optimum; `minSpread`; next-day
  horizon; flat prices give an idle plan.
- Engine: `netMetering` override gives the old result by default; with override a 2027 day uses
  net metering and a 2026 day does not.
- Results: month/year sums, last-12 scaling, payback states (positive, zero, negative, `>30`,
  not enough data), skipped days, empty data, gaps, DST days (92 and 100 quarters).
- Sensitivity: purchase price scaling, own capacity highlighted, unique sorted capacities.
- API: settings save and conflict, validation errors, neutral answers, rate limit, cache and
  single-flight, `no_settings`.
- Web: navigation entry and its visibility, settings form validation (including DoD default 90 %), an info button with text for every setting, payback messages, profile
  toggle only with a comparison profile, warning for `battery` = yes.

## 10. Build order

1. Engine `netMetering` override and the usage-loading extraction (no behaviour change).
2. Shared schemas, settings table and settings endpoints.
3. Simulation core: executor, strategy 1, results and payback (`simulation` endpoint).
4. Price plan, strategies 2 and 3.
5. Sensitivity endpoint.
6. Web: navigation, settings card, summary, chart, table, sensitivity, notes.

Each step is its own feature branch and merge into `develop`; steps 1-2 do not change visible
behaviour.

## 11. Open points for approval

1. **Standby losses.** A real battery uses 10-20 W when idle (~100-175 kWh a year, which can
   eat a large part of the yield of a small battery). Out of the settings list in the issue, so
   not modelled; adding an optional `standbyW` is small. Proposal: leave it out, mention it in the
   notes.
2. **Planning on day-ahead prices for fixed tariffs.** Strategies 2 and 3 plan on the market
   price for every profile. For a fixed tariff this shows what a day-ahead trader would earn
   under that contract (little). Alternative: plan on the profile's own marginal price (useful
   for double tariffs: night versus day). Proposal: market price only, as the issue says.
3. **Skipped days idle the battery.** Alternative is to reset `soc` to empty; the difference
   matters only after long gaps.
4. **Scale of sensitivity.** The fixed capacity ladder (2, 5, 10, 15 kWh) assumes plug-in to
   small home batteries; larger systems would need other steps.

## 12. Out of scope

- Peak shaving and capacity tariffs
- Scaling the solar installation
- Controlling or reading a real battery
- Forecasting future prices, degradation, financing
