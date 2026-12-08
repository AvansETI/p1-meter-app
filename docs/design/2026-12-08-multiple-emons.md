# Multiple EMONs per device

Issue: #103. Status: built (steps 0-5), not released.

## 1. Goal

One device (browser) can hold several EMON IDs and switch between them. Every EMON is effectively
its own user: own tariffs, own gas settings, own data. Public access without login stays.

This replaces the product rule "one active signature and all settings stored locally"
(`CLAUDE.md`) with "a list of signatures on the device, one active; settings per EMON".

## 2. Decisions (interview, 2026-12-08)

- The device stores a **list** of EMON IDs; no login, no server-side account.
- Switching through a **selector** in the header; every EMON can get a **name**, also when the
  device holds only one EMON. Without a name the app shows **"Mijn huis"** (en: "My home").
- The name is stored **on the server**, so every device of the household shows the same name.
- Tariffs, costs and gas settings are per EMON.

## 3. What is already per EMON, and what is not

| Data                                                     | Where                                          | Per EMON today                                                         |
| -------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| Tariffs, tariff versions, costs                          | server (SQLite, key `signature`)               | yes                                                                    |
| Shared gas settings, gas profile                         | server (`gas_settings`, key hash of signature) | yes                                                                    |
| Usage statistics                                         | server, per signature                          | yes                                                                    |
| `emonId` (the active ID)                                 | browser `localStorage`                         | one only                                                               |
| `gas` (+ `gasSyncedFor`, `gasDirty`)                     | browser                                        | **cache** of the server copy; only `gas.enabled` is really device-only |
| `tariffHintOff`                                          | browser                                        | device preference                                                      |
| `theme`, `language`, `festive`, `installHintDismissedAt` | browser                                        | device-wide                                                            |

Only the name is new on the server (§4a). The browser remembers **which EMON IDs** the device
knows; everything that belongs to an EMON is fetched from the server for the active one.

## 4. Storage (`apps/web/src/settings/storage.ts`)

Schema version 2 replaces `emonId` by a list; nothing else moves:

```ts
emons: Array<{
  id: string;    // canonical signature
  name?: string; // local cache of the server's name (§4a); absent = no name set
}>;
activeEmon?: string; // signature of the active entry
```

## 4a. Name on the server (`apps/api`, `packages/shared`)

- **Table** (migration 10), keyed like the gas settings by the salted hash of the signature
  (`UsageTracker.hash`), because a name is personal data:

  ```sql
  CREATE TABLE emon_names (
    hash       TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  ```

- **API** (session required, like tariffs and gas settings):
  - `GET /api/v1/name` returns `{ name: string | null }`.
  - `PUT /api/v1/name` with `{ name: string }` stores it; an empty string removes it. Last write
    wins. The shared schema trims the text, allows at most 30 characters and no control characters.
  - `SessionResponse` gets `name?: string`, so adding an EMON shows its name right away.
- **No lookup without a session.** There is deliberately no endpoint that returns the names of
  several signatures: that would let anyone find out which signatures exist (the app never
  enumerates signatures). A name is only readable through a session for that signature.
- **Access:** like the tariffs, whoever knows the signature can read and change the name (public
  access without login is deliberate). Do not put anything sensitive in a name; the UI says so.
- Same rate limits as the other `PUT` routes. The name is rendered as plain text only.
- **Local cache:** the list entry keeps the last known name so the selector can show all EMONs
  without a session for each. "Mijn huis" is only a display default (i18n); it is never stored. It is refreshed for the active EMON when its session opens and when
  the app returns to the foreground; a rename updates server and cache. The names of non-active
  EMONs may therefore be stale until they are activated. That is acceptable and documented.
- Usage statistics must not count names, and logs never contain them.

- `gas`, `gasSyncedFor`, `gasDirty`, `tariffHintOff` and the device-wide settings stay where they
  are. The gas settings remain a cache of the active EMON's server copy.
- **Migration v1 to v2** on load: a v1 `emonId` becomes the only list entry and `activeEmon`.
  Invalid data falls back to defaults as today. `public/theme-init.js` only reads the theme.
- Limit: 10 EMONs per device. Duplicates are rejected (adding a known ID just activates it).

## 5. Session and API client

