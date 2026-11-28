# Separate gas supplier

- Issue: #95
- Status: **draft** (awaiting approval)
- Date: 2026-11-28
- Builds on: [tariff presets](2026-11-27-tariff-presets.md) (#93), [admin dashboard](2026-11-28-admin-dashboard.md) (#94)

## 1. Goal

A household can buy electricity and gas from different suppliers. Today one supplier choice
(dynamic electricity) fills the electricity and the gas markup together, and the gas supplier's
monthly fee has no field at all. Out of scope: presets for fixed gas contracts, separate preset
records or lists per energy type, fetching tariffs automatically (see issue).

## 2. Decisions

| Topic            | Decision                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Preset record    | Unchanged: one record per supplier and year. Its gas part (`markupPerM3`, new `supplierGasPerMonth`) is optional.   |
| Two choices      | Electricity section: all suppliers, fills electricity only. Gas section: suppliers with a gas part, fills gas only. |
| New field        | `fixed.supplierGasPerMonth` (optional euro), the gas supplier's fixed fee per month, same VAT basis as other fixed. |
| Compatibility    | Optional everywhere: saved periods and stored presets stay valid, no migration. Absent = 0.                         |
| Gas fee when off | Only counted when the period has gas, like the grid costs for gas (`engine.ts`).                                    |
| Gas contract     | Gas preset dropdown only for **dynamic** gas, as before.                                                            |

## 3. Shared

- `tariffs.ts`: `FixedCostsSchema` gets `supplierGasPerMonth: euro.optional()`.
- `tariff-presets/types.ts`: `SupplierPresetSchema` gets `supplierGasPerMonth:
z.number().min(0).max(50).optional()`. A preset with `supplierGasPerMonth` but without
  `markupPerM3` is rejected (refine, path `supplierGasPerMonth`).
- Data: Tibber 2026 gets `supplierGasPerMonth: 4.95` (5.99 incl. VAT ÷ 1.21, see the data
  doc); update the "Fixed costs" open point in `2026-11-27-tariff-presets-data.md`.

## 4. API (cost engine)

`apps/api/src/costs/engine.ts`: inside the fixed costs, add `supplierGasPerMonth / days` for a
period with gas, multiplied by `fixedVat` like the rest:

```
supplierGas = period.gas ? (supplierGasPerMonth ?? 0) / days : 0
fixedEur = (supplierPerMonth / days + supplierGas + grid + gridGas) * fixedVat
```

Tests: with and without gas, incl. and excl. VAT, absent field unchanged.

## 5. Web

- `draft.ts`: `PeriodDraft.supplierGasPerMonth` (string), read and written like
  `supplierPerMonth`; `toExclVat` handles it as a fixed amount.
- `applySupplierPreset` no longer touches gas. New `applyGasSupplierPreset(draft, preset,
national)`: sets `gasType = 'dynamic'`, `markupPerM3`, `supplierGasPerMonth`, `energyTaxPerM3`
  and `gasVatPercent` (national values of the preset's year), switches the fixed costs to excl.
  VAT like the other presets. It leaves the period name and the electricity fields alone.
- `PeriodEditor.tsx`: the supplier dropdown stays in Electricity (all suppliers, whose electricity
  part is always present). The Gas section gets its own dropdown, shown for dynamic gas, listing
  presets with `markupPerM3`, with source line and the existing "check the contract" notice. A new
  field "Supplier fee for gas" (€/month) in the gas section.
- The period name is set only by the electricity preset (so "Tibber 2026" does not overwrite a
  name when only the gas supplier is chosen).
- Section summaries: the gas summary includes the gas fee when set.
- Strings in `nl.json` and `en.json` under `tariffs.*`.

## 6. Admin dashboard

`SupplierForm`: new optional field "Gas fixed fee per month" (with the VAT and period entry
switches of #94, native period month). Saving it without a markup per m³ shows the field error
from the shared schema.

## 7. Tests

- Shared: schema accepts/rejects (gas fee without gas markup), Tibber data valid.
- API: cost engine cases above.
- Web: `applySupplierPreset` leaves gas untouched; `applyGasSupplierPreset` fills only gas; the
  editor shows the gas dropdown for dynamic gas and lists only suppliers with gas; saved period
  contains `supplierGasPerMonth`; admin form saves and validates the new field.

## 8. Risks and open points

- A period saved by the new version with `supplierGasPerMonth` is read by an old client that
  strips unknown keys: the gas fee would be lost on the next save from an old client. Acceptable:
  the app is a PWA served from one server and updates together.
- Only Tibber is in the data; other suppliers can be added in the admin dashboard.
