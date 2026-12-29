# A kit without meter data is not a failed lookup

Issue: #150. Status: proposed.

## 1. Problem

Someone who sets up a new 2026 kit enters the EMON ID in the app before the kit is connected to the meter. The kit then only sends `kit_log` messages ("No P1 telegram for 60 s", "Automatic meter search: none"). Detection (`CapabilityService`, `detect()` in `apps/api/src/data/influx.ts`) only looks for meter points in the last 30 days, finds none, and the API answers `404 not_found`. That counts as a failed lookup: five per hour per IP lock the user out for an hour ("Too many attempts. Try again in an hour."), while the real problem (the cable) is never mentioned.

## 2. Decision

A signature with `kit_log` points but no meter points in the detection window gets its own answer and does not count as a failed lookup.

- New error code `no_meter_data` (shared `API_ERRORS`), HTTP 404, in the same response shape as `not_found`.
- Only for profiles with `supportsLogs` (the 2026 kits). The 2019 kit sends no logs, so it keeps `not_found`.
- Texts (nl/en): "Je kit is gevonden, maar stuurt nog geen meterdata. Controleer of de kabel in de P1-poort van de meter zit." / "Your kit was found, but it sends no meter data yet. Check that the cable is in the P1 port of the meter." Both link to the manual chapter on commissioning.
- The app does not store the EMON ID in this case: there is nothing to show yet. The user tries again later.

Unknown IDs, and IDs without any point, are unchanged: same `not_found`, same counting, same timing.

## 3. Detection

`detect()` is unchanged (`Capabilities | null`), so no other caller is affected. A new `hasKitLogs(signature)` on the data source asks whether the kit sent any `kit_log` message in the last 30 days, and `CapabilityService.sendsLogsOnly()` caches the answer for 5 minutes like "not found" (meter data may start any minute). It only runs for profiles with `supportsLogs`, and only after meter detection found nothing, so found households cost no extra query.

| Meter data | Logs (2026 kits only) | Answer              |
| ---------- | --------------------- | ------------------- |
| yes        | any                   | session, as today   |
| no         | yes                   | `404 no_meter_data` |
| no         | no                    | `404 not_found`     |

Without a prefix the API tries every profile, newest first. A candidate with meter data wins; if none has, and one sends logs only, the answer is `no_meter_data`. Unknown 2026 IDs run the same two queries as a known logs-only kit, so their timing is similar.

## 4. Enumeration trade-off

The product rules say signatures must not be enumerable. This change lets someone see that a 2026 signature exists, but only one that has sent logs and no meter data. Limits:

- No household data is exposed: such a kit has none.
- Guessing is hard: the dynamic part is 48 bits of a MAC address; with the fixed Espressif prefix still about 16 million values. The daily limit of 50 attempts per IP (`SESSION_LIMIT_PER_DAY`) and 10 per minute stay in force for every answer, including `no_meter_data`, so one IP can try 50 IDs a day.
- `no_meter_data` has its own hourly counter per IP (`NO_METER_LOOKUPS_PER_HOUR`, default 10), so a wrong guess on a real kit still cannot be repeated without limit. Beyond it the answer is the usual `rate_limited`.

Rejected: raising only `FAILED_LOOKUPS_PER_HOUR` (does not help the user, who still gets "no data found") and improving only the message (the lock-out stays).

## 5. Changes

- `packages/shared`: `no_meter_data` in `API_ERRORS`.
- `apps/api`: detection result with three states; `routes/session.ts` and the add-EMON path use it; new counter and config key; `.env.example` lists the key.
- `apps/web`: `welcome.errors.no_meter_data` in `nl.json` and `en.json`, shown by the welcome form and the add-EMON form.
- Tests: detection states, no counting of `logs-only`, own limit, prefix-less candidates, equal response shape and similar timing for `not_found`.
- Manual: the app chapter (`ch_app`, linking your meter) gets the new message; the 2019-kit text is unchanged.

## 6. Out of scope

Changing the limits for unknown IDs, a login, and showing anything of the logs before a session exists.
