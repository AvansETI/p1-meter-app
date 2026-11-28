# Tariff presets: first data set (#93)

Companion to [tariff-presets](2026-11-27-tariff-presets.md) §3. **Draft, edit freely.** Once you
have edited this file I turn it into `packages/shared/src/tariff-presets/*.ts`.

All amounts are **excl. VAT**. For every source the VAT basis was checked: where a source gives
amounts incl. VAT, the ratio to the excl. VAT figure is 1.21 (see "VAT checks"). Status:

- `ok`: taken from the primary source, VAT basis stated there
- `calc`: derived by me (÷ 1.21, or a sum of components); the arithmetic is shown
- `check`: sources disagree, the figure is a proposal, or the VAT basis is not stated
- `?`: not found

## VAT checks

| Item                                   | Incl. VAT | Excl. VAT | Ratio | Source                                                                          |
| -------------------------------------- | --------- | --------- | ----- | ------------------------------------------------------------------------------- |
| Liander electricity 3×25A, per year    | 478.0420  | 395.0760  | 1.21  | Liander sheet states both columns                                               |
| Liander gas capacity 500–4000 m³, year | 266.6241  | 220.3505  | 1.21  | Liander sheet states both columns                                               |
| Stedin electricity ≤3×25A, per year    | 476.7642  | 394.0200  | 1.21  | Stedin sheet "Tabel 5" states both columns                                      |
| Enexis electricity ≤3×25A, per year    | 475.8337  | 393.25    | 1.21  | Enexis sheet is **incl. VAT** (stated); excl. is my ÷ 1.21                      |
| Tibber export fee                      | 0.0180    | 0.0149    | 1.21  | tibber.com states "€0,0180 incl. btw"; 0.0149 is what one comparison site lists |
| Tibber fixed costs (May 2026 invoice)  | 5.99      | 4.95      | 1.21  | 4.95 × 1.21 = 5.99                                                              |
| Energy tax electricity 2026, per kWh   | 0.11085   | 0.0916    | 1.21  | comparison sites quote incl.; invoice in #88 shows 9.16 ct excl.                |
| Energy tax gas 2026, per m³            | 0.7268    | 0.6007    | 1.21  | ANWB quotes incl.                                                               |

Lesson for Tibber: its site does not say whether the markup (0.0180), gas markup (0.08835) and
fixed costs (6.99 / 5.99) are incl. VAT, but the export fee on the same page is explicitly incl.
VAT, the old fixed fee 4.95 excl. equals 5.99 incl., and 0.0180 ÷ 1.21 = 0.0149 is the other
figure in circulation. So I treat all Tibber amounts as **incl. VAT** and convert them.

## National values

| Field                         | 2026   | 2027 (proposal) | Status                | Note                                                                                |
| ----------------------------- | ------ | --------------- | --------------------- | ----------------------------------------------------------------------------------- |
| Energy tax electricity, €/kWh | 0.0916 | 0.0880          | 2026 ok, 2027 check   | 2027 is in the Belastingplan 2027, not yet adopted; one site says unchanged vs 2026 |
| Energy tax gas, €/m³          | 0.6007 | 0.6163          | 2026 calc, 2027 check | 0.7268 ÷ 1.21; 2027: 0.7457 ÷ 1.21 = 0.6163                                         |
| VAT, %                        | 21     | 21              | ok                    |                                                                                     |
| Tax reduction, €/year         | 519.80 | 519.58          | 2026 calc, 2027 check | 628.96 ÷ 1.21; 2027: 628.69 ÷ 1.21; gives 1.42/day, as on the invoice in #88        |

