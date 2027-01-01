# Price lines in the Live charts (#160)

## 1. What the user sees

- Power chart (kW): two yellow step lines against a new right axis in €/kWh.
  **Purchase price** is dashed, **feed-in price** is dotted. Feed-in only with export.
- Gas chart (m³): one yellow dashed step line against a right axis in €/m³.
- A small legend in the chart heading names the line styles; the tooltip adds the prices
  of the hovered moment.
- No prices: no line, no right axis, no legend. The chart is as it is today.

## 2. Price definitions

Own contract only, all-in (what one more kWh or m³ costs or earns), per tariff period,
so a change of period shows as a step. Fixed fees and tax reduction are not included.

| Contract                                   | Purchase                               | Feed-in                          |
| ------------------------------------------ | -------------------------------------- | -------------------------------- |
| Single / double                            | `perKwh`, or normal / off-peak by time | `compensationPerKwh − feePerKwh` |
| Single / double, net metering (up to 2026) | same                                   | `purchase − feePerKwh`           |
| Dynamic                                    | `marginalPrices().buy`                 | `marginalPrices().sell`          |

| Gas contract | Price per m³                              |
| ------------ | ----------------------------------------- |
| Fixed        | `perM3`                                   |
| Dynamic      | `(day price + markup + energy tax) × VAT` |

- Dynamic prices reuse `marginalPrices` (cost engine), so the lines match the bill.
- The dynamic gas day price is the same daily mean the cost engine uses.
- Net metering follows the calendar year of each quarter, so a 24-hour window across
  New Year changes regime halfway.
- A moment without a tariff period or market price is a gap in the line.

## 3. API

`GET /live/prices[?date=YYYY-MM-DD]`, session header as the other `/live` routes.

```ts
interface PriceSeries {
  /** Quarter hours covering the charted window. */
  points: Array<{ t: string; buy: number | null; sell: number | null; gas: number | null }>;
}
```

- `points` is empty when the own contract has no tariff period; the market price is then
  not queried.
- `sell` is null without export, `gas` is null without gas or a gas tariff.
- Same window as `/live/recent`: the last 24 hours, or the local day.
- New `apps/api/src/costs/prices.ts` with a pure function for the price of a quarter,
  next to the engine; no usage query and no cost cache.

## 4. Web

- `usePriceSeries` with the same key and refresh rules as the other Live queries, plus the
  tariff version so a saved tariff shows at once.
- `recentChartOption` and `gasChartOption` take an optional price series. A series with only
  nulls adds nothing.
- Right axis: its zero is level with the zero of the left axis, also with negative prices
  and export.
- Colour token `--app-data-price`: yellow in dark theme, darker amber in light theme for
  contrast.
- The gas chart has one category per hour; its line uses the price of that hour.
- If the price request fails, the chart shows without price lines.

## 5. Tests and manual

- API: every contract type, period change, New Year 2026/2027, missing market price, no
  tariffs, household without export or gas.
- Web: option builders with and without prices, axis zero alignment.
- Manual: Live chapter in both languages, rebuild the PDFs.
