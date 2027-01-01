# Amounts instead of tariffs in the History charts

Replaces the price per unit of `2027-01-01-history-price-bars.md` (#161). The Live charts keep
showing tariffs.

## 1. What the user sees

- The yellow bars show money (€) for the energy of the bucket, against the right axis:
  **paid** for import (up) and for gas, **earned** by export (down).
- The dashed yellow line shows the **net amount** (paid minus earned), as the net line does
  for energy. It replaces the average price.
- A negative amount (negative market price) points the other way, as the price bars do now.
- The tooltip shows the amount with the realised tariff behind it, e.g.
  "Purchase € 1,22 (€ 0,19/kWh)".
- The amounts are use × tariff only: fixed fees and tax reduction are left out, so they do not
  add up to the cost card.
- No use or no price: no bar.

## 2. API

`GET /history/prices` returns per bucket the amounts next to the realised tariffs:

```ts
{
  start: string;
  buy: number | null;
  sell: number | null;
  gas: number | null; // €/kWh, €/m³
  buyEur: number | null;
  sellEur: number | null;
  gasEur: number | null;
} // €
```

The amounts are the sums over the quarters that `priceBuckets` already computes to weigh the
tariffs. Quarters without a tariff or market price are left out.

## 3. Fix: readings on a quarter boundary

Gas readings arrive once an hour, stamped exactly on the hour. The history buckets count the
reading of 03:00 in 02:00–03:00; the quarter usage puts it in the quarter that starts at 03:00
and spreads it over 02:15–03:15. A quarter of each hour's gas (and its cost) moves to the next
hour, which shows as a price bar without gas.

- Quarter windows become `(start, start + 15 min]`: a reading on a boundary belongs to the
  quarter that ends there. The baseline includes a reading stamped at the start of the range.
- This applies to all counters, so costs, electricity statistics and the battery advice agree
  with the history buckets.
- Cached daily costs are cleared once (database migration), so they are computed again.

## 4. Tests and manual

- API: amounts per bucket; hourly gas readings on the hour give use only in the hour before
  the reading, also across midnight.
- Web: bars, net line, axis and tooltip with amounts.
- Manual: History chapter in both languages, rebuild the PDFs.
