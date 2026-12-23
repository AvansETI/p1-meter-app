# Solar panel analysis

- Issue: #130
- Status: **draft** (2026-12-23)
- Date: 2026-12-23
- Builds on: [home battery](2026-12-23-home-battery.md), [costs](2026-11-09-costs.md),
  [tariff fields](2026-11-17-tariff-fields.md), [multiple EMONs](2026-12-08-multiple-emons.md)

## 1. Goal

Let the user define a planned solar installation and replay it over the past meter data, as if it
had been installed. The page answers: how much would it yield per month and per year, how much of
that would be self-consumed and how much fed in, what would it save in euro, and what is the
payback time. Optionally a home battery works together with the panels. Nothing here controls
equipment and nothing forecasts the future.

## 2. Decisions

| Topic          | Decision                                                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What-if        | Planned panels, added virtually to the measured quarter-hour flows, like the battery (#125). Existing panels: enter only the extra panels                               |
| Yield          | A **standard yield profile** (§4), no location, no weather service. The app states this on the page and in every explanation                                            |
| Time step      | One local quarter hour, the same quarters as the cost engine                                                                                                            |
| Cost and yield | Cost without panels minus cost with panels, both from the existing cost engine (`dayCost`). No second price model                                                       |
| Battery        | Optional, with **the same inputs as the battery analysis** (§3) and the same four strategies and explanations. Own settings per EMON, independent of the battery page   |
| Scenarios      | With and without net metering, own and comparison tariff profile, exactly as the battery analysis                                                                       |
| Payback        | Price of the installation (plus the battery price if added) divided by the yield of the last 365 days; same states as the battery (`years`, `never`, `not-enough-data`) |
| Where          | Calculation in `apps/api/src/solar/`; schemas in `packages/shared/src/solar/`; settings in a new table `solar_settings` per EMON                                        |
| Determinism    | No randomness, no clock inside the calculation                                                                                                                          |

## 3. Settings (per EMON, on the server)

| Field              | Rule                                                                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `panels`           | Whole number 1 to 200                                                                                                                                                                                                                                                                          |
| `wattPeakPerPanel` | Wp, 50 to 1000, default 400                                                                                                                                                                                                                                                                    |
| `azimuthDegrees`   | 0 to 359 compass direction the panels face, 180 = south                                                                                                                                                                                                                                        |
| `tiltDegrees`      | 0 to 90, 0 = flat                                                                                                                                                                                                                                                                              |
| `shadingPercent`   | Yield lost to shade, 0 to 100, default 0                                                                                                                                                                                                                                                       |
| `priceEur`         | Price of the installation incl. VAT, 0 to 200 000                                                                                                                                                                                                                                              |
| `battery`          | Optional block with exactly the fields of the battery analysis: `capacityKwh`, `depthOfDischargePercent` (90), `purchaseEur`, `roundTripEfficiencyPercent` (85), `maxChargeW` (2000), `maxDischargeW` (800) and the optional scenario overrides, validated by the same `BatterySettingsSchema` |

Shown next to the inputs: total power in kWp (`panels × Wp / 1000`). An "i" with an explanation
next to every field, like the battery. Saved with a version number and the same rate limit as the
battery settings. Orientation is entered as a direction choice (N, NE, E, SE, S, SW, W, NW) with
the degrees visible; tilt as a number.

## 4. Yield model (standard profile)

Per local quarter hour: `production = kWp × specificYield × monthShare × dayShape × orientation × (1 − shading/100)`.

- **Specific yield:** one constant (kWh per kWp per year for south at 35° in the Netherlands, about 900).
- **Month share:** twelve fixed fractions of that yearly yield (about 2 % in December, 14 % in June); the share of a month is divided over its days.
- **Day shape:** a bell between sunrise and sunset of a mid-month day at 52°N, normalised so a day adds up to 1.
- **Orientation:** a factor from azimuth and tilt (1.00 at south 35°, about 0.85 east or west at 35°, about 0.88 flat) by interpolation in a small table; east and west also shift the day shape towards morning or afternoon.
- All constants are calibrated once against PVGIS and then stored in code; no service is called at runtime and no location is needed.

Every day of a month gets the same shape (a typical day, no weather). The results are therefore
an indication of a typical year; the page says so (§7).

## 5. Simulation

Input per quarter: measured `importKwh`, `exportKwh` (assumed without the new panels), the price.

1. Net after panels: `net = import − export − production`; the new flows are `import' = max(0, net)` and `export' = max(0, −net)`.
2. With battery: the strategies of #125 (`self`, `trade`, `self-cheap`, `self-price`) run unchanged on `import'` and `export'` (same executor, plans and rules). The battery does not know the panels; it sees a household with that net flow.
3. The cost engine prices the baseline and the result for each scenario and profile with the running year balance.
4. Per quarter the **feed-in of the installation** is `max(0, export'' − export)`, with `export''` the flow after the optional battery; per month and year: `production`, `feedIn`, `selfConsumption = production − feedIn` (with a battery this includes what the battery stores and its losses, shown as its own line), `importAfter`.

Results per option, like the cards of the battery page: **Panels only** and, with a battery, **Panels + battery** per strategy (strategies that need a dynamic contract are marked and disabled on a fixed tariff, as there). The battery's own share is the difference between the two. Yield = baseline cost − cost with installation. Payback follows the battery rules (≥ 300 valid
days of the last 365, `never` when yield ≤ 0). Days that are skipped for the battery (no usage or no price) are skipped here too.

