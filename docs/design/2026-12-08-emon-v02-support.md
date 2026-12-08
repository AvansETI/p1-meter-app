# Support for the 2026 kits (`2026-MNEXT-EMON-V02`)

Issue: #100. Status: proposal, waiting for approval.

## 1. Goal

A household with a 2026 kit enters its EMON ID and sees the same data as a household with a 2019
kit. The app currently knows one device profile (`EMON_V01`, hard-wired as `DEFAULT_PROFILE`).

## 2. Decisions (from the interview, 2026-12-08)

- **Input:** automatic detection. The user types the 12 hex characters or pastes the full ID.
- **Data model:** the parser writes V02 with the same measurement, fields and tags as V01; only the
  `signature` tag differs. To be verified before building (§6).
- **Timing:** same 20 s sample interval and 5 minute live limit as V01.

## 3. Signatures

| Profile    | Prefix                | Dynamic part                    |
| ---------- | --------------------- | ------------------------------- |
| `EMON_V01` | `2019-ETI-EMON-V01`   | chip ID + flash chip ID, 12 hex |
| `EMON_V02` | `2026-MNEXT-EMON-V02` | full station MAC, 12 hex        |

Both have the canonical form `<prefix>-XXXXXX-XXXXXX`, so `dynamicPattern` is identical.

## 4. Shared package (`packages/shared`)

- `profile.ts`: add `EMON_V02` and `PROFILES = [EMON_V02, EMON_V01]` (newest first). Remove
  `DEFAULT_PROFILE`; the Influx queries take `measurement` from a profile-independent constant
  (`EMON_MEASUREMENT = 'dsmr'`) as long as both profiles share it. A `profileFor(signature)` helper
  returns the profile by prefix.
- `emonId.ts`:
  - `normalizeEmonId(input): { ok: true; candidates: string[] } | { ok: false }`. If the input starts
    with a known prefix, there is exactly one candidate; otherwise one candidate per profile.
  - `formatEmonIdInput` strips any known prefix, then formats as today (`XXXXXX-XXXXXX`).
  - `formatDynamicPart` and `maskSignature` work for any known prefix. `maskSignature` keeps the
    prefix and the last four characters.
  - `SIGNATURE_PATTERN` already allows both.
- `Capabilities` and `SessionResponse` stay unchanged; the response carries the resolved signature.

## 5. API (`apps/api`)

- `POST /session`: normalize to candidates; look up each candidate through `CapabilityService.get`
  in profile order and stop at the first with data. If more than one candidate has data (collision
  between a V01 chip ID and a V02 MAC; practically impossible), the first in `PROFILES` wins.
- **Abuse protection is unchanged in effect.** One request is one attempt for the rate limiters,
  however many candidates are tried (at most two Influx lookups). A miss on all candidates is one
  failed lookup, with the same `404 not_found` as today. The response never says which prefix was
  tried. Format errors stay `400 invalid_format`.
- `influx.ts`: replace `DEFAULT_PROFILE.measurement` by the shared measurement constant. Sample
  interval and live limit come from the signature's profile via `profileFor`.
- Existing stored data (SQLite: tariffs, costs, gas settings, usage) is keyed by the full signature,
  so V02 signatures need no migration.
- The admin page lists signatures as stored; it needs no change beyond masking.

## 6. Verification before building

1. Read-only check with the existing token on a V02 signature, if one exists in Influx: same
   measurement, fields and tags as V01, and the `timestamp` handling (kit timestamp as point time).
2. If no V02 data exists yet, read the `EmonV2Decoder` in `emon2influx-parser` (#3) and fix the
   fixtures for the tests accordingly. If the schema differs, the profile gets a `measurement`
   (and, if needed, field mapping) per profile and this design is updated first.

## 7. Web (`apps/web`)

- `EmonIdForm`: the fixed prefix label goes. The field takes the dynamic part or the full ID, with
  the placeholder `XXXXXX-XXXXXX` and the hint that a full ID can be pasted. Validation uses the new
  `normalizeEmonId`.
- Settings shows the dynamic part and, below it, the kit generation derived from the prefix
  ("2019 kit" / "2026 kit").
- The locally stored ID is the canonical full signature already, so no migration.

## 8. Tests

- shared: normalization for both prefixes, with and without a pasted prefix, mixed case, extra
  dashes and spaces, invalid lengths; masking for both prefixes.
- api: `/session` with a V02 signature, a prefixless ID that exists only as V02, an unknown ID (same
  404, one failed lookup counted), both candidates present; live, history and costs for a V02
  signature with the existing fake source.
- web: form accepts the full V02 ID and the 12 characters; Settings shows the generation.

## 9. Out of scope

Multiple households, QR scanning, the kit event log (#99), changes to the parser or firmware.

## 10. Build order

1. Shared profiles, normalization and tests.
2. API: session, Influx constants, tests.
3. Web: form, settings, tests.
4. Docs: CLAUDE.md product rules and `docs/design/2026-11-09-emon-id-session.md` pointer; CHANGELOG
   entry with the release.
