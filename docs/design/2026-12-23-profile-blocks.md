# Energy profile in blocks, electric car and home charging compensation

Issue: #142. Status: proposed. Builds on `2026-12-23-heating-choice.md` and
`2026-12-11-electricity-analysis.md` §4.

## 1. Blocks

The profile page is divided into blocks (a list with a header each), in this order:

| Block        | Fields                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Household    | dwelling type, floor area, build period, residents                                                                                    |
| Solar panels | switch; when on: number of panels, Wp per panel, total kWp                                                                            |
| Heating      | heating, hot water                                                                                                                    |
| Electric car | switch; when on: type (hybrid or full electric), charge power (kW), distance per year (km), home charging (kWh, estimated or entered) |
| Home battery | switch; when on: capacity (kWh), power (kW)                                                                                           |

Location and sharing stay as separate blocks below, as now.

The switches are the existing profile flags (`solar`, `ev`, `battery`); a switch that was never touched stays "unknown" (CBS "total", not in any group), turning it off stores "no". Turning a block off (No) hides all its fields and clears every detail under it: solar panels (panels, Wp, kWp), car (type, charge power, distance, home charging) or battery (capacity, power). Turning it on again starts empty; the home charging estimate and the defaults are shown again. This also stops the home charging compensation.

## 2. Details (device only)

Details stay on this device (as today: `ProfileDetails`) and never go into the shared profile. New:

- `evType`: `hybrid` | `electric`.
- `evHomeKwh`: home charging kWh per year, only when the user typed a value.
- `solarPanels`, `solarWp`, `solarKwp`: panels, Wp per panel and total kWp. Panels and Wp give the total (kWp = panels x Wp / 1000, rounded to 0.01); changing either recalculates the total. A total typed directly stays as typed and clears the other two.
- `batteryKw`: battery power in kW.

Existing: `evKw`, `evKm`, `batteryKwh`.

## 3. Home charging

- **Estimate:** `evKm x 0.19` kWh per year (19 kWh per 100 km). For a hybrid, the distance is the electrically driven distance.
- **Field:** shows the entered value, else the estimate once a distance is entered (marked "estimated"). Typing a value sets `evHomeKwh` and marks it "entered"; clearing the field returns to the estimate. Without distance and without a value the field is empty.
- **Used value:** `homeKwh = evHomeKwh ?? round(evKm x 0.19)`, only when the car switch is on; otherwise 0.

## 4. Compensation in the comparison

`GET /electricity/comparison` gets an optional query parameter `homeChargingKwh` (0 to 100 000). It is not stored and not logged beyond the request line the server already writes (it goes in the query string like the profile flags); the stored reference value of the household for the app groups is never changed.

The server subtracts it from the household's own yearly import before comparing:

- `own.importKwh` and `own.perResidentKwh` are computed from `max(0, import - homeChargingKwh)`; `own.netKwh` likewise.
- The position in the app group distributions, the "all households" distribution and the CBS bands use that corrected value.
- The response says what was applied (`own.homeChargingKwh`), so the page can write "Corrected for X kWh of home charging (estimated|entered)". The existing EV note ("your import is higher, so the comparison is indicative") then reads: corrected for home charging.

Other households' values are not corrected: their stored references include their own cars; the correction only makes the own value comparable to a household without home charging.

## 5. Out of scope

Using the solar and battery details elsewhere (for instance to prefill the solar or battery analysis); charging away from home; separate tariffs for charging.

## 6. Tests

Draft/derivation helper (estimate, entered value, clearing, kWp from panels and Wp, kWp typed); settings schema for the new details; comparison route (subtraction, clamp at 0, per resident, net, note text); profile page blocks (switch shows fields, hides and clears them, home charging prefill).
