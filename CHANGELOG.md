# Changelog

All versions, newest first, with a one-sentence summary. The full notes are on the
[GitHub releases](https://github.com/AvansETI/p1-meter-app/releases) page. Generated from `apps/web/src/releases/releases.ts`
by `pnpm changelog`; do not edit by hand.

## [2027.1.2] - 2027-01-01

The yellow bars in History now show amounts that follow your use: paid for import and gas, earned by feed-in. Gas now counts in the right hour.

## [2027.1.1] - 2027-01-01

The price bars in History now show what you really paid or got per kWh and m³: each quarter hour counts by what you imported, exported or burnt then.

## [2027.1.0] - 2027-01-01

The Live and History charts now show the prices of your own contract: yellow price lines on Live and yellow price bars in History, with the weighted average price per hour, day or month.

## [2026.12.21] - 2026-12-29

Your profile, details and gas settings are now saved per EMON on the server, the gas analysis reaches back to your first measurement again, and the solar and battery analysis only leaves out a day for a real reason, listing the days it skipped with a link to your tariffs.

## [2026.12.20] - 2026-12-29

A new 2026 kit that is connected but sends no meter data yet no longer counts as a failed attempt: the app says so and suggests checking the cable, instead of locking you out for an hour.

## [2026.12.19] - 2026-12-26

The solar page now stays within the screen on a phone: the net metering switch wraps instead of stretching the page, so the settings fit.

## [2026.12.18] - 2026-12-24

The solar page settings fit on a phone screen again: the yield source dropdown shrinks instead of widening the form.

## [2026.12.17] - 2026-12-23

The energy profile is divided into blocks: household, solar panels, heating, electric car and home battery, each with a switch that clears its settings when turned off. The electric car has a type (hybrid or full electric) and home charging, estimated from the yearly distance at 19 kWh per 100 km or entered by you. The electricity comparison with the app households and CBS subtracts that home charging from your yearly usage.

## [2026.12.16] - 2026-12-23

The energy profile now has one heating choice (district or block heating, boiler, hybrid or full electric heat pump) and a hot water choice. District heating and a full heat pump skip the gas comparison; existing profiles are converted. The solar page fills the screen without gaps, the About page links both meter kit versions, and the battery page uses the new section name everywhere.

## [2026.12.15] - 2026-12-23

Dropdowns are readable in the dark theme again: the yield source on the solar page and the power threshold on the Electricity page.

## [2026.12.14] - 2026-12-23

New solar panel analysis under Analyse: simulate planned panels, optionally with a battery, on your past data using measured solar radiation, and see yield, self-consumption, feed-in and payback. Also: the postcode and weather station moved to the energy profile, analysis cards fill the page without gaps, and the battery payback section has a clearer name.

## [2026.12.13] - 2026-12-23

New home battery analysis under Analyse: simulate a virtual battery on your past data, compare four strategies including price-aware self-consumption, and see the payback time with an explanation per result.

## [2026.12.12] - 2026-12-19

Missing market prices are now noticed and fetched again every 10 minutes, so the costs of today appear as soon as the prices are available.

## [2026.12.11] - 2026-12-17

On desktop the live power now sits on the left and the day navigation on the right of the Live tab.

## [2026.12.10] - 2026-12-17

The Live tab can look back per day: previous and next day buttons, a date picker and a swipe on touch screens.

## [2026.12.9] - 2026-12-11

The Analyse menu can be collapsed, the day profile has a legend and explains empty seasons, comparison scales no longer overlap, and the profile fields line up with their units.

## [2026.12.8] - 2026-12-11

New Analyse menu with an electricity analysis (base load, day profile, trend, feed-in, peaks, costs) and comparisons with CBS and other households; the gas profile is now one shared household profile.

## [2026.12.7] - 2026-12-09

Meter counters are no longer auto-corrected for swapped wiring: import and return are read as named, so totals and costs follow the corrected data.

## [2026.12.6] - 2026-12-08

Settings shows the full EMON ID and the kit hardware version, a full EMON ID can be pasted, and the Logs page has a clearer layout with readable date fields in dark mode.

## [2026.12.5] - 2026-12-08

New Logs page for 2026 kits with the event log of your EMON, filterable by level and period and updating live. On phones the EMON selector moved to Settings.

## [2026.12.4] - 2026-12-08

The EMON selector in the title bar works again during holidays, and the redundant Change row is gone from Settings.

## [2026.12.3] - 2026-12-08

Rename any EMON from the list, and give an EMON a name when you add its ID.

## [2026.12.2] - 2026-12-08

Impossible jumps in the meter counters, for example after a replaced meter or a changed counter source, no longer show as huge usage or return.

## [2026.12.1] - 2026-12-08

Multiple EMONs per device: add more households, give each a name and switch between them.

## [2026.12.0] - 2026-12-08

Support for the 2026 meter kits: enter your EMON ID and the app finds your kit automatically.

## [2026.11.1] - 2026-11-28

Export fees can be negative, for an extra payment such as a solar bonus.

## [2026.11.0] - 2026-11-28

Tariff presets for dynamic suppliers and grid operators, a separate gas supplier, and an admin dashboard to manage the presets.

## [0.17.0] - 2026-11-17

Delete any version of your tariffs with the trash can; tariff periods are always listed newest first.

## [0.16.1] - 2026-11-17

The server checks for updates through the release download link instead of the GitHub API.

## [0.16.0] - 2026-11-17

Tariff fields follow your energy invoice, with separate import and export sections and fixed costs excl. VAT.

## [0.15.1] - 2026-11-16

Every chart shows a hairline that follows your finger or mouse.

## [0.15.0] - 2026-11-15

Release notes under About (with About as its own menu item on desktop), and feed-in is called "Teruglevering" in Dutch.

## [0.14.2] - 2026-11-15

Gas use during gaps in the readings is estimated from the meter readings and marked as estimated.

## [0.14.1] - 2026-11-15

The splash screen says "Updating…" as soon as an update is found and stays two seconds after it.

## [0.14.0] - 2026-11-15

Fuller festive decorations, with a piet throwing pepernoten and a livelier Movember, and a live indicator that beats like a heart.

## [0.13.1] - 2026-11-15

An open app notices a new version within seconds, and the splash screen no longer starts twice during an update.

## [0.13.0] - 2026-11-15

Gas analysis settings are shared between all devices of a household.

## [0.12.0] - 2026-11-15

Gas analysis with degree days, a settlement forecast and comparison with other households and CBS figures.

## [0.11.0] - 2026-11-15

Festive decorations all year round, with information about each holiday on tap.

## [0.10.0] - 2026-11-14

Christmas and New Year decorations, usage statistics and automatic updates.

## [0.9.0] - 2026-11-12

A language setting (Dutch or English), and the licenses open inside the app.

## [0.8.1] - 2026-11-10

Tariff changes show at once.

## [0.8.0] - 2026-11-10

A loading indicator, names for tariff periods and a switch for the comparison contract.

## [0.7.0] - 2026-11-09

Costs in the app: today's costs on Live, and costs with forecasts in History.

## [0.6.1] - 2026-11-09

Clearer meter information in Settings.

## [0.6.0] - 2026-11-09

Daily costs per tariff contract, and the MNEXT logo in the title bar.

## [0.5.1] - 2026-11-09

Prices are fetched more reliably when the price database is briefly unavailable.

## [0.5.0] - 2026-11-09

Tariffs per household under Settings, with versions and daily backups.

## [0.4.0] - 2026-11-09

Day-ahead electricity and gas prices are fetched and stored, as groundwork for costs.

## [0.3.0] - 2026-11-09

History per day, week, month and year, with electricity, gas and a comparison with the previous period.

## [0.2.3] - 2026-11-09

Charts on iOS appear at once, without an intro animation.

## [0.2.2] - 2026-11-09

A gas chart per hour on the Live page, and a fix for charts on iOS.

## [0.2.1] - 2026-11-09

Fixes from the first production deploy.

## [0.2.0] - 2026-11-09

Automatic deployment to production at p1-meter.sendlab.nl.

## [0.1.0] - 2026-11-09

First release: an installable app with EMON ID entry and a live dashboard for electricity and gas.

[2027.1.2]: https://github.com/AvansETI/p1-meter-app/releases/tag/2027.1.2
[2027.1.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/2027.1.1
[2027.1.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/2027.1.0
[2026.12.21]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.21
[2026.12.20]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.20
[2026.12.19]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.19
[2026.12.18]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.18
[2026.12.17]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.17
[2026.12.16]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.16
[2026.12.15]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.15
[2026.12.14]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.14
[2026.12.13]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.13
[2026.12.12]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.12
[2026.12.11]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.11
[2026.12.10]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.10
[2026.12.9]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.9
[2026.12.8]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.8
[2026.12.7]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.7
[2026.12.6]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.6
[2026.12.5]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.5
[2026.12.4]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.4
[2026.12.3]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.3
[2026.12.2]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.2
[2026.12.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.1
[2026.12.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.12.0
[2026.11.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.11.1
[2026.11.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/2026.11.0
[0.17.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.17.0
[0.16.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.16.1
[0.16.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.16.0
[0.15.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.15.1
[0.15.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.15.0
[0.14.2]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.14.2
[0.14.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.14.1
[0.14.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.14.0
[0.13.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.13.1
[0.13.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.13.0
[0.12.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.12.0
[0.11.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.11.0
[0.10.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.10.0
[0.9.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.9.0
[0.8.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.8.1
[0.8.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.8.0
[0.7.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.7.0
[0.6.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.6.1
[0.6.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.6.0
[0.5.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.5.1
[0.5.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.5.0
[0.4.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.4.0
[0.3.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.3.0
[0.2.3]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.2.3
[0.2.2]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.2.2
[0.2.1]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.2.1
[0.2.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.2.0
[0.1.0]: https://github.com/AvansETI/p1-meter-app/releases/tag/v0.1.0
