# Everything per household on the server (#152)

Status: approved, 2026-12-29. Replaces the choice in
`2026-12-11-electricity-analysis.md` §4.1 that the profile details stay on the device.

## 1. Goal

All data that belongs to one EMON lives on the server under its signature: tariffs, gas settings,
household profile, profile details (EV, solar panels, battery), name and the electricity threshold.
The profile is stored so that it can be linked to the signature, which lets an admin later select
households by profile (for example "households with an EV"). The browser keeps only what is needed
to reach the server and the device preferences.

## 2. Decisions (agreed with the user, 2026-12-29)

| Topic          | Decision                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| Linking        | Profile and details are linkable to the signature, for the admin only.                                    |
| Public compare | The comparison with similar households stays pseudonymous (salted hash) and opt-in.                       |
| Local storage  | Only the list of EMON IDs, the active ID and device preferences (theme, language, festive, hints, menu).  |
| No connection  | Loaded data stays visible in memory; changing needs a connection and says so. Nothing is queued.          |
| Privacy        | The user stays anonymous: a signature identifies a kit, not a person; there is no name, address or login. |

## 3. Data on the server

Existing per-signature tables stay: `tariff_sets`, `battery_settings`, `solar_settings`.

New and changed:

- `household_profiles(signature PK, type, area, period, residents, solar, heating, ev, hot_water,
battery, details, share, updated_at)`. The profile fields are plain columns so they can be queried;
  `details` is JSON (`ProfileDetailsSchema`: EV kW, km, type, home kWh; solar panels, Wp, kWp; battery
  kWh, kW); `share` is the opt-in for the public comparison.
- `gas_settings` and `emon_names` are re-keyed from the salted hash to the signature, so one
  signature is the key of everything. `gas_settings` no longer contains the profile (it moves to
  `household_profiles`).
- `electricity_settings(signature PK, json, updated_at)` holds the threshold (kW).
- The hash-keyed `profiles` table stays, but only as the published, pseudonymous side of the
  comparison: a row exists only while `share` is on, and is removed when it goes off. It holds the
  profile fields only, never the details.

Conflicts: last write wins per resource, as for the gas settings today.

## 4. API

Per resource a `GET` and `PUT` on the active signature (session):

- `GET/PUT /profile`: profile, details and `share` together (replaces the profile part of
  `/gas/settings`).
- `GET/PUT /gas/settings`: without the profile.
- `GET/PUT /name`: unchanged shape.
- `GET/PUT /electricity/settings`: threshold.
- Admin: `GET /admin/households?ev=true&solar=true&battery=true&heating=…` lists signature plus profile
  fields, with the same admin protection as the other admin routes. No details of other households are
  reachable without admin rights.

Inputs are validated with Zod in `packages/shared`; unknown fields are refused; the same rate limits
as the other settings routes apply.

## 5. Web

- The settings provider keeps device preferences and the EMON list in `localStorage`
  (`p1meter.settings` loses `gas`, `details`, `name`, `gasSyncedFor`, `gasDirty`; the key
  `electricity.threshold` goes away).
- Server data is loaded with TanStack Query per active EMON and held in memory only. The sync hook
  `gas/sync.ts`, `adoptGas` and `markGasSynced` are removed.
- A save is a mutation. While it runs the field shows its pending state; on failure a message says
  the change was not saved and the previous value comes back. No retry queue.
- Switching EMON or returning to the foreground refetches.
- With one EMON nothing about choosing is shown (unchanged).

## 6. Migration

1. Server, on first read of a signature: if a hash-keyed row exists (`gas_settings`, `emon_names`,
   `profiles`) and no signature-keyed row, move it. The signature is known only when the household
   asks, so the move is lazy; no enumeration of signatures.
2. Web, once per EMON when the server has no profile, details or threshold yet: upload the local
   values from the old `p1meter.settings`, then remove them locally. When the server already has
   values, the server wins and the local values are dropped.
3. Rows that cannot be moved (households that never return) stay under the hash as before.

## 7. Privacy text

The privacy text in the app lists what is stored per EMON on the server (tariffs, gas settings,
profile and details, name) and that nothing is tied to a person: there is no login and no personal
data. The sharing switch is described as: only the profile, without details, under an anonymous code.

## 8. Tests

- API: repositories (round trip, validation, last write wins), lazy migration from hash to
  signature, the share switch adds and removes the published row, admin selection (EV, solar,
  battery), access without admin rights is refused.
- Web: provider no longer stores server data, failed save shows the message and restores the value,
  upload of local values once, server wins when it has values.
- The existing profile, gas and electricity page tests keep passing against the new data flow.

## 9. Manual

Chapter `ch_app` of the installation manual (Dutch and English): the profile and details are saved
per EMON on the server and shared by every device; changing them needs a connection.

## 10. Answers found while building

- The hash-keyed `profiles` rows now exist only for households that opted in (`share` on); they
  never hold the details. Rows from before are adopted into `household_profiles` on first read.
- The admin route is `GET /admin/households?ev=&solar=&battery=&heating=` behind the existing
  admin guard.
- The old `/profile` and `/gas/profile` PUT/DELETE aliases are gone; `/profile` is now GET/PUT of
  profile, details and share.
- The EMON list shows a name only for EMONs whose session was opened in this visit; names are not
  kept locally.
- The one-time upload also sends local details when the server adopted a profile that has none.
