# One heating choice in the household profile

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

## 3. Behaviour

- **Gas comparison (CBS):** only `boiler` and `hybrid` are compared with gas-heated CBS dwellings (as today); unset counts as the CBS total. `district` and `heatpump` skip the comparison, like a full heat pump does now (`hasFullHeatPump` becomes `hasNoGasHeating`), with a message per case: a full heat pump burns no gas; with district or block heating there is normally no own gas use.
- **Electricity comparison:** heating still never forms a CBS class. The peer group keeps its "full heat pump" step, now derived as `heating === 'heatpump'`. The note about an electric car or heat pump (more usage than average) shows for `heatpump`, as before for the flag.
- **Profile text** (gas page header) uses the new labels.

## 4. Migration

- **Device (localStorage):** the settings migration maps `heating: 'boiler'` to `boiler`; `heatPump: true` with no `heating` (or `boiler`) to `heating: 'heatpump'`; `hybrid` stays `hybrid`; `heatPump` is dropped. A schema bump of the stored settings, as the earlier migrations do.
- **Server (shared profiles, SQLite):** a numbered migration sets `heating = 'heatpump'` where `heat_pump = 1` and `heating` is NULL or `boiler`. The `heat_pump` column stays and is written from `heating = 'heatpump'`, so the existing peer grouping keeps working unchanged; the old value `boiler` keeps its name.
- **API:** the electricity comparison query drops `heatPump`; an old client that still sends it is ignored (unknown query keys are stripped).

## 5. Out of scope

New CBS classes; an automatic guess of the heating type from the gas data.

## 6. Tests

Shared schema and `hasNoGasHeating`; local-settings migration; database migration; gas page message per case; profile page options; electricity note.
