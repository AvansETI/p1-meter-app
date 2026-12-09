# Remove counter orientation detection

Issue: #114. Status: approved.

## 1. Problem

The app detects per household whether the energy counters are swapped (`counterOrientation`:
`as-named` / `swapped` / `unknown`) by comparing the daily counter increase with the integrated
`power_consumed`, and reads the import energy from `energy_produced` when swapped
(`importCounter`). The decision is one value for all time.

Swapped data came from the old `emon2influx` parser, which was replaced on 2026-12-08 (see
`2026-12-08-counter-jumps.md` §1a). The stored points are being rewritten in the bucket, after
which every counter is as named. Until then, a household detected as `swapped` reads the new,
correct points inverted (negative costs, import/export reversed in the day totals).

## 2. Decision

Remove the detection. `energy_consumed` is always the import counter and `energy_produced` the
export counter. Nothing is derived per household any more.

## 3. Changes

- `packages/shared/src/api.ts`: drop `importCounter` and `counterOrientation` from
  `CapabilitiesSchema`.
- `apps/api/src/data/orientation.ts` and its test: delete. `influx.ts`: remove the daily
  count/integral/spread queries and the `DayStats` assembly that only fed the detection; keep
  `hasGas`, `hasExport`, `hasLogs`, `lastSeen`.
- `live/service.ts`, `history/service.ts`, `costs/service.ts`: use the `energy_consumed` /
  `energy_produced` constants instead of `capabilities.importCounter`.
- `apps/web/src/pages/SettingsPage.tsx`: remove the "Counters" row and its three i18n texts
  (`countersAsNamed`, `countersSwapped`, `countersUnknown`, `countersSwappedHelp`).
- Tests and fixtures: remove the orientation fields.
- Docs: add a note to the superseded parts of `2026-11-09-emon-id-session.md` §5.3,
  `2026-11-09-live-dashboard.md`, `2026-11-09-architecture.md`, `2026-11-09-history.md`.

## 4. Order of deployment

The bucket must be corrected **before** this ships. Until then the app, without detection, shows
the uncorrected (swapped) history for affected households the wrong way round, including the
days before 2026-12-08. After this change there is no automatic correction left for them.

## 5. Out of scope

- A cut-over moment or per-period orientation (rejected, #105).
- Rewriting bucket data (done by the owner outside this repo).
- The plausibility guard `maxCounterStep` stays.

## 6. Acceptance criteria

- `Capabilities` no longer contains orientation fields; the Settings page shows no counters row.
- With `energy_consumed` growing and `energy_produced` flat, live, history and costs report
  import and no export for every household.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.
