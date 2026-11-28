# Admin dashboard for presets

- Issue: #94
- Status: **draft** (awaiting approval)
- Date: 2026-11-28
- Builds on: [tariff presets](2026-11-27-tariff-presets.md) (#93)

## 1. Goal

The presets for grid operators, national tax values and suppliers are static data in the repo.
The administrator edits, adds and deletes them in the running app instead, without a release.
Out of scope: several admin accounts, roles, an audit log, fetching tariffs automatically,
public sign-up (see issue).

## 2. Decisions

| Topic           | Decision                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| Login           | One admin password. Only its hash is configured (`ADMIN_PASSWORD_HASH` in the api `.env`). No hash set: admin is off. |
| Session         | Random token, kept in server memory, httpOnly `SameSite=Strict` cookie, 8 hours. A restart logs the admin out.        |
| Storage         | Three tables in the existing SQLite database. The bundled 2026/2027 data is the seed, applied once when empty.        |
| Reading         | Public `GET /api/v1/presets`. The app falls back to the bundled data when the request fails (offline).                |
| Writing         | Only with an admin session; validated with the shared Zod schemas from #93.                                           |
| Saved periods   | Unaffected: a period is a plain period (#93), so deleting or editing a preset changes nothing already saved.          |
| Entry to the UI | Double-click on the logo on the About page opens a login dialog. After login an "Admin" item appears in the menu.     |
| No new packages | Password hashing with `node:crypto` `scrypt`, cookie parsed by hand (one header), so no licence or version question.  |

## 3. Authentication

- **Hash format:** `scrypt$<N>$<salt-hex>$<hash-hex>`. A script `pnpm --filter @p1/api admin:hash`
  reads the password from the terminal without echo and prints the line for `.env`. The
  administrator runs it in their own terminal; the password never goes through the assistant
  or a command line argument. `.env.example` lists the key without a value.
- **Login:** `POST /api/v1/admin/login { password }`. Compares in constant time. Success sets
  the cookie and returns 204. Failure returns the same neutral `401` whether the password is
  wrong or admin is off. Rate limit: 5 attempts per 15 minutes per client IP (the existing
  rate-limit plugin with `TRUST_PROXY`), 429 beyond that.
- **Session:** `GET /api/v1/admin/session` returns 204 or 401 (the app asks once at start-up to
  decide whether to show the menu). `POST /api/v1/admin/logout` deletes the token and cookie.
- **Cookie:** `p1_admin`, `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/admin`, `Secure` when the
  request is https (behind the proxy). Write routes only accept `application/json`, which with
  `SameSite=Strict` covers CSRF.
- **Guard:** a Fastify `preHandler` on every `/api/v1/admin/*` route except login; answers 401.
- The admin UI is only a convenience: all protection is server side.

## 4. Storage and API

```sql
CREATE TABLE preset_national  (year INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE preset_suppliers (id   TEXT    PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE preset_grids     (id   TEXT    PRIMARY KEY, json TEXT NOT NULL);
```

A new migration creates them. Seeding runs at start-up inside one transaction when
`app_meta.presets_seeded` is absent, then sets it, so a table the admin emptied stays empty.

| Route                                      | Auth  | Purpose                                                 |
| ------------------------------------------ | ----- | ------------------------------------------------------- |
| `GET /api/v1/presets`                      | no    | Whole table as `PresetTable`, `Cache-Control: no-cache` |
| `PUT /api/v1/admin/presets/national/:year` | admin | Create or replace one year                              |
| `PUT /api/v1/admin/presets/suppliers/:id`  | admin | Create or replace one supplier preset                   |
| `PUT /api/v1/admin/presets/grids/:id`      | admin | Create or replace one grid preset                       |
| `DELETE /api/v1/admin/presets/{kind}/:id`  | admin | Delete one                                              |

- The body is parsed with the matching shared schema; the id/year in the path must equal the
  one in the body. Errors return `400` with the Zod issues mapped to field paths.
- Writes are rate limited (60 per hour per session) and logged without values (kind, id).
- Referential rule: a supplier preset needs national values for its year. Deleting national
  values that a supplier preset still uses is refused with `409` and the preset ids.

## 5. Shared: lookup on any table

`tariff-presets/index.ts` today exports functions over the bundled table. They become
`createPresets(table)` returning `{ presetYears, supplierPresets, gridPresets, nationalValues }`;
the existing exports keep working as `createPresets(bundledTable)`. The bundled table is also
the seed and the offline fallback. No change to `applySupplierPreset` / `applyGridPreset`.

## 6. Web

- **Entry:** a `useDoubleTap` handler on the About logo (`dblclick`; on touch a second tap
  within 400 ms). It opens an `IonModal` with a password field and the neutral error "Login
  failed". Autofill is allowed so a password manager can fill it.
- **State:** `AdminProvider` calls `/admin/session` at start-up and exposes
  `{ isAdmin, login, logout }`. Nothing is stored in the browser.
- **Menu:** when `isAdmin`, the side menu (split pane ≥ 992 px) gets an "Admin" item above
  About, with a logout item at the bottom of the admin page. On narrow screens, where there is
  no side menu, the same link appears on the About page, so no tab is added to the tab bar.
- **Dashboard** (`/admin`, redirects to `/` when not admin): a segment with
  **Netbeheerders**, **Belasting**, **Leveranciers**. Each shows a list sorted by year or name
  with add, edit and delete (with a confirmation).
  - Grid operator form: name, year, source URL and date, connections (rows of connection and
    amount per day), gas bands (rows of band and amount per day; optional).
  - National form: year, electricity and gas energy tax, VAT, tax reduction, source.
  - Supplier form: supplier, year, name, markup per kWh, markup per m³ (optional), fixed fee
    per month, export fee, refund switch, source.
  - Amounts use the existing decimal-comma parsing; field errors come from the API and sit
    under the field. All amounts are excl. VAT, stated on every form.
- **Period editor:** reads presets through a `usePresets()` query that returns the API table or
  the bundled one on failure; otherwise unchanged. After an admin edit the query is
  invalidated.
- **Language:** strings in `nl.json` and `en.json` under `admin.*`.

## 7. Files

| File                                           | Change                                                   |
| ---------------------------------------------- | -------------------------------------------------------- |
| `packages/shared/src/tariff-presets/index.ts`  | `createPresets(table)`, existing exports kept            |
| `apps/api/src/db/database.ts`, `db/presets.ts` | Migration, CRUD, seed                                    |
| `apps/api/src/admin/*`                         | Hash check, sessions, cookie, guard, `admin:hash` script |
| `apps/api/src/routes/presets.ts`, `admin.ts`   | Routes above                                             |
| `apps/api/src/config.ts`, `.env.example`       | `ADMIN_PASSWORD_HASH` (optional)                         |
| `apps/web/src/admin/*`                         | Provider, login modal, dashboard pages, forms            |
| `apps/web/src/components/SideMenu.tsx`, About  | Admin item, logo double-click                            |
| `apps/web/src/tariffs/PeriodEditor.tsx`        | Presets via `usePresets()`                               |
| `docs/`                                        | Admin setup (hash script, `.env`), release notes         |

## 8. Tests

- **Auth:** correct and wrong password, neutral and identical failure with admin off, constant
  time compare helper, rate limit (429 on the sixth try), cookie flags, logout, expiry, guard
  returns 401 on every admin route without a session.
- **Storage:** migration, seed once (and not again after the admin emptied a table), CRUD,
  schema validation with field paths, path/body id mismatch, `409` on deleting national values
  still in use.
- **Shared:** `createPresets` over a custom table; bundled exports unchanged.
- **Web:** double-click opens the dialog; wrong password shows the error; after login the menu
  shows Admin and the dashboard loads; add, edit and delete flows; period editor falls back to
  bundled presets when the request fails.

## 9. Risks and open points

- **Public app, admin on the same origin.** Mitigated by a strong hashed password, rate
  limiting, `SameSite=Strict`, short sessions and no admin hint in public responses (the
  double-click is obscurity, not security).
- **Sessions in memory.** Fine for one process; a restart or auto-deploy logs the admin out.
- **Backups.** Presets now live in the database; they are covered by the existing database
  backup, and the seed can always rebuild the defaults.
- **Hash in `.env`.** The administrator creates it with the script in their own terminal and
  places it on the server by hand, as for the other secrets; deploying it is a separate step.