## 6. API

- `GET /solar/settings`, `PUT /solar/settings`: like the battery routes; 404-neutral for unknown signatures; rate limit 30 writes per hour.
- `GET /solar/simulation`: per profile and scenario: month and year rows (`productionKwh`, `selfConsumptionKwh`, `feedInKwh`, `importAfterKwh`, `batteryLossKwh`, costs), last 12 months, payback, `basis` (period, versions, skipped days), warnings. Cached until the next full hour with single-flight; 10 runs per hour.

## 7. Screens

New entry **Solar panels** under Analyse (after Battery), route `/analysis/solar`:

- Settings card (collapsible once saved, like the battery) with the fields of §3. "Add a battery" opens the same battery form as the battery page (the same component, labels, defaults, (i) explanations and validation); the battery price is entered there. A note: "Based on a standard yield profile for the Netherlands, not your location or the weather."
- Result cards, like the battery page: "Panels only" and, with a battery, one card per strategy ("Panels + battery: …"); the selected card drives the chart and table. Each card: yield per year, self-consumption and feed-in in kWh and % of yield, saved euro, payback time; an (i) explains the calculation (method, standard profile, the battery's share, numbers, standard profile, scenario, tariff profile).
- Chart per month: stacked self-consumption and feed-in; table per year.
- Household with panels already (`profile.solar`): note to enter only the extra panels. Without data or settings: neutral messages as on the battery page.
- Hourglass while calculating; texts in Dutch and English.

## 8. Tests

- Yield model: monthly shares add up to 1, a day shape adds up to 1, orientation factors (south 35° = 1, symmetric east and west), shading scales linearly.
- Battery: the same `BatterySettingsSchema` cases as #125; the four strategies keep the energy balance on the flows after the panels.
- Simulation: `self + feedIn = production` for random days; no negative flows; zero panels equals the baseline; with battery self-consumption is not lower than without.
- Cost: yield equals baseline minus cost with panels for one hand-computed day, per scenario.
- Routes and page: settings validation, rate limits, neutral errors; cards, explanation, standard profile note.

## 9. Build order

1. Shared schemas, settings table and routes. 2. Yield model. 3. Simulation and results (without battery). 4. Battery combination. 5. Page, chart, explanations, translations.

## 10. Open points for approval

- Specific yield and the orientation table are calibrated against PVGIS during the build; the first numbers above are estimates.
- The battery in the solar analysis is stored separately from the battery page; changing one does not change the other. The form is shared code.

## 11. Out of scope

- Location, weather, real production data, roof layout, detailed shading, inverter sizing, subsidies, financing, forecasts.
