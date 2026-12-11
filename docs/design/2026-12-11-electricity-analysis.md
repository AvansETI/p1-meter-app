# Electricity analysis and the Analyse menu

- Issue: #116
- Status: **approved** (2026-12-11)
- Date: 2026-12-11
- Builds on: [gas analysis](2026-11-15-gas-analysis.md), [shared gas settings](2026-11-15-shared-gas-settings.md),
  [costs](2026-11-09-costs.md), [history](2026-11-09-history.md), [multiple EMONs](2026-12-08-multiple-emons.md)

## 1. Goal

An **Analyse** area with an electricity analysis next to the gas analysis, and one household
profile shared by both. Eight parts:

1. Base load (standby use)
2. Day profile
3. Month/year trend and forecast
4. Feed-in and estimated self-consumption
5. Comparison with CBS
6. Comparison with other app households
7. Peaks and power
8. Costs

## 2. Decisions

| Topic              | Decision                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Navigation         | One item **Analyse** with submenu Profile, Electricity, Gas; the Gas tab disappears (§3)                                           |
| On/off             | One switch in Settings (device preference); off removes the whole Analyse area (§3.3)                                              |
| No gas data        | Gas entry, gas calculations, gas-only profile fields and gas comparisons are left out                                              |
| Profile            | One shared profile for gas and electricity; sharing stays opt-in with one switch (§4)                                              |
| Profile detail     | EV, heat pump and battery are yes/no flags; optional details are used for own estimates only. Details imply "yes" (§4.2)           |
| Computation        | Pure functions in `packages/shared/src/electricity/`; the API applies them, the web app only draws (as for gas)                    |
| Data source        | InfluxDB counters `energy_consumed` / `energy_produced` and power `power_consumed` / `power_produced`, as used by history and live |
| Day boundaries     | Calendar days and hours in Europe/Amsterdam                                                                                        |
| Without profile    | Parts 1-4, 7 and 8 work without a profile; parts 5 and 6 need one                                                                  |
| Self-consumption   | Estimated from net import/export only (no generation meter); always shown with a note that it is an estimate                       |
| Minimum group size | 5 households, with the same fall-back as the gas analysis (§6.3)                                                                   |
| CBS                | Same table 85140NED, same fetch and `open-data` bucket; extra columns for electricity (§6.2)                                       |
| Attribution        | "Comparison: CBS StatLine (CC BY 4.0)" under the CBS comparison, as for gas                                                        |

## 3. Navigation

### 3.1 Structure

`NAV_ITEMS` in `apps/web/src/navigation.ts` replaces the `gas` item by one `analysis` item
(`/analysis`, icon `analyticsOutline`). Routes:

| Route                   | Page                                                  |
| ----------------------- | ----------------------------------------------------- |
| `/analysis`             | Overview with the entries below (mobile landing page) |
| `/analysis/profile`     | Shared profile (moved from Settings → Gas analysis)   |
| `/analysis/electricity` | Electricity analysis (new)                            |
| `/analysis/gas`         | Gas analysis (the current `GasPage`)                  |
| `/gas`, `/settings/gas` | Redirect to `/analysis/gas`, `/analysis/profile`      |

The gas-specific settings that are not part of the profile (base temperature, method, station,
baseline) stay on the gas page behind its own settings entry, so the profile page holds only
household facts.

### 3.2 Layouts

- **Mobile:** one tab "Analyse" that opens the overview page with three entries (Profile,
  Electricity, Gas). The tab bar stays short.
- **Desktop (side menu, from `lg`):** "Analyse" is expanded in the menu with its entries
  indented underneath. The split pane shows the chosen page.
- Entries that are not available are not listed (§3.3).

### 3.3 Visibility

| Condition                            | Result                                                          |
| ------------------------------------ | --------------------------------------------------------------- |
| Analyse switch off                   | No Analyse item; every `/analysis/*` route redirects to `/live` |
| Analyse switch on                    | Item shown with Profile and Electricity                         |
| Switch on and `capabilities.gas`     | Gas entry added                                                 |
| Switch on, no gas data               | No Gas entry; `/analysis/gas` redirects to `/analysis`          |
| No electricity data (`capabilities`) | Electricity entry hidden (defensive; kits always report it)     |

The switch is `settings.gas.enabled` today. It becomes `settings.analysis.enabled`, stays a
device preference in localStorage (not shared per EMON) and is shown in Settings. Migration: on
reading the stored settings, `analysis.enabled` takes the value of the old `gas.enabled`
(default true) and the old key is dropped on the next write. `useGasWarmup` runs only when the
switch is on and the household has gas, as today.

