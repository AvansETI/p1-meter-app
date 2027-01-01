/**
 * Every version with its date and a one-sentence summary, newest first: shown under About in
 * the app's language and written to CHANGELOG.md by `pnpm changelog`
 * (docs/design/2026-11-15-release-notes.md). Add the new version at the top in the release
 * commit, then run `pnpm changelog`.
 */
export interface Release {
  version: string;
  /** Release date (YYYY-MM-DD), Dutch time. */
  date: string;
  en: string;
  nl: string;
}

export const RELEASES: Release[] = [
  {
    version: '2027.1.2',
    date: '2027-01-01',
    en: 'The yellow bars in History now show amounts that follow your use: paid for import and gas, earned by feed-in. Gas now counts in the right hour.',
    nl: 'De gele staven in Historie tonen nu bedragen die met je verbruik meelopen: betaald voor afname en gas, ontvangen voor teruglevering. Gas telt nu in het juiste uur.',
  },
  {
    version: '2027.1.1',
    date: '2027-01-01',
    en: 'The price bars in History now show what you really paid or got per kWh and m³: each quarter hour counts by what you imported, exported or burnt then.',
    nl: 'De prijsstaven in Historie tonen nu wat je echt per kWh en m³ betaalde of kreeg: elk kwartier telt mee naar wat je toen afnam, terugleverde of verstookte.',
  },
  {
    version: '2027.1.0',
    date: '2027-01-01',
    en: 'The Live and History charts now show the prices of your own contract: yellow price lines on Live and yellow price bars in History, with the weighted average price per hour, day or month.',
    nl: 'De grafieken op Live en Historie tonen nu de prijzen van je eigen contract: gele prijslijnen op Live en gele prijsstaven in Historie, met de gewogen gemiddelde prijs per uur, dag of maand.',
  },
  {
    version: '2026.12.21',
    date: '2026-12-29',
    en: 'Your profile, details and gas settings are now saved per EMON on the server, the gas analysis reaches back to your first measurement again, and the solar and battery analysis only leaves out a day for a real reason, listing the days it skipped with a link to your tariffs.',
    nl: 'Je profiel, details en gasinstellingen worden nu per EMON op de server bewaard, de gasanalyse loopt weer terug tot je eerste meting, en de zonnepanelen- en batterijanalyse laat een dag alleen weg om een echte reden en toont de overgeslagen dagen met een link naar je tarieven.',
  },
  {
    version: '2026.12.20',
    date: '2026-12-29',
    en: 'A new 2026 kit that is connected but sends no meter data yet no longer counts as a failed attempt: the app says so and suggests checking the cable, instead of locking you out for an hour.',
    nl: 'Een nieuwe 2026-kit die verbonden is maar nog geen meterdata stuurt, telt niet meer als mislukte poging: de app zegt dat en raadt aan de kabel te controleren, in plaats van je een uur te blokkeren.',
  },
  {
    version: '2026.12.19',
    date: '2026-12-26',
    en: 'The solar page now stays within the screen on a phone: the net metering switch wraps instead of stretching the page, so the settings fit.',
    nl: 'De zonnepagina blijft op een telefoon binnen het scherm: de schakelaar voor salderen breekt af in plaats van de pagina op te rekken, zodat de instellingen passen.',
  },
  {
    version: '2026.12.18',
    date: '2026-12-24',
    en: 'The solar page settings fit on a phone screen again: the yield source dropdown shrinks instead of widening the form.',
    nl: 'De instellingen op de zonnepagina passen weer op een telefoonscherm: de keuzelijst voor de opbrengstbron krimpt mee in plaats van het formulier te verbreden.',
  },
  {
    version: '2026.12.17',
    date: '2026-12-23',
    en: 'The energy profile is divided into blocks: household, solar panels, heating, electric car and home battery, each with a switch that clears its settings when turned off. The electric car has a type (hybrid or full electric) and home charging, estimated from the yearly distance at 19 kWh per 100 km or entered by you. The electricity comparison with the app households and CBS subtracts that home charging from your yearly usage.',
    nl: 'Het energieprofiel is verdeeld in blokken: huishouden, zonnepanelen, verwarming, elektrische auto en thuisbatterij, elk met een schakelaar die de instellingen wist als je hem uitzet. De elektrische auto heeft een type (hybride of volledig elektrisch) en thuisladen, geschat uit de afstand per jaar met 19 kWh per 100 km of door jou opgegeven. De elektriciteitsvergelijking met de huishoudens in de app en het CBS trekt dat thuisladen af van je jaarverbruik.',
  },
  {
    version: '2026.12.16',
    date: '2026-12-23',
    en: 'The energy profile now has one heating choice (district or block heating, boiler, hybrid or full electric heat pump) and a hot water choice. District heating and a full heat pump skip the gas comparison; existing profiles are converted. The solar page fills the screen without gaps, the About page links both meter kit versions, and the battery page uses the new section name everywhere.',
    nl: 'Het energieprofiel heeft nu één verwarmingskeuze (stads- of blokverwarming, cv-ketel, hybride of volledig elektrische warmtepomp) en een keuze voor warm water. Stadsverwarming en een volledige warmtepomp slaan de gasvergelijking over; bestaande profielen worden omgezet. De zonnepagina sluit zonder gaten aan, de Over-pagina verwijst naar beide versies van de meterkit en de batterijpagina gebruikt overal de nieuwe naam van het onderdeel.',
  },
  {
    version: '2026.12.15',
    date: '2026-12-23',
    en: 'Dropdowns are readable in the dark theme again: the yield source on the solar page and the power threshold on the Electricity page.',
    nl: 'Keuzelijsten zijn in het donkere thema weer leesbaar: de opbrengstbron op de zonnepanelenpagina en de grens op de Elektriciteit-pagina.',
  },
  {
    version: '2026.12.14',
    date: '2026-12-23',
    en: 'New solar panel analysis under Analyse: simulate planned panels, optionally with a battery, on your past data using measured solar radiation, and see yield, self-consumption, feed-in and payback. Also: the postcode and weather station moved to the energy profile, analysis cards fill the page without gaps, and the battery payback section has a clearer name.',
    nl: 'Nieuwe zonnepanelen-analyse onder Analyse: simuleer geplande panelen, eventueel met een batterij, op je eerdere data met gemeten zonnestraling en zie opbrengst, zelfverbruik, teruglevering en terugverdientijd. Ook: postcode en weerstation staan nu in het energieprofiel, analysekaarten sluiten zonder gaten aan en het onderdeel terugverdientijd van de batterij heeft een duidelijkere naam.',
  },
  {
    version: '2026.12.13',
    date: '2026-12-23',
    en: 'New home battery analysis under Analyse: simulate a virtual battery on your past data, compare four strategies including price-aware self-consumption, and see the payback time with an explanation per result.',
    nl: 'Nieuwe thuisbatterij-analyse onder Analyse: simuleer een virtuele batterij op je eerdere data, vergelijk vier strategieën waaronder prijsbewust zelfverbruik en zie de terugverdientijd met uitleg per resultaat.',
  },
  {
    version: '2026.12.12',
    date: '2026-12-19',
    en: 'Missing market prices are now noticed and fetched again every 10 minutes, so the costs of today appear as soon as the prices are available.',
    nl: 'Ontbrekende marktprijzen worden nu opgemerkt en elke 10 minuten opnieuw opgehaald, zodat de kosten van vandaag verschijnen zodra de prijzen beschikbaar zijn.',
  },
  {
    version: '2026.12.11',
    date: '2026-12-17',
    en: 'On desktop the live power now sits on the left and the day navigation on the right of the Live tab.',
    nl: 'Op desktop staat het live vermogen nu links en de dagnavigatie rechts op het Live-tabblad.',
  },
  {
    version: '2026.12.10',
    date: '2026-12-17',
    en: 'The Live tab can look back per day: previous and next day buttons, a date picker and a swipe on touch screens.',
    nl: 'Het Live-tabblad kan per dag terugkijken: knoppen voor vorige en volgende dag, een datumkiezer en swipen op een aanraakscherm.',
  },
  {
    version: '2026.12.9',
    date: '2026-12-11',
    en: 'The Analyse menu can be collapsed, the day profile has a legend and explains empty seasons, comparison scales no longer overlap, and the profile fields line up with their units.',
    nl: 'Het Analyse-menu kan worden ingeklapt, het dagprofiel heeft een legenda en legt lege seizoenen uit, de schalen in de vergelijking overlappen niet meer en de profielvelden staan netjes uitgelijnd met hun eenheden.',
  },
  {
    version: '2026.12.8',
    date: '2026-12-11',
    en: 'New Analyse menu with an electricity analysis (base load, day profile, trend, feed-in, peaks, costs) and comparisons with CBS and other households; the gas profile is now one shared household profile.',
    nl: 'Nieuw Analyse-menu met een elektriciteitsanalyse (basislast, dagprofiel, trend, teruglevering, pieken, kosten) en vergelijking met het CBS en andere huishoudens; het gasprofiel is nu één gedeeld huishoudprofiel.',
  },
  {
    version: '2026.12.7',
    date: '2026-12-09',
    en: 'Meter counters are no longer auto-corrected for swapped wiring: import and return are read as named, so totals and costs follow the corrected data.',
    nl: 'Meettellers worden niet meer automatisch gecorrigeerd voor een omgewisselde aansluiting: afname en teruglevering worden gelezen zoals ze heten, zodat totalen en kosten de gecorrigeerde data volgen.',
  },
  {
    version: '2026.12.6',
    date: '2026-12-08',
    en: 'Settings shows the full EMON ID and the kit hardware version, a full EMON ID can be pasted, and the Logs page has a clearer layout with readable date fields in dark mode.',
    nl: 'Instellingen toont het volledige EMON ID en de hardwareversie van de kit, een volledig EMON ID is te plakken, en de Loggings-pagina heeft een duidelijkere opmaak met leesbare datumvelden in dark mode.',
  },
  {
    version: '2026.12.5',
    date: '2026-12-08',
    en: 'New Logs page for 2026 kits with the event log of your EMON, filterable by level and period and updating live. On phones the EMON selector moved to Settings.',
    nl: 'Nieuwe pagina Loggings voor 2026-kits met het logboek van je EMON, te filteren op niveau en periode en live bijgewerkt. Op telefoons staat de EMON-keuze nu in de instellingen.',
  },
  {
    version: '2026.12.4',
    date: '2026-12-08',
    en: 'The EMON selector in the title bar works again during holidays, and the redundant Change row is gone from Settings.',
    nl: 'De EMON-keuzelijst in de titelbalk werkt weer tijdens feestdagen en de overbodige rij Wijzigen is uit de instellingen.',
  },
  {
    version: '2026.12.3',
    date: '2026-12-08',
    en: 'Rename any EMON from the list, and give an EMON a name when you add its ID.',
    nl: 'Hernoem elke EMON vanuit de lijst en geef een EMON een naam bij het invoeren van het ID.',
  },
  {
    version: '2026.12.2',
    date: '2026-12-08',
    en: 'Impossible jumps in the meter counters, for example after a replaced meter or a changed counter source, no longer show as huge usage or return.',
    nl: 'Onmogelijke sprongen in de meterstanden, bijvoorbeeld na een vervangen meter of een andere tellerbron, geven geen enorm verbruik of teruglevering meer.',
  },
  {
    version: '2026.12.1',
    date: '2026-12-08',
    en: 'Multiple EMONs per device: add more households, give each a name and switch between them.',
    nl: "Meerdere EMON's op één apparaat: voeg meer huishoudens toe, geef ze een naam en wissel ertussen.",
  },
  {
    version: '2026.12.0',
    date: '2026-12-08',
    en: 'Support for the 2026 meter kits: enter your EMON ID and the app finds your kit automatically.',
    nl: 'Ondersteuning voor de meterkits van 2026: voer je EMON ID in en de app herkent je kit automatisch.',
  },
  {
    version: '2026.11.1',
    date: '2026-11-28',
    en: 'Export fees can be negative, for an extra payment such as a solar bonus.',
    nl: 'Terugleverkosten mogen negatief zijn, voor een extra vergoeding zoals een zonnebonus.',
  },
  {
    version: '2026.11.0',
    date: '2026-11-28',
    en: 'Tariff presets for dynamic suppliers and grid operators, a separate gas supplier, and an admin dashboard to manage the presets.',
    nl: 'Tariefpresets voor dynamische leveranciers en netbeheerders, een aparte gasleverancier en een beheerdashboard om de presets te beheren.',
  },
  {
    version: '0.17.0',
    date: '2026-11-17',
    en: 'Delete any version of your tariffs with the trash can; tariff periods are always listed newest first.',
    nl: 'Verwijder elke versie van je tarieven met de prullenbak; tariefperiodes staan altijd van nieuw naar oud.',
  },
  {
    version: '0.16.1',
    date: '2026-11-17',
    en: 'The server checks for updates through the release download link instead of the GitHub API.',
    nl: 'De server zoekt naar updates via de downloadlink van de release in plaats van de GitHub-API.',
  },
  {
    version: '0.16.0',
    date: '2026-11-17',
    en: 'Tariff fields follow your energy invoice, with separate import and export sections and fixed costs excl. VAT.',
    nl: 'De tariefvelden volgen je energiefactuur, met aparte kopjes voor afname en teruglevering en vaste kosten excl. btw.',
  },
  {
    version: '0.15.1',
    date: '2026-11-16',
    en: 'Every chart shows a hairline that follows your finger or mouse.',
    nl: 'Alle grafieken tonen een haarlijn die je vinger of muis volgt.',
  },
  {
    version: '0.15.0',
    date: '2026-11-15',
    en: 'Release notes under About (with About as its own menu item on desktop), and feed-in is called "Teruglevering" in Dutch.',
    nl: 'Release notes onder Over (op desktop een eigen menu-item), en terug leveren heet nu "Teruglevering".',
  },
  {
    version: '0.14.2',
    date: '2026-11-15',
    en: 'Gas use during gaps in the readings is estimated from the meter readings and marked as estimated.',
    nl: 'Het gasverbruik tijdens gaten in de metingen wordt geschat uit de meterstanden en als geschat gemarkeerd.',
  },
  {
    version: '0.14.1',
    date: '2026-11-15',
    en: 'The splash screen says "Updating…" as soon as an update is found and stays two seconds after it.',
    nl: 'Het opstartscherm toont "Bijwerken…" zodra een update gevonden is en blijft daarna twee seconden staan.',
  },
  {
    version: '0.14.0',
    date: '2026-11-15',
    en: 'Fuller festive decorations, with a piet throwing pepernoten and a livelier Movember, and a live indicator that beats like a heart.',
    nl: 'Vollere feestdecoraties, met een pietje dat pepernoten strooit en een levendiger Movember, en een live-lampje dat klopt als een hart.',
  },
  {
    version: '0.13.1',
    date: '2026-11-15',
    en: 'An open app notices a new version within seconds, and the splash screen no longer starts twice during an update.',
    nl: 'Een geopende app ziet een nieuwe versie binnen seconden, en het opstartscherm start bij een update niet meer twee keer.',
  },
  {
    version: '0.13.0',
    date: '2026-11-15',
    en: 'Gas analysis settings are shared between all devices of a household.',
    nl: 'De instellingen van de gasanalyse zijn gedeeld tussen alle apparaten van een huishouden.',
  },
  {
    version: '0.12.0',
    date: '2026-11-15',
    en: 'Gas analysis with degree days, a settlement forecast and comparison with other households and CBS figures.',
    nl: 'Gasanalyse met graaddagen, een prognose voor de eindafrekening en vergelijking met andere huishoudens en CBS-cijfers.',
  },
  {
    version: '0.11.0',
    date: '2026-11-15',
    en: 'Festive decorations all year round, with information about each holiday on tap.',
    nl: 'Het hele jaar feestdecoraties, met uitleg over de feestdag als je erop tikt.',
  },
  {
    version: '0.10.0',
    date: '2026-11-14',
    en: 'Christmas and New Year decorations, usage statistics and automatic updates.',
    nl: 'Kerst- en nieuwjaarsdecoratie, gebruiksstatistieken en automatische updates.',
  },
  {
    version: '0.9.0',
    date: '2026-11-12',
    en: 'A language setting (Dutch or English), and the licenses open inside the app.',
    nl: 'Een taalinstelling (Nederlands of Engels), en de licenties openen binnen de app.',
  },
  {
    version: '0.8.1',
    date: '2026-11-10',
    en: 'Tariff changes show at once.',
    nl: 'Wijzigingen in de tarieven zijn direct zichtbaar.',
  },
  {
    version: '0.8.0',
    date: '2026-11-10',
    en: 'A loading indicator, names for tariff periods and a switch for the comparison contract.',
    nl: 'Een laadindicator, namen voor tariefperiodes en een schakelaar voor het vergelijkingscontract.',
  },
  {
    version: '0.7.0',
    date: '2026-11-09',
    en: "Costs in the app: today's costs on Live, and costs with forecasts in History.",
    nl: 'Kosten in de app: de kosten van vandaag op Live, en kosten met prognoses in Historie.',
  },
  {
    version: '0.6.1',
    date: '2026-11-09',
    en: 'Clearer meter information in Settings.',
    nl: 'Duidelijkere meterinformatie bij Instellingen.',
  },
  {
    version: '0.6.0',
    date: '2026-11-09',
    en: 'Daily costs per tariff contract, and the MNEXT logo in the title bar.',
    nl: 'Dagelijkse kosten per tariefcontract, en het MNEXT-logo in de titelbalk.',
  },
  {
    version: '0.5.1',
    date: '2026-11-09',
    en: 'Prices are fetched more reliably when the price database is briefly unavailable.',
    nl: 'Prijzen worden betrouwbaarder opgehaald als de prijsdatabase even niet bereikbaar is.',
  },
  {
    version: '0.5.0',
    date: '2026-11-09',
    en: 'Tariffs per household under Settings, with versions and daily backups.',
    nl: 'Tarieven per huishouden bij Instellingen, met versies en dagelijkse back-ups.',
  },
  {
    version: '0.4.0',
    date: '2026-11-09',
    en: 'Day-ahead electricity and gas prices are fetched and stored, as groundwork for costs.',
    nl: 'Dagprijzen voor stroom en gas worden opgehaald en bewaard, als basis voor de kosten.',
  },
  {
    version: '0.3.0',
    date: '2026-11-09',
    en: 'History per day, week, month and year, with electricity, gas and a comparison with the previous period.',
    nl: 'Historie per dag, week, maand en jaar, met stroom, gas en een vergelijking met de vorige periode.',
  },
  {
    version: '0.2.3',
    date: '2026-11-09',
    en: 'Charts on iOS appear at once, without an intro animation.',
    nl: 'Grafieken op iOS verschijnen direct, zonder intro-animatie.',
  },
  {
    version: '0.2.2',
    date: '2026-11-09',
    en: 'A gas chart per hour on the Live page, and a fix for charts on iOS.',
    nl: 'Een gasgrafiek per uur op de Live-pagina, en een oplossing voor grafieken op iOS.',
  },
  {
    version: '0.2.1',
    date: '2026-11-09',
    en: 'Fixes from the first production deploy.',
    nl: 'Oplossingen na de eerste uitrol naar productie.',
  },
  {
    version: '0.2.0',
    date: '2026-11-09',
    en: 'Automatic deployment to production at p1-meter.sendlab.nl.',
    nl: 'Automatische uitrol naar productie op p1-meter.sendlab.nl.',
  },
  {
    version: '0.1.0',
    date: '2026-11-09',
    en: 'First release: an installable app with EMON ID entry and a live dashboard for electricity and gas.',
    nl: 'Eerste versie: een installeerbare app met invoer van het EMON ID en een live dashboard voor stroom en gas.',
  },
];

const RELEASES_URL = 'https://github.com/AvansETI/p1-meter-app/releases';

/** Git tag of a release: the 0.x releases carry a `v`, the calendar versions (2026.12.21) do not. */
const tagOf = (version: string) => (version.startsWith('0.') ? `v${version}` : version);

/** CHANGELOG.md (Keep a Changelog, newest first), as `pnpm changelog` writes it. */
export function renderChangelog(releases: Release[]): string {
  const entries = releases.map((r) => `## [${r.version}] - ${r.date}\n\n${r.en}\n`);
  const links = releases.map((r) => `[${r.version}]: ${RELEASES_URL}/tag/${tagOf(r.version)}`);
  return [
    '# Changelog',
    '',
    'All versions, newest first, with a one-sentence summary. The full notes are on the',
    `[GitHub releases](${RELEASES_URL}) page. Generated from \`apps/web/src/releases/releases.ts\``,
    'by `pnpm changelog`; do not edit by hand.',
    '',
    ...entries,
    ...links,
    '',
  ].join('\n');
}