- A session on the API is still for one signature. The client holds one session: the active EMON's.
- **Switching:** `api.ensureSession(newId)`, then `queryClient.clear()` so no data of the previous
  EMON is shown for the new one, then set `activeEmon`. The UI shows the loading state meanwhile.
- **Adding:** `POST /session` as today (rate limits, neutral 404, profile detection of #100). On
  success the new entry is added and becomes active.
- **Removing** an EMON: removes the entry from the list only (server data stays). If it was
  active, the next one is activated, or the welcome screen shows when none is left.
- Switching and adding do not add API endpoints; the abuse protection stays on `POST /session`.

## 6. UI

**Rule: with one EMON on the device nothing about choosing is visible (no selector, no list).**
The only additions are a "Name" row and an "Add EMON" row in Settings. The switching features
appear from the second EMON on.

|                           | One EMON                                                                                                                                      | Two or more EMONs                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Header                    | as today, no selector                                                                                                                         | selector with the active name; popover lists the EMONs (name, ID below it, check on the active one) |
| Settings, "Meter" section | as today (complete ID, kit hardware version, "Change", "Remove") plus a "Name" row showing the name or "Mijn huis"; tapping it edits the name | the same rows for the active EMON; "Remove" removes the active one                                  |
| Settings, EMON list       | none                                                                                                                                          | list of all EMONs with rename and remove (confirmation, as today for removing the ID)               |
| Adding                    | one extra row "Add EMON" under the existing rows                                                                                              | same row, and "Add EMON" in the popover                                                             |

- "Add EMON" opens the existing `EmonIdForm` in a modal. "Change" keeps today's meaning: replace
  the active ID.
- The default name is a display fallback only. Several unnamed EMONs would all read "Mijn huis",
  so the selector and the list always show the dynamic part of the ID next to or below the name.
- Renaming to an empty text removes the name again (back to "Mijn huis").
- Welcome screen unchanged: the first EMON added there.
- Strings in nl and en (`i18n`); accessible names for selector and popover.

## 7. Privacy and security

- IDs stay only in the browser; nothing about the list goes to the server beyond the normal
  `POST /session` of the chosen ID. Logs keep masking signatures.
- Names are stored under a hash and are only readable with a session; see §4a.
- Adding is rate limited exactly as the first ID is; a device cannot probe faster by having a list.

## 8. Gas settings when switching

The local gas settings are a cache of the active EMON, kept in step by `gas/sync.ts`
(`gasSyncedFor`). Today an empty server means "upload the local settings" (shared-gas-settings
§2, first run). With several EMONs that would copy the previous EMON's settings to a new one.
Therefore, on **switching or adding** an EMON:

1. A pending change (`gasDirty`) for the previous EMON is sent first, still under its own session.
2. The local `gas` is reset to the defaults (keeping `enabled`) and `gasSyncedFor` is set to the new ID.
3. The sync then adopts the server's settings; an empty server leaves the defaults. The existing
   "upload local settings on first run" only applies to the migration of a v1 device (one EMON).

`tariffHintOff` stays a device preference.

## 9. Tests

- API: `GET`/`PUT /name` (validation, empty removes, no session gives 401, unknown session
  neutral), `SessionResponse` carries the name, hash key not the plain signature.
- Storage: v1 → v2 migration, invalid data, limit of 10, duplicate add.
- Session provider: add, switch (cache cleared, new session), remove active and last EMON.
- Settings page and header selector: list, rename, remove, add. With one EMON: no selector, no
  list, and Settings equals today's plus the "Name" and "Add EMON" rows; default name
  "Mijn huis" / "My home"; clearing a name restores the default.
- Gas sync: a pending change for the old EMON is sent before switching; a new EMON starts with
  defaults and never receives the previous EMON's settings.
- Existing tests keep passing with a one-entry list.

## 10. Out of scope

Login or accounts, sharing a list between devices, comparing EMONs side by side, server-side
removal of an EMON's data.

## 11. Build order

0. API: `emon_names` table, `GET`/`PUT /name`, name in `SessionResponse`, tests.
1. Storage v2 with migration, selectors for "active EMON", tests.
2. Session provider: add, switch, remove.
3. Settings list and modal; Meter section.
4. Header selector.
5. Gas sync on switch (§8); docs (`CLAUDE.md` product rules, release notes).