Sources: [ANWB](https://www.anwb.nl/huis/energie/energiebelasting),
[Rijksoverheid](https://www.rijksoverheid.nl/onderwerpen/energie-thuis/vraag-en-antwoord/opbouw-energierekening),
[Overstappen](https://www.overstappen.nl/energie/energieprijzen/energiebelasting/),
[Beter Abonnement 2027](https://www.beterabonnement.nl/blog/energiebelasting-2027). Primary
(Belastingdienst tariff table) was not reachable; add the link when checked.

## Supplier presets

| Supplier                           | Year | Markup €/kWh | Markup €/m³ | Fixed €/month | Export fee €/kWh | Refund markup | Status       |
| ---------------------------------- | ---- | ------------ | ----------- | ------------- | ---------------- | ------------- | ------------ |
| Tibber (contracts from 1 Sep 2026) | 2026 | 0.0149       | 0.0730      | 5.78          | 0.0149           | true          | calc / check |

How it was derived (all from [tibber.com/nl/energiecontract](https://tibber.com/nl/energiecontract),
checked 27 Nov 2026, quoted incl. VAT): markup 0.0180, gas markup 0.08835, fixed 6.99 (electricity)
and 5.99 (gas) per month, export fee 0.0180 "incl. btw". Excl. VAT: 0.0180 ÷ 1.21 = 0.01488,
0.08835 ÷ 1.21 = 0.07302, 6.99 ÷ 1.21 = 5.777. Rounded to 4 decimals / cents above.

Open points:

- Whether the markup is refunded on export (net metering) is not on the page; `true` follows
  your May 2026 invoice (#88). With markup and fee both 0.0149 they cancel out anyway.
- Contracts signed before 1 September 2026 keep their own amounts. Your May invoice shows
  markup 0.0205 and fixed 4.95 excl. VAT. A second preset "Tibber (contract before 1 Sep 2026)"
  with these values is possible; the invoice is private, so say if you want it.
- Fixed costs: the preset field is electricity only; the gas fee (5.99 incl. = 4.95 excl.) has no
  field in the model today (one supplier amount per month). Needs a decision: add it to the
  supplier amount when the household has gas, or ignore it?
- 2027: nothing published yet.

Other suppliers (Frank Energie, Zonneplan, Easy Energy, ANWB Energie, …): not researched yet.
Tell me which to add.

## Grid operator presets

Per year and per day (year ÷ 365), excl. VAT, including meter rent: connection + transport
(fixed + capacity) + metering. Electricity for a metered ("bemeten") connection.

**Design consequence:** the gas capacity tariff depends on the connection's standard annual
use (SJV): **< 500, 500–4000 or > 4000 m³** (G4 and G6 cost the same). The editor therefore
needs a third choice, "Gasverbruik", next to connection and meter (see the design doc).

### 2026

| Operator | 1×25A–3×25A €/yr | €/day  | 3×35A €/yr | €/day  | Gas <500 €/yr | €/day  | Gas 500–4000 | €/day  | Gas >4000 | €/day  | Status |
| -------- | ---------------- | ------ | ---------- | ------ | ------------- | ------ | ------------ | ------ | --------- | ------ | ------ |
| Liander  | 395.08           | 1.0824 | 1600.12    | 4.3839 | 157.39        | 0.4312 | 220.35       | 0.6037 | 346.28    | 0.9487 | ok     |
| Enexis   | 393.25           | 1.0774 | 1628.96    | 4.4629 | 154.25        | 0.4226 | 220.13       | 0.6031 | 351.97    | 0.9643 | calc   |
| Stedin   | 394.02           | 1.0795 | 1590.31    | 4.3570 | 160.11        | 0.4387 | 226.83       | 0.6214 | 360.25    | 0.9870 | ok     |
| Coteq    | 394.74           | 1.0815 | 1630.75    | 4.4678 | ?             | ?      | ?            | ?      | ?         | ?      | check  |
| RENDO    | 367.74           | 1.0075 | 1469.01    | 4.0247 | ?             | ?      | ?            | ?      | ?         | ?      | check  |
| Westland | 413.39           | 1.1326 | 1693.83    | 4.6406 | ?             | ?      | ?            | ?      | ?         | ?      | check  |

- Liander: from its own sheets (components: connection 41.1720 + transport 17.9945 + 297.84 +
  metering 38.0695 = 395.0760; gas 500–4000: 48.5815 + 17.9945 + 125.925 + 27.8495 = 220.3505).
  Matches the "about 1.08 per day" on your invoice.
- Stedin: its own sheet (46.15 + 18 + 291.76 + 38.11 = 394.02; gas 500–4000: 47.52 + 18 +
  133.4256 + 27.88 = 226.8256). 3×35A: 75.40 + 18 + 1458.80 + 38.11.
- Enexis: its sheet is incl. VAT, converted ÷ 1.21: 475.8337 → 393.25 (3×35A: 1971.0398 →
  1628.96). Gas incl. VAT per month 15.5533 / 22.1965 / 35.4901 → × 12 ÷ 1.21. Enexis charges
  less metering (about 24.8) than the national maximum 38.11.
- Coteq, RENDO, Westland: sums of the **maximum** tariffs the ACM published (connection +
  capacity + fixed 18 + metering 38.11). Real charges can be lower (Enexis is, by 13). The
  gas capacity of these three is only given as one maximum for all sizes, so no SJV split:
  fill in from their own tariff sheets.

### 2027 (ACM tariff decisions, not cross-checked with the operators' own sheets: all `check`)

| Operator | 1×25A–3×25A €/yr | €/day  | 3×35A €/yr | €/day  | Gas |
| -------- | ---------------- | ------ | ---------- | ------ | --- |
| Liander  | 481.36           | 1.3188 | 2026.41    | 5.5518 | ?   |
| Enexis   | 454.70           | 1.2458 | 1925.30    | 5.2748 | ?   |
| Stedin   | 460.21           | 1.2608 | 1878.49    | 5.1465 | ?   |
| Coteq    | 384.38           | 1.0531 | 1655.74    | 4.5363 | ?   |
| RENDO    | 412.89           | 1.1312 | 1652.69    | 4.5279 | ?   |
| Westland | 407.68           | 1.1169 | 1666.87    | 4.5668 | ?   |

Sources: [ACM netbeheerkosten](https://www.acm.nl/nl/energie/elektriciteit-en-gas/energietarieven/netbeheerkosten)
(maximum tariffs, all excl. VAT, 2026 and 2027; the Westland gas metering header says incl. VAT but
its numbers equal the other operators' excl. figures, so I treat it as a typo),
[Liander electricity](https://www.liander.nl/-/media/files/tarieven/consument/2026/jaarlijkse-netwerkkosten-stroom-2026-v10.pdf),
[Liander gas](https://www.liander.nl/-/media/files/tarieven/consument/2026/jaarlijkse-netwerkkosten-gas-2026-v10.pdf),
[Stedin electricity](https://www.stedin.net/-/media/project/online/files/tarieven/tarieven-2026/tarieven-2026_elektriciteit_kleinverbruik.pdf),
[Stedin gas](https://www.stedin.net/-/media/project/online/files/tarieven/tarieven-2026/tarieven-2026_gas_kleinverbruik.pdf),
[Enexis electricity](https://www.enexis.nl/-/media/enexis-nl/pdf-documents/tarieven/tarieven-consument/2026/ptkv-elektriciteit--01012026v10.pdf),
[Enexis gas](https://edge-www.enexis.nl/v1/media/edge/images/project/enexisnl/enexisnl/enexis-nl/pdf-documents/tarieven/tarieven-consument/2026/ptkv-gas--01012026v10.pdf).

## Research 2026-11-28 (web)

Added to the app (own operator sheets, excl. VAT stated, ÷ 365):

- Coteq 2026: electricity 377.1518 / 1613.1596 per year, gas 154.0575 / 213.7461 / 333.1233
  ([actuele tarieven](https://coteqnetbeheer.nl/actuele-tarieven)).
- Westland Infra 2027 ("Prijspeil 1 januari 2027"): electricity 407.68 / 1666.87, gas 148.06 /
  205.60 / 320.69 per year; the components sum to the totals
  ([tarieven](https://westlandinfra.nl/thuis-kleinzakelijk/tarieven/bekijk-de-huidige-tarieven/)).

- Liander 2027 (tariffs valid 1 Jan 2027, sheet version 2027.1.0, read with pdftotext): bemeten
  1×25A–3×25A 481.3620 and 3×35A 2026.4070 per year; gas sjv <500 171.6595, 500–4000 244.9150,
  > 4000 391.4260 per year, all excl. VAT. Components add up to the totals (e.g. electricity
  > 45.0410 + 17.9945 + 382.5200 + 35.8065 = 481.3620)
  > ([electricity](https://www.liander.nl/-/media/files/tarieven/consument/2027/jaarlijkse-netbeheerderskosten-stroom-2027.pdf),
  > [gas](https://www.liander.nl/-/media/files/tarieven/consument/2027/jaarlijkse-netbeheerderskosten-gas-2027.pdf)).

Still open (not readable from the web in this run):

- Enexis 2027 (wizard only),
  Stedin 2027 (not yet listed), RENDO 2026/2027 (tables not returned), Westland 2026 (PDF).
- National values 2027: the Belastingplan 2027 passed the Tweede Kamer, not yet the Eerste
  Kamer; the figures themselves were not found on a primary page.
- Suppliers: no usable fixed fees published except Tibber. easyEnergy markup 0.02178 incl. VAT
  (= 0.0180 excl.), Zonneplan only an illustrative example, Frank Energie / ANWB / Vattenfall /
  Eneco: not stated. Not added; fill in from the contract or supplier sheet when known.
