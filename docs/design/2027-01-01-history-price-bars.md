# Price bars in the History charts (#161)

Builds on `2027-01-01-live-price-lines.md`; the price definitions (§2 there) are the same.

## 1. What the user sees

- Electricity chart: each bucket has two columns side by side: the energy column (import
  up, export down) and a yellow price column against a right axis in €/kWh:
  **purchase price** up (solid), **feed-in price** down (lighter), mirroring import and
  export.
- A yellow dashed line shows the **average price** of the bucket (§2), as the net line does
  for energy.
- Gas chart: a yellow bar (€/m³) next to each gas bar.
- The zeros of both axes are level. A negative price points the other way; a negative feed-in
  price is drawn as an open box, so it shows over the purchase bar.
- Legend and tooltip as on the Live page.
- No prices: the charts are exactly as they are today (no bars, axis, legend or extra
  space).
- Without export: only the purchase bar, no average line.

## 2. Price per bucket

The price covers the same time span as the energy bar: an hour (day view), a day (week and
month view) or a month (year view).

- `buy`, `sell`, `gas`: the **realised** price of the bucket, up to now: the quarter prices
  weighted by what was bought, fed in and burnt in each quarter (the same quarter usage as the
  costs). Example: 3 kWh at € 0,30 and 1 kWh at € 0,25 gives € 0,2875.
  Quarters without a tariff period, market price or meter data are left out; a bucket without
  any priced use has no bar (so no feed-in bar when nothing was fed in).
- Average line, weighted by the energy of the bucket:
  `(import × buy − export × sell) / (import + export)`.
  With only import it equals the purchase bar, with only export the feed-in bar.
  Example: 3 kWh at € 0,30 and 1 kWh at € 0,08 gives
  `(3 × 0,30 − 1 × 0,08) / 4 = € 0,205`. No energy, or a missing price for energy that
  was used: a gap.

## 3. API

`GET /history/prices?period=day|week|month|year&date=YYYY-MM-DD`

```ts
interface HistoryPrices {
  /** Same buckets and order as `/history`; empty without tariffs. */
  buckets: Array<{ start: string; buy: number | null; sell: number | null; gas: number | null }>;
}
```

- A function in `apps/api/src/costs/prices.ts` using `quarterPrice` over the bucket
  boundaries of the history service, weighted with `CostService.usage`.

## 4. Web

- `usePriceHistory`, same period and date as the history query; saving tariffs reloads it.
- `energyChartOption` and `gasHistoryChartOption` take optional bucket prices. Without any
  price the option is unchanged.
- Price columns use `--app-data-price`. Bars get narrower to fit two columns; check a month
  (31 buckets) on a phone.
- If the price request fails, the charts show without prices.

## 5. Tests and manual

- API: weighted price per bucket (double tariff over a day, dynamic over a day and a month), future
  and unknown quarters, no tariffs, without export or gas.
- Web: options with and without prices, average line, axis zero alignment.
- Manual: History chapter in both languages, rebuild the PDFs.
