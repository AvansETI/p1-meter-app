# Heating and hot water choices in the household profile

Issue: #138. Status: proposed.

## 1. Problem

The household profile asks about heating twice: `heating` (boiler or block heating, hybrid heat pump) and a separate `heatPump` yes/no for a full electric heat pump. "Boiler or block heating" mixes an individual boiler with collective heating, which behave differently: block or district heating usually means no own gas connection. The user finds one list more logical.

## 2. Decision

`heating` becomes the only heating field, with these values (profile page order):

| Value      | nl                                | en                        |
| ---------- | --------------------------------- | ------------------------- |
| (unset)    | Onbekend                          | Unknown                   |
| `district` | Stadsverwarming of blokverwarming | District or block heating |
| `boiler`   | Cv-ketel                          | Boiler                    |
| `hybrid`   | Hybride warmtepomp                | Hybrid heat pump          |
| `heatpump` | Volledig elektrische warmtepomp   | Full electric heat pump   |

The `heatPump` flag and the question "Elektrische warmtepomp" are removed.

### 2a. Hot water

A new question **Warm water** (`hotWater`) next to Verwarming, always asked, because hot water can differ from space heating (for instance a heat pump with an electric boiler):

| Value            | nl                                | en                         |
| ---------------- | --------------------------------- | -------------------------- |
| (unset)          | Onbekend                          | Unknown                    |
| `electricBoiler` | Elektrische boiler                | Electric boiler            |
| `heatPumpBoiler` | Warmtepompboiler                  | Heat pump boiler           |
| `gas`            | Gasboiler of cv-combiketel        | Gas boiler or combi boiler |
| `district`       | Stadsverwarming of blokverwarming | District or block heating  |

It is no CBS class and never goes into a CBS query or a peer group. It is shared with the other profile fields only when the user shares the profile (column `hot_water`, nullable). It is used as follows:

- **Gas settings:** hot water on `gas` suggests the existing "cooking and/or hot water on gas" baseline (§ gas settings) as on; any other answer suggests it off. It is a suggestion only: the user's own gas setting wins and is never overwritten.
- **Notes:** on the electricity page, an electric or heat pump boiler adds a note that part of the usage is hot water, so the comparison with CBS is indicative; on the gas page, `district` or electric hot water explains lower gas use.
- No calculation changes beyond the suggestion.

## 3. Behaviour

- **Gas comparison (CBS):** only `boiler` and `hybrid` are compared with gas-heated CBS dwellings (as today); unset counts as the CBS total. `district` and `heatpump` skip the comparison, like a full heat pump does now (`hasFullHeatPump` becomes `hasNoGasHeating`), with a message per case: a full heat pump burns no gas; with district or block heating there is normally no own gas use.
- **Electricity comparison:** heating still never forms a CBS class. The peer group keeps its "full heat pump" step, now derived as `heating === 'heatpump'`. The note about an electric car or heat pump (more usage than average) shows for `heatpump`, as before for the flag.
- **Profile text** (gas page header) uses the new labels.

## 4. Migration

- **Device (localStorage):** the settings migration maps `heating: 'boiler'` to `boiler`; `heatPump: true` with no `heating` (or `boiler`) to `heating: 'heatpump'`; `hybrid` stays `hybrid`; `heatPump` is dropped. A schema bump of the stored settings, as the earlier migrations do.
- **Server (shared profiles, SQLite):** a numbered migration sets `heating = 'heatpump'` where `heat_pump = 1` and `heating` is NULL or `boiler`. The `heat_pump` column stays and is written from `heating = 'heatpump'`, so the existing peer grouping keeps working unchanged; the old value `boiler` keeps its name.
- **Hot water:** new, so no conversion: existing profiles start Unknown. The server migration adds the nullable `hot_water` column.
- **API:** the electricity comparison query drops `heatPump`; an old client that still sends it is ignored (unknown query keys are stripped).

## 5. Out of scope

Choosing the hot water of a household automatically from the usage; New CBS classes; an automatic guess of the heating type from the gas data.

## 6. Tests

Shared schema (heating and hot water) and `hasNoGasHeating`; local-settings migration; database migration; gas page message per case; profile page options; electricity note.
