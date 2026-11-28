# Presets for dynamic suppliers and grid operators

- Issue: #93
- Status: **draft** (awaiting approval)
- Date: 2026-11-27
- Builds on: [tariff fields](2026-11-17-tariff-fields.md) (#88), [costs](2026-11-09-costs.md) §2

## 1. Goal

Entering a dynamic contract takes a dozen fields. Most of them are the same for every customer
of a supplier or grid operator, or are national values that change once a year. Presets fill
them in, and a collapsible editor shows less at once. Out of scope: fixed/variable contracts,
fetching tariffs automatically, detecting the grid operator from a postcode (see issue).

## 2. Decisions

| Topic                 | Decision                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Stored data           | Nothing new in `TariffPeriod`. Presets only prefill the draft; the saved period is a plain period.             |
| Where presets live    | Static, versioned table in `packages/shared/src/tariff-presets/` (data) with a schema and lookup helpers.      |
| Scope                 | Both preset dropdowns are shown only when electricity is **dynamic**, for the own and the comparison contract. |
| Basis of amounts      | Preset amounts are **excl. VAT**, as on the invoice. Applying a preset switches "excl. VAT" on (§5).           |
| After applying        | All values stay editable; the preset choice is not remembered (the dropdown resets when the editor reopens).   |
| Changing _valid from_ | Does not re-apply a preset; only the year filter of the dropdowns follows it.                                  |
| Sections              | Four collapsible sections (`IonAccordionGroup`, multiple open) with a one-line summary when collapsed.         |

## 3. Preset data

```ts
// packages/shared/src/tariff-presets/types.ts
export interface NationalValues {
  // per year, one entry each
  year: number;
  electricityEnergyTaxPerKwh: number; // excl. VAT
  gasEnergyTaxPerM3: number; // excl. VAT
  vatPercent: number;
  taxReductionPerYear: number; // excl. VAT, as on the invoice
  reference: Reference;
}

export interface SupplierPreset {
  id: string; // 'tibber-2026'
  supplier: string; // 'Tibber'
  year: number;
  name: string; // fills the period name, e.g. 'Tibber 2026'
  markupPerKwh: number; // excl. VAT
  markupPerM3?: number; // absent: supplier has no dynamic gas
  supplierPerMonth: number; // excl. VAT
  exportFeePerKwh: number; // excl. VAT
  refundMarkupOnExport: boolean;
  reference: Reference;
}

export interface GridPreset {
  id: string; // 'liander-2026'
  operator: 'Liander' | 'Enexis' | 'Stedin' | 'Westland' | 'Coteq' | 'RENDO';
  year: number;
  electricity: { connection: string; perDay: number }[]; // '1x25A' | '3x25A' | '3x35A' | …
  gas: { sjv: '<500' | '500-4000' | '>4000'; perDay: number }[]; // G4 and G6 cost the same; capacity tariff depends on standard annual use
  reference: Reference;
}

export interface Reference {
  date: string;
  url: string;
} // date the values were checked, source page
```

- Grid amounts include meter rent and are per day, excl. VAT (how grid operators publish them).
  Electricity and gas parts are listed separately; the editor adds them up, because the tariff
  model has one grid field.
- One module per year (`2026.ts`, `2027.ts`) exporting its entries; `index.ts` concatenates them.
  A new year is a new file plus one line in `index.ts`, no code change.
- A Zod schema validates the whole table. Tests (§7) run against it, so a typo fails CI.
- Values are copied from the suppliers' and grid operators' published tariff sheets and carry
  their `reference`. A year is added only when the numbers are published; no guesses.

## 4. Lookup and apply (shared, pure)

```ts
presetYears(): number[];
supplierPresets(year?: number): SupplierPreset[];   // sorted by supplier
gridPresets(year?: number): GridPreset[];
nationalValues(year: number): NationalValues | undefined;

applySupplierPreset(draft, preset, national, { hasGas }): PeriodDraft;
applyGridPreset(draft, preset, { connection, sjv? }): PeriodDraft;
```

`applySupplierPreset` returns a new draft:

| Draft field                                                             | From                                      |
| ----------------------------------------------------------------------- | ----------------------------------------- |
| `name`                                                                  | preset `name`                             |
| `markupPerKwh`, `feePerKwh`, `refundMarkupOnExport`, `supplierPerMonth` | preset                                    |
| `energyTaxPerKwh`, `vatPercent`, `taxReductionPerYear`                  | national values of the preset's year      |
| `gasType: 'dynamic'`, `markupPerM3`, `energyTaxPerM3`, `gasVatPercent`  | only if `hasGas` and `markupPerM3` is set |
| `fixedExclVat`                                                          | `true`                                    |

`applyGridPreset` sets `grid` = electricity part + (if `sjv` chosen and `hasGas`) gas part,
`gridUnit` = `'day'`, `fixedExclVat` = `true`. It touches nothing else.

If the year has no national values the supplier preset is not offered (the table test makes
this impossible for shipped data).

**Switching the VAT basis.** When a preset turns `fixedExclVat` on while it was off, the
fixed amounts that the preset does not set and that are filled in are divided by 1.21 and
rounded to cents, so the draft stays consistent. The same rounding rule is used in the other
direction by the existing switch (unchanged).

## 5. Editor

Order: name, valid from, then a **"Presets"** list (only for dynamic electricity):

```
Leverancier (preset)      [ Tibber 2026 ▾ ]       ← year of "valid from" first, then "Andere jaren"
Netbeheerder (preset)     [ Liander 2026 ▾ ]
  Aansluiting             [ 3×25A ▾ ]             ← after choosing an operator
  Gasverbruik (SJV)       [ 500–4000 m³ ▾ ]       ← only if the household has gas
  Bron: <date> · <link>. Controleer dit met je contract.
```

- The reference date and link are those of the preset(s) just applied (the older of the two
  dates when both are used). The hint is always shown next to them.
- Choosing a preset applies it immediately; choosing it again re-applies it, overwriting edits
  to the fields in §4. A "—" entry does nothing and changes no values.
- Changing the connection or SJV band re-applies the grid preset.

**Collapsible sections** replace the current lists, in this order, with fields as in #88 §6:

| Section     | Contains                                               | Collapsed summary (example)                       |
| ----------- | ------------------------------------------------------ | ------------------------------------------------- |
| Electricity | type, import fields (markup, energy tax, VAT)          | `Dynamisch · opslag 2,05 ct · belasting 9,16 ct`  |
| Export      | export price, fee, refund switch (or compensation/fee) | `Verkoopvergoeding 0 ct · opslag terug`           |
| Gas         | type and gas fields; only if the household has gas     | `Dynamisch · opslag 6 ct · belasting 57 ct`       |
| Fixed costs | excl. VAT switch, supplier, grid, tax reduction        | `€ 4,95/mnd · netbeheer € 1,08/dag · −€ 1,42/dag` |

(The numbers above only illustrate the format.)

- Hidden when not applicable, as today: Export when the household has no export data; Gas when
  there is no gas; the legacy-markup row only when the draft has one.
- Initially open: Electricity. Sections that contain an invalid field open automatically on
  Save, and the first one scrolls into view.
- Summaries come from a pure `sectionSummary(draft, section, t)` in `draft.ts`, so they are
  unit-testable. Empty values show "—".
- Preset dropdowns stay outside the accordion, above it.

### 5a. Revision (28 Nov): three menus

Reworked after trying the first version. The editor has three collapsible menus:

1. **Netbeheerder**: operator ("Anders" or a preset), then connection and, only with gas, gas
   use (SJV); below them the grid costs for electricity and, only with gas, for gas separately
   (`gridGasPerDay`/`gridGasPerMonth`, optional; empty = the grid amount covers both), with the
   day/month unit. Available for every contract type.
2. **Stroom**: type (single, double, dynamic). For dynamic the first item is "Kies leverancier":
   "Anders" (type every amount) or a supplier preset. Choosing a supplier shows a dialog asking
   to check delivery and feed-in rates against the contract. Then import, export and the fixed
   supplier costs, tax reduction and the excl. VAT switch.
3. **Gas**: only for households with gas.

Summaries and the open-on-invalid behaviour work per menu as before.

## 6. Files

| File                                    | Change                                                   |
| --------------------------------------- | -------------------------------------------------------- |
| `packages/shared/src/tariff-presets/*`  | New: types, schema, data per year, lookup, apply helpers |
| `packages/shared/src/index.ts`          | Export the helpers                                       |
| `apps/web/src/tariffs/PeriodEditor.tsx` | Preset dropdowns, accordion sections                     |
| `apps/web/src/tariffs/draft.ts`         | `sectionSummary`, glue to the shared apply helpers       |
| `apps/web/src/i18n/{nl,en}.json`        | New strings                                              |
| `docs/` user docs, release notes        | Mention presets (release notes follow the existing flow) |

No API or storage change: periods are saved as before, so no migration and no new version of
the stored tariff profile.

## 7. Tests

- **Table** (`packages/shared`): the data passes the schema; ids are unique; every supplier
  preset has national values for its year; amounts are within sane bounds; every `reference`
  has an ISO date and an `https` URL; every operator listed in the issue exists for each year
  that has grid data.
- **Apply**: supplier preset fills exactly the fields in §4 and leaves others untouched; gas is
  skipped without `hasGas` or without `markupPerM3`; grid preset adds the gas part only when an
  SJV band is chosen; the draft produced by each shipped preset passes `TariffPeriodSchema`
  (round trip through the existing draft-to-period conversion).
- **VAT basis**: turning `fixedExclVat` on via a preset converts filled, untouched fixed
  amounts; amounts the preset sets are not converted twice.
- **Summaries**: one case per section and contract type, including empty values.
- **Editor** (`TariffsPage.test.tsx`): preset dropdowns only for dynamic electricity; year
  filter follows _valid from_; choosing a preset fills the fields and shows the reference;
  both work for the comparison contract; sections hide when not applicable; a section with an
  invalid field opens on Save.

## 8. Risks and open points

- **Data accuracy and upkeep.** The values go stale each year and I cannot verify them from
  inside the app. Mitigation: the reference date and link are shown, the editor says to check
  the contract, and each entry is traceable to a source. Entries for a new year are added
  when published (supplier and grid operator sheets usually appear in December).
- **Net metering ends 2027.** `refundMarkupOnExport` only matters until 2026; 2027 presets
  set it to `false`, and the engine already ignores it from 2027.
- **Preset selection is not stored.** Reopening a saved period shows the dropdowns empty. This
  keeps the data model unchanged; if users want it, a later issue can store the preset id.
- **Scope of grid presets.** Kept to dynamic contracts, as the issue says; extending them to
  fixed contracts later is a one-line condition change.