## 4. Shared profile

### 4.1 Fields

The existing gas profile (`GasProfileSchema` in `packages/shared/src/gas/profile.ts`) moves to
`packages/shared/src/profile/` as `HouseholdProfile` with the existing fields (`type`, `area`,
`period`, `residents`, `solar`, `heating`) and new fields:

| Field        | Values                                            | Used for                                  |
| ------------ | ------------------------------------------------- | ----------------------------------------- |
| `ev`         | yes / no / empty                                  | App comparison group, own estimates       |
| `heatPump`   | yes / no / empty (hybrid stays in `heating`)      | App comparison group, gas analysis (§4.3) |
| `battery`    | yes / no / empty                                  | App comparison group, feed-in note        |
| `evDetails`  | optional: charge power (kW), yearly distance (km) | Own estimate of the EV share              |
| `batteryKwh` | optional: capacity (kWh)                          | Explanatory note only                     |

The CBS has no classes for EV, heat pump or battery, so these fields never go into a CBS query
(§6.2).

### 4.2 Yes/no and details

The flag decides the comparison group. Filling in a detail sets the flag to "yes"; clearing
the flag clears its details. Details never enter the group key, so groups stay large enough.

### 4.3 Heat pump and gas

A full heat pump (`heatPump` yes and `heating` not `hybrid`/`boiler`) means the household has
no meaningful gas heating. The gas comparison is then skipped for it; nothing else changes
for gas.

### 4.4 Sharing and storage

- One opt-in switch on the profile page controls sharing for both analyses.
- Server table `profiles(hash, type, area, period, residents, solar, heating, ev, heat_pump,
battery, updated)` replaces `gas_profiles`; `hash` is the same salted HMAC of the signature.
  Details (§4.1) are never sent to the server.
- Migration: a one-off SQL migration copies `gas_profiles` and fills the new columns with NULL.
- Endpoints: `PUT/DELETE /api/v1/profile` replace `/api/v1/gas/profile`; the old routes stay as
  aliases for one release so installed clients keep working.
- Switching sharing off deletes the row, as for gas.
- Per-EMON storage follows [multiple EMONs](2026-12-08-multiple-emons.md): the profile belongs to
  the signature, details stay on the device.

## 5. Calculations

Let a "day" be a local calendar day. Hourly and quarter-hourly series come from one Flux query
on the counters/power fields, aggregated in the API.

### 5.1 Base load

Per night (00:00-05:00 local) the lowest hourly mean of net import power. Base load is the
**median of those nightly minimums over the last 90 days**, in W, and `W × 8.76` in kWh per
year. Nights with an EV charging or battery activity (hourly mean above 3× the median) are
excluded. Needs at least 30 valid nights, otherwise "not enough data".

Households with solar are measured at night only, when generation is zero.

### 5.2 Day profile

Mean import per hour of the day over the last 90 days, as three lines: weekdays, weekends and
holidays, plus a seasonal split (winter: Nov-Feb, summer: May-Aug) by a toggle. Holidays use
the existing calendar helper (`packages/shared/src/calendar.ts`). Hours with fewer than 5
samples are left out.

### 5.3 Trend and forecast

- Per month and year: import kWh, export kWh and net kWh; a dashed trend line connects the
  months over the years.
- **Forecast for the current year:** actual to date plus, for each remaining month, the mean of
  the same month in earlier years (at least one full year of data) scaled by the ratio of this
  year's usage to the earlier years in the same period. Without a full earlier year no forecast.
- Electricity is not weather-corrected, except for households with a heat pump or air
  conditioning; the page then shows the heat-pump share of use as an indicative line against
  the gas degree days (reusing §3.1 of the gas design).

### 5.4 Feed-in and self-consumption (solar only)

Shown only when `solar` is yes, or when the household has exported in at least 30 days.

- **Feed-in:** export kWh per day/month/year; yield of feed-in vs. import; the share of
  daytime hours with export.
- **Estimated self-consumption (lower bound):** in every hour with net export the household
  consumes at least its base load (§5.1) from its own generation. The estimate is
  `Σ over export hours of min(base load per hour, estimated generation)`, where the estimated
  generation in that hour is the exported energy plus the base load. In practice this means
  `selfUse ≈ base load × number of export hours`. It is a lower bound: real self-consumption
  (cooking, washing, EV) is higher. Every figure is labelled "estimate", with a note that there
  is no generation meter.
- With a battery the note says that feed-in and import are already influenced by the battery
  and the estimate is less reliable.

### 5.5 Peaks and power

- **Quarter-hour peak:** highest mean import power over a clock quarter, per month and the
  yearly top 3, with day and time.
- **Hours above a threshold:** number of quarters above a threshold in kW (default 3.0,
  adjustable on the page, local setting), per month.
- Quarters follow clock time in Europe/Amsterdam.

### 5.6 Costs

Uses the existing tariff module (`packages/shared/src/costs.ts`): cost per hour and per day from
the same counter deltas and the tariff version in force. Shown per day, month and year, with
import cost, export compensation and net. Same rules as the cost chart for missing tariffs
(prompt to fill them in).

## 6. Comparison

### 6.1 Reference value

One number per household: **import kWh per year over the last 365 days**, and the same per
resident when residents are known. It is computed only with at least 300 valid days and at
least 500 kWh.

### 6.2 CBS

- **Table:** 85140NED; the electricity columns are `GemiddeldeElektriciteitslevering_23`,
  `ElektriciteitsleveringPercentiel10_24`...`90_32`, `GemElektriciteitsleveringPerBewoner_33`,
  `ElektriciteitPerBewonerPercentiel10_34`...`90_42`, and the net delivery columns
  (`NettoElektriciteitsleveringGemiddelde_43` and its percentiles).
- **Storage:** extended measurement `cbs_electricity` in the `open-data` bucket, fetched with
  the same yearly OData loop as `cbs_gas`; a new column list per year, one extra request per
  year page.
- **Rows:** all dwellings (heating `Total`), plus rows with and without solar.
- **Matching:** uses `type`, `area`, `period`, `residents`, `solar` (empty becomes CBS "Total").
  `ev`, `heatPump` and `battery` are not CBS classes and are never sent.
- **What is compared:** delivered (import) kWh for households without solar; delivered and net
  for households with solar. The page shows percentile bands P10-P90 and the household's place.
- **Caveat:** CBS figures include households with EV and heat pump; the page notes that the
  household's own EV/heat pump makes it less comparable and shows that in the text when `ev` or
  `heatPump` is yes.

### 6.3 App households (nightly job)

- **Schedule:** same nightly job as gas, at 11:00.
- **Storage:** SQLite `electricity_reference(hash, import_kwh, export_kwh, updated_day)`.
- **Group:** shared profiles with the same values, including `ev`, `heatPump` and `battery`.
  Fall-back, one field dropped at a time: battery → EV → heat pump → solar → residents →
  construction period → floor area → dwelling type. Never fewer than 5 households. The page
  states the group used.
- **Endpoint:** only the user's own percentile and P10, P25, P50, P75, P90 and the group size
  `n`; never individual values or hashes.

## 7. API

All endpoints need a session and are rate-limited, like the gas endpoints.

| Endpoint                             | Query / body   | Response                                                                    |
| ------------------------------------ | -------------- | --------------------------------------------------------------------------- |
| `GET /api/v1/electricity/analysis`   | `from`, `to`   | base load, day profile, monthly/yearly rows, forecast, peaks, costs         |
| `GET /api/v1/electricity/solar`      | —              | feed-in rows and the self-consumption estimate (solar households only)      |
| `GET /api/v1/electricity/comparison` | profile fields | own reference value; app percentiles (all + group); CBS row for the profile |
| `PUT /api/v1/profile`                | profile        | 204; opt-in share                                                           |
| `DELETE /api/v1/profile`             | —              | 204; removes the shared profile                                             |

- **Validation:** zod schemas in `packages/shared`; unknown parameters return `invalid_format`.
- **Caching:** per (signature, parameters) until the next full hour, in memory.
- **Privacy:** unknown signatures get a neutral answer, as for the other endpoints.

## 8. Tests

- Shared pure functions: base load, day profile, forecast, self-consumption estimate, peaks,
  group fall-back.
- API: endpoints incl. rate limit and neutral answers; migration of `gas_profiles`.
- Web: navigation per condition in §3.3 (switch off/on, no gas), redirects of old routes,
  settings migration `gas.enabled` → `analysis.enabled`.

## 9. Build order

1. Navigation and the analysis switch (including the settings migration and redirects).
2. Shared profile (type move, server migration, new fields).
3. Electricity parts 1-4, 7, 8 (no profile needed).
4. CBS electricity fetch and comparison (5).
5. App comparison (6).

Each step is its own branch and merge; step 1 and 2 change existing behaviour and are released
before the electricity pages.

## 10. Out of scope

- A generation meter, or live inverter or battery integration
- Changing the gas calculations
- Weather correction of electricity (except the indicative heat pump line in §5.3)
