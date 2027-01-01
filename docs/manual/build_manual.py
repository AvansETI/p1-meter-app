"""Builds the app manual (Dutch and English PDFs) for the Energy meter app.

Usage:  python3 docs/manual/build_manual.py [output_dir]     (default: this directory; needs headless Chromium)

The style (CSS, font, logo, boxes, phone drawings) is a copy of the one of the meter kit manuals in
AvansETI/p1-meter-v3; the assets are in assets/. Every change a user can see in the app updates this file.
"""

import base64
import glob
import os
import subprocess
import sys
import tempfile

LANG = "nl"

def t(nl, en):
    return nl if LANG == "nl" else en


# ------------------------------------------------------------------ SVG helpers
def svg(w, h, body, width="100%"):
    return f'<svg viewBox="0 0 {w} {h}" style="width:{width};height:auto" font-family="DejaVu Sans, sans-serif">{body}</svg>'


def R(x, y, w, h, fill, stroke="none", sw=1, rx=0, extra=""):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {extra}/>'


def C(x, y, r, fill, stroke="none", sw=1):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'


def L(x1, y1, x2, y2, stroke="#222", sw=1, extra=""):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{sw}" {extra}/>'


def P(d, fill="none", stroke="#222", sw=1, extra=""):
    return (
        f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {extra}/>'
    )


def T(x, y, s, size=14, fill="#1c1c1c", anchor="middle", bold=False, extra=""):
    w = "bold" if bold else "normal"
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{w}" {extra}>{s}</text>'


def arrow(x1, y1, x2, y2, color="#d9480f", sw=3):
    a = math.atan2(y2 - y1, x2 - x1)
    pts = " ".join(
        f"{x2 - 11 * math.cos(a + d):.1f},{y2 - 11 * math.sin(a + d):.1f}"
        for d in (-0.45, 0.45)
    )
    return (
        L(x1, y1, x2 - 6 * math.cos(a), y2 - 6 * math.sin(a), color, sw)
        + f'<polygon points="{x2},{y2} {pts}" fill="{color}"/>'
    )


METAL = "#b9c0c8"
BODY = "#23262b"
BANDS = {
    "orange": "#f08c00",
    "black": "#111",
    "silver": "#c9ced6",
    "brown": "#7a4a21",
    "green": "#2b8a3e",
    "blue": "#1c63d6",
    "red": "#d62828",
}


# ------------------------------------------------------------------ component drawings (local units)
def phone(x, title, rows):
    s = (
        R(x, 5, 180, 330, "#222", rx=24)
        + R(x + 8, 25, 164, 290, "#fff", rx=8)
        + R(x + 8, 25, 164, 34, "#293d66")
        + T(x + 90, 47, title, 12, "#fff", bold=True)
    )
    y = 70
    for kind, text in rows:
        if kind == "btn":
            s += R(x + 20, y, 140, 28, "#d9480f", rx=6) + T(
                x + 90, y + 19, text, 12, "#fff", bold=True
            )
        elif kind == "in":
            s += R(x + 20, y, 140, 28, "#f1f3f5", "#adb5bd", 1, 5) + T(
                x + 27, y + 19, text, 11, "#555", "start"
            )
        elif kind == "big":
            s += T(x + 90, y + 24, text, 24, "#2b8a3e", bold=True)
        elif kind == "bars":
            s += "".join(
                R(x + 22 + 17 * i, y + 80 - h, 12, h, "#1c63d6")
                for i, h in enumerate((25, 40, 30, 62, 75, 48, 35, 55))
            )
            y += 55
        else:
            s += T(x + 90, y + 18, text, 11)
        y += 38
    return s


def fig_app():
    s = phone(
        0,
        t("Energiemeter", "Energy meter"),
        [
            ("txt", "EMON ID"),
            ("in", "A1B2C3-D4E5F6"),
            ("in", t("Naam: Thuis", "Name: Home")),
            ("btn", t("Starten", "Start")),
        ],
    )
    s += phone(
        230,
        "Live",
        [
            ("txt", t("Van het net", "From the grid")),
            ("big", "412 W"),
            ("txt", t("Afgelopen 24 uur", "Last 24 hours")),
            ("bars", ""),
        ],
    )
    s += phone(
        460,
        t("Historie", "History"),
        [
            ("txt", t("Dag · Week · Maand · Jaar", "Day · Week · Month · Year")),
            ("bars", ""),
            ("txt", t("Afname 6,2 kWh", "Import 6.2 kWh")),
        ],
    )
    return svg(640, 340, s)




# ------------------------------------------------------------------ text helpers
def h1(s):
    return f'<h2 class="chapter">{s}</h2>'


def box(kind, s):
    return f'<div class="box {kind}">{s}</div>'


def ul(items):
    return "<ul>" + "".join(f"<li>{i}</li>" for i in items) + "</ul>"


def table(head, rows):
    return (
        "<table><tr>"
        + "".join(f"<th>{h}</th>" for h in head)
        + "</tr>"
        + "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows)
        + "</table>"
    )



MANUALS = ("energiemeter-app-handleiding-nl", "energy-meter-app-manual-en")


def title():
    return t("Handleiding app Energiemeter", "Energy meter app manual")


def asset(path, mime):
    """A file of the web flasher site (logo, font, photo) as a data URI, so both look the same."""
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", os.path.basename(path)), "rb") as f:
        return f"data:{mime};base64," + base64.b64encode(f.read()).decode()



def cover():
    sub = t("Live en historische stroom- en gasgegevens van je P1-Smartmeter", "Live and historical electricity and gas data from your P1 Smart Meter")
    return (
        f'<div class="topbar">github.com/AvansETI/p1-meter-v3</div>'
        f'<div class="brand"><img src="{asset("brand/mnext-logo.svg", "image/svg+xml")}" alt="MNEXT"></div>'
        f'<div class="hero" style="background-image:url({asset("brand/hero.jpg", "image/jpeg")})"></div>'
        f'<div class="band"><h1>{title()}</h1><p>{sub}</p></div>'
    )


def closing():
    return (
        '<div class="closing"><div class="cols">'
        f'<img class="logo" src="{asset("brand/mnext-logo.svg", "image/svg+xml")}" alt="MNEXT">'
        f'<div><b>{t("Bezoekadres Breda", "Visiting address Breda")}</b><br>Lovensdijkstraat 63<br>4818 AJ Breda</div>'
        f'<div><b>{t("Bezoekadres Middelburg", "Visiting address Middelburg")}</b><br>Het Groene Woud 1-3<br>4331 NB Middelburg</div>'
        f'<div><b>Contact</b><br>+31885258174<br>info@mnext.nl<br>www.mnext.nl</div></div>'
        f'<div class="powered"><span>Copyright © 2026 MNEXT</span><span>Powered by</span>'
        f'<img src="{asset("brand/avans-wit.png", "image/png")}" alt="Avans Hogeschool">'
        f'<img src="{asset("brand/hz-wit.png", "image/png")}" alt="HZ University of Applied Sciences"></div>'
        f'<p class="small">{t("Foto: chuttersnap op Unsplash. Lettertype: Nunito (SIL Open Font License 1.1).", "Photo: chuttersnap on Unsplash. Font: Nunito (SIL Open Font License 1.1).")}</p></div>'
    )



# Keep this chapter in step with the app: every change a user can see belongs here (see CLAUDE.md).
def ch_app(o, n):
    def h3(nl, en):
        o.append(f"<h3>{t(nl, en)}</h3>")

    def p(nl, en):
        o.append(f"<p>{t(nl, en)}</p>")

    def items(nl, en):
        o.append(ul(t(nl, en)))

    o.append(h1(t("De app", "The app")))
    p(
        "De app <b>Energiemeter</b> is een <i>progressive web app</i>: een website die je als app kunt installeren. Geen appwinkel en geen account. Je ziet er je stroom (afname en teruglevering) en, als je meter dat doorgeeft, je gas.",
        "The <b>Energy meter</b> app is a <i>progressive web app</i>: a website that you can install as an app. No app store and no account. It shows your electricity (import and feed-in) and, if your meter reports it, your gas.",
    )

    h3("Openen en je meter koppelen", "Opening it and linking your meter")
    o.append(
        "<ol>"
        + "".join(
            f"<li>{i}</li>"
            for i in t(
                [
                    "Ga naar <b>https://p1-meter.sendlab.nl</b>.",
                    "Typ bij <b>EMON ID</b> de 12 tekens (hoofdletters en streepjes maken niet uit) of plak de hele ID.",
                    "Geef eventueel een naam, bijvoorbeeld ‘Thuis’, en tik <b>Starten</b>.",
                    "‘Geen gegevens gevonden’? Een nieuwe kit heeft even nodig: wacht een paar minuten en probeer opnieuw. Na te veel foute pogingen moet je een uur wachten.",
                    "‘Je kit is gevonden, maar stuurt nog geen meterdata’? De kit is verbonden, maar krijgt niets van de meter. Controleer of de RJ12-kabel in de P1-poort zit en of de poort van de meter aan staat. Dit telt niet mee als foute poging.",
                ],
                [
                    "Go to <b>https://p1-meter.sendlab.nl</b>.",
                    "Under <b>EMON ID</b>, type the 12 characters (case and dashes do not matter) or paste the whole ID.",
                    "Optionally give a name, for example ‘Home’, and tap <b>Start</b>.",
                    "‘No data found’? A new kit needs a moment: wait a few minutes and try again. After too many wrong attempts you have to wait an hour.",
                    "‘Your kit was found, but it sends no meter data yet’? The kit is connected but receives nothing from the meter. Check that the RJ12 cable is in the P1 port and that the port of the meter is switched on. This does not count as a wrong attempt.",
                ],
            )
        )
        + "</ol>"
    )
    o.append(
        box(
            "warn",
            t(
                "<b>Je EMON ID is je sleutel.</b> Er is geen wachtwoord: wie het EMON ID kent, kan je verbruik zien en je naam, tarieven en instellingen lezen en wijzigen. Deel het niet en zet niets gevoeligs in de naam.",
                "<b>Your EMON ID is your key.</b> There is no password: whoever knows the EMON ID can see your usage and read and change your name, tariffs and settings. Do not share it and put nothing sensitive in the name.",
            ),
        )
    )
    o.append(
        fig_app()
        + f'<div class="cap center">{t("Schematische weergave; de echte schermen kunnen er iets anders uitzien.", "Schematic view; the real screens may look slightly different.")}</div>'
    )

    h3("Als app installeren", "Installing as an app")
    o.append(
        table(
            t(["Apparaat", "Zo doe je het"], ["Device", "How"]),
            [
                ["iPhone / iPad", t("Tik op <b>Deel</b> → <b>Zet op beginscherm</b> → <b>Voeg toe</b>.", "Tap <b>Share</b> → <b>Add to Home Screen</b> → <b>Add</b>.")],
                ["Android", t("Tik op <b>Installeren</b> in de melding, of menu ⋮ → <b>App installeren</b>.", "Tap <b>Install</b> in the banner, or menu ⋮ → <b>Install app</b>.")],
                [t("Computer (Chrome/Edge)", "Computer (Chrome/Edge)"), t("Het installatie-icoon rechts in de adresbalk.", "The install icon at the right of the address bar.")],
                ["Mac (Safari)", t("<b>Archief</b> → <b>Voeg toe aan Dock</b>.", "<b>File</b> → <b>Add to Dock</b>.")],
            ],
        )
    )
    p(
        "Later installeren kan via <b>Instellingen → App → App installeren</b>. De app werkt zichzelf bij; na een update zie je ‘Bijgewerkt naar versie …’.",
        "You can also install later with <b>Settings → App → Install app</b>. The app updates itself; after an update you see ‘Updated to version …’.",
    )

    h3("De weg in de app", "Finding your way")
    p(
        "Op een telefoon staan onderaan <b>Live</b>, <b>Historie</b>, <b>Analyse</b> en <b>Instellingen</b>. Op een breed scherm staat het menu links, met ook <b>Loggings</b> en <b>Over</b>.",
        "On a phone, <b>Live</b>, <b>History</b>, <b>Analyse</b> and <b>Settings</b> are at the bottom. On a wide screen the menu is on the left, with <b>Logs</b> and <b>About</b> as well.",
    )

    h3("Live", "Live")
    items(
        [
            "Wat je nu <b>van het net</b> haalt of <b>terug aan het net</b> levert. ‘Live’ betekent: de laatste meting is jonger dan 5 minuten. Anders staat er ‘geen recente data’ met het tijdstip.",
            "De totalen van de dag (afname, teruglevering, netto, gas), de grafiek van het vermogen over de laatste 24 uur en het gas per uur. De meter geeft de gasstand één keer per uur door, dus gas verschijnt ongeveer een uur later.",
            "Met ingevulde tarieven: de <b>kosten van vandaag</b>.",
            "Met ingevulde tarieven staan in de grafieken ook de <b>prijzen</b>, als gele lijnen met rechts een as in euro’s: gestreept de afnameprijs per kWh, gestippeld de terugleverprijs, en bij het gas de prijs per m³. Dit zijn de prijzen van je eigen contract, met belastingen en zonder vaste kosten. Tot en met 2026 (salderen) ligt de terugleverprijs bij een enkel of dubbel tarief dicht bij de afnameprijs.",
            "<b>Terugkijken per dag:</b> de knoppen vorige/volgende dag, de datumkiezer of swipen. Je ziet dan ook de piek van afname en teruglevering en het gemiddelde vermogen. <b>Nu</b> brengt je terug.",
            "Houd in een grafiek je vinger of muis op een punt om de waarde te zien. Dat werkt in alle grafieken.",
        ],
        [
            "What you draw <b>from the grid</b> or send <b>back to the grid</b> right now. ‘Live’ means the latest reading is less than 5 minutes old. Otherwise it says ‘no recent data’ with the time.",
            "The totals of the day (import, export, net, gas), the graph of the power over the last 24 hours and the gas per hour. The meter reports the gas reading once an hour, so gas shows up about an hour later.",
            "With your tariffs filled in: the <b>costs today</b>.",
            "With your tariffs filled in the graphs also show the <b>prices</b>, as yellow lines with an axis in euros on the right: dashed for the purchase price per kWh, dotted for the feed-in price, and in the gas graph the price per m³. These are the prices of your own contract, including taxes and without fixed costs. Up to 2026 (net metering) the feed-in price of a single or double tariff is close to the purchase price.",
            "<b>Looking back per day:</b> the previous/next day buttons, the date picker or a swipe. You then also see the peak import and export and the average power. <b>Now</b> takes you back.",
            "Hold your finger or mouse on a point in a graph to see its value. This works in all graphs.",
        ],
    )

    h3("Historie", "History")
    items(
        [
            "Kies <b>Dag</b>, <b>Week</b>, <b>Maand</b> of <b>Jaar</b>. Blader met de pijlen, kies een datum of swipe over de grafiek; tik op een staaf om in te zoomen.",
            "Afname, teruglevering, netto en gas, met het verschil met de vorige periode.",
            "Met tarieven staan er naast de staven gele <b>bedragstaven</b>, met rechts een as in euro’s: boven de nullijn wat je voor je afname betaalde, eronder (lichter) wat je voor je teruglevering kreeg, en bij het gas de gaskosten. Het bedrag volgt je verbruik: elk kwartier telt mee tegen de prijs van dat moment, zonder vaste kosten en heffingskorting. De gele stippellijn is het netto bedrag (betaald min ontvangen). Een negatief bedrag wijst de andere kant op; bij teruglevering als open kader. Houd je vinger of muis op een staaf voor het bedrag en het tarief.",
            "Met tarieven ook de kosten, uitgesplitst onder <b>Details</b>, met een verwachting voor deze maand of dit jaar.",
            "<b>Geschat</b> betekent dat er meterdata ontbreekt en het verbruik over die periode is verdeeld; <b>onvolledig</b> dat niet alles bekend is.",
        ],
        [
            "Choose <b>Day</b>, <b>Week</b>, <b>Month</b> or <b>Year</b>. Browse with the arrows, pick a date or swipe over the graph; tap a bar to zoom in.",
            "Import, export, net and gas, with the difference from the previous period.",
            "With tariffs there are yellow <b>amount bars</b> next to the bars, with an axis in euros on the right: above the zero line what you paid for import, below it (lighter) what you earned by feed-in, and in the gas graph the gas cost. The amount follows your use: every quarter hour counts at its own price, without fixed costs and tax reduction. The yellow dashed line is the net amount (paid minus earned). A negative amount points the other way; for feed-in as an open box. Hold your finger or mouse on a bar to see the amount and the tariff.",
            "With tariffs also the costs, broken down under <b>Details</b>, with an expected amount for this month or year.",
            "<b>Estimated</b> means meter data is missing and the use is spread over that period; <b>incomplete</b> means not everything is known.",
        ],
    )

    h3("Tarieven en kosten", "Tariffs and costs")
    p("Ga naar <b>Instellingen → Tarieven</b>.", "Go to <b>Settings → Tariffs</b>.")
    items(
        [
            "Vul de tarieven van je contract in: stroom enkel, dubbel of dynamisch; gas vast of dynamisch; en de vaste kosten. De velden volgen je factuur en jaarafrekening.",
            "Met <b>Presets</b> kies je je leverancier en netbeheerder. Controleer de bedragen altijd met je eigen contract.",
            "Verandert je tarief, voeg dan een <b>periode</b> toe vanaf de ingangsdatum.",
            "Met <b>Vergelijken met</b> voeg je een tweede contract toe, bijvoorbeeld dynamisch, en zie je wat je daarmee had betaald.",
            "Onder <b>Eerdere versies</b> zet je oude tarieven terug of verwijder je ze.",
        ],
        [
            "Enter the tariffs of your contract: electricity single, double or dynamic; gas fixed or dynamic; and the fixed costs. The fields follow your invoice and annual statement.",
            "With <b>Presets</b> you pick your supplier and grid operator. Always check the amounts against your own contract.",
            "When your tariff changes, add a <b>period</b> from the start date.",
            "With <b>Compare with</b> you add a second contract, for example a dynamic one, and see what you would have paid with it.",
            "Under <b>Earlier versions</b> you restore or delete old tariffs.",
        ],
    )

    h3("Analyse", "Analyse")
    p(
        "Onder <b>Analyse</b> staan de onderdelen hieronder. Niet nodig? Zet <b>Instellingen → Analyse tonen</b> uit. De uitkomsten zijn berekeningen en schattingen op je eigen meetgegevens; hoe langer de kit meet, hoe meer je ziet.",
        "<b>Analyse</b> holds the parts below. Do not need it? Turn off <b>Settings → Show Analyse</b>. The results are calculations and estimates based on your own readings; the longer the kit measures, the more you see.",
    )
    o.append("<h4>" + t("Energieprofiel huishouden", "Household energy profile") + "</h4>")
    items(
        [
            "Woningtype, woonoppervlak, bouwjaar, bewoners, verwarming en warm water, en de eerste twee cijfers van je postcode (of zelf een weerstation).",
            "Blokken voor zonnepanelen, elektrische auto en thuisbatterij; zet alleen aan wat je hebt.",
            "Profiel en details worden per EMON op de server bewaard, niet gekoppeld aan een persoon. Elk apparaat dat dezelfde EMON gebruikt ziet dus dezelfde gegevens. Wijzigen kan alleen met verbinding; lukt het opslaan niet, dan meldt de app dat en blijft de oude waarde staan.",
            "<b>Woningprofiel anoniem delen</b> is nodig om jezelf met vergelijkbare woningen te vergelijken. Alleen het profiel, zonder details, wordt dan onder een anonieme code gedeeld. Uitzetten verwijdert het gedeelde profiel.",
        ],
        [
            "Home type, floor area, construction year, residents, heating and hot water, and the first two digits of your postcode (or a weather station of your choice).",
            "Blocks for solar panels, electric car and home battery; switch on only what you have.",
            "Profile and details are stored per EMON on the server and are not tied to a person, so every device that uses the same EMON sees the same data. You can only change them with a connection; if saving fails, the app says so and keeps the old value.",
            "<b>Share home profile anonymously</b> is needed to compare yourself with similar homes. Only the profile, without details, is then shared under an anonymous code. Switching it off removes the shared profile.",
        ],
    )
    o.append("<h4>" + t("Elektriciteit", "Electricity") + "</h4>")
    items(
        [
            "Basisverbruik (sluipverbruik ’s nachts), dagprofiel voor werkdag, weekend en feestdag, verloop per maand met verwachting.",
            "Terugleveren en geschat eigen verbruik, pieken en uren boven een zelfgekozen vermogen, en de kosten per uur (met tarieven).",
            "Vergelijking met CBS-cijfers en andere huishoudens met een meterkit (vanaf 300 meetdagen en 500 kWh afname).",
        ],
        [
            "Base load (standby use at night), day profile for weekday, weekend and holiday, trend per month with a forecast.",
            "Feed-in and estimated self-consumption, peaks and hours above a power you choose, and the costs per hour (with tariffs).",
            "Comparison with CBS figures and other households with a meter kit (from 300 measured days and 500 kWh of import).",
        ],
    )
    o.append("<h4>" + t("Thuisbatterij", "Home battery") + "</h4>")
    items(
        [
            "Simuleert een batterij op je eigen gegevens: vul capaciteit, prijs, vermogen en rendement in (de i-knop legt elk veld uit).",
            "Vier strategieën (zelfverbruik, handelen, goedkoop inkopen, prijsbewust), met en zonder salderen; opbrengst en terugverdientijd met uitleg, per maand, per jaar en per capaciteit.",
            "Voor een terugverdientijd zijn minstens 300 dagen met verbruik en prijzen nodig.",
            "Dagen zonder ingevuld tarief, zonder verbruik of (alleen bij een dynamisch tarief) zonder marktprijs tellen niet mee. Onder <b>dagen weggelaten</b> staat per periode waarom. Marktprijzen zijn er vanaf augustus 2023; met een vast tarief en tarieven vanaf je eerste meetdag telt de hele geschiedenis mee.",
        ],
        [
            "Simulates a battery on your own data: enter capacity, price, power and efficiency (the i button explains each field).",
            "Four strategies (self-consumption, trading, cheap buying, price-aware), with and without net metering; yield and payback with an explanation, per month, per year and per capacity.",
            "A payback time needs at least 300 days with usage and prices.",
            "Days without a tariff entered, without usage or (for a dynamic tariff only) without a market price do not count. <b>Days left out</b> lists the reason per period. Market prices exist from August 2023; with a fixed tariff and tariffs from your first day of data the whole history counts.",
        ],
    )
    o.append("<h4>" + t("Zonnepanelen", "Solar panels") + "</h4>")
    items(
        [
            "Simuleert geplande panelen: aantal, vermogen, richting, hellingshoek, schaduw en prijs, eventueel met een batterij.",
            "Rekent met de gemeten zonnestraling van een KNMI-station of een standaardprofiel en toont opwek, eigen verbruik, teruglevering, opbrengst en terugverdientijd.",
            "Dezelfde regels voor weggelaten dagen als bij de thuisbatterij: vul tarieven in vanaf je eerste meetdag om ook de eerdere jaren te zien.",
        ],
        [
            "Simulates planned panels: number, power, direction, tilt, shading and price, optionally with a battery.",
            "Uses the measured solar radiation of a KNMI station or a standard profile and shows production, self-consumption, feed-in, yield and payback.",
            "The same rules for left-out days as for the home battery: enter tariffs from your first day of data to see the earlier years too.",
        ],
    )
    o.append("<h4>" + t("Gas (alleen met gas)", "Gas (only with gas)") + "</h4>")
    items(
        [
            "Verbruik vergeleken met het weer: stooklijn, verbruik per graaddag, basisverbruik, prognose van het jaarverbruik en verbruik over de dag.",
            "Jaren per kalenderjaar, contractjaar of stookjaar; met je verwachte jaarverbruik een prognose van de eindafrekening.",
            "Vergelijking met CBS-cijfers en vergelijkbare woningen. Bij stadsverwarming of een volledige warmtepomp is er geen gasvergelijking.",
        ],
        [
            "Use compared with the weather: heating line, use per degree day, base load, forecast of the annual use and use over the day.",
            "Years by calendar year, contract year or heating season; with your expected annual use a forecast of the settlement.",
            "Comparison with CBS figures and similar homes. With district heating or a full heat pump there is no gas comparison.",
        ],
    )

    h3("Loggings", "Logs")
    p(
        "Voor kits die een logboek sturen: de meldingen van je kit, te filteren op niveau en periode (maximaal 30 dagen), live bijgewerkt. Op een telefoon open je ze via <b>Instellingen</b>. Handig als er iets niet werkt.",
        "For kits that send an event log: the messages of your kit, filtered by level and period (at most 30 days), updating live. On a phone you open them from <b>Settings</b>. Useful when something does not work.",
    )

    h3("Instellingen", "Settings")
    o.append(
        table(
            t(["Onderdeel", "Wat je er doet"], ["Section", "What you do there"]),
            [
                [t("<b>Meter</b>", "<b>Meter</b>"), t("Je EMON ID, de versie van je kit en de naam van je meter; <b>Verwijderen</b> wist het van dit apparaat.", "Your EMON ID, the version of your kit and the name of your meter; <b>Remove</b> clears it from this device.")],
                [t("<b>Mijn EMON’s</b>", "<b>My EMONs</b>"), t("Met <b>EMON toevoegen</b> voeg je tot 10 meters toe; wissel, hernoem of verwijder ze. Op een breed scherm wissel je ook bovenin.", "With <b>Add EMON</b> you add up to 10 meters; switch, rename or remove them. On a wide screen you can also switch at the top.")],
                [t("<b>Meterinformatie</b>", "<b>Meter information</b>"), t("Wat je meter meet en wanneer de laatste meting binnenkwam.", "What your meter measures and when the last reading arrived.")],
                [t("<b>Kosten</b> en <b>Analyse</b>", "<b>Costs</b> and <b>Analyse</b>"), t("Tarieven invullen; Analyse aan- of uitzetten.", "Enter tariffs; switch Analyse on or off.")],
                [t("<b>Weergave</b>", "<b>Display</b>"), t("Thema (systeem, licht, donker), taal (systeem, Nederlands, Engels) en feestversiering.", "Theme (system, light, dark), language (system, Dutch, English) and holiday decorations.")],
                [t("<b>Over</b>", "<b>About</b>"), t("Versie, <b>Wat is er nieuw</b>, informatie over de meterkit, licenties en het aantal actieve gebruikers en kits.", "Version, <b>Release notes</b>, information about the meter kit, licences and the number of active users and kits.")],
            ],
        )
    )
    p(
        "Rond feestdagen en bijzondere dagen staat er versiering in de titelbalk; tik erop voor uitleg.",
        "Around holidays and special days there are decorations in the title bar; tap them for an explanation.",
    )
    p(
        "Naam, tarieven en instellingen van een meter staan op de server en gelden op al je apparaten. Thema, taal en je lijst met EMON’s blijven op het apparaat zelf.",
        "The name, tariffs and settings of a meter are stored on the server and apply on all your devices. Theme, language and your list of EMONs stay on the device itself.",
    )




def body():
    o = [cover()]
    o.append(
        box(
            "info",
            t(
                "<b>Nodig:</b> een gebouwde en ingestelde kit die meetwaarden verstuurt (zie de <b>Bouwhandleiding</b> en de <b>Installatiehandleiding</b> van de P1-Smartmeter), het EMON ID van je kit en een telefoon, tablet of computer met een moderne browser.",
                "<b>You need:</b> a built and configured kit that sends readings (see the <b>Build manual</b> and the <b>Installation manual</b> of the P1 Smart Meter), the EMON ID of your kit and a phone, tablet or computer with a modern browser.",
            ),
        )
    )
    ch_app(o, iter(()))
    o.append(closing())
    return "".join(o)


CSS = """
@font-face { font-family: "Nunito"; src: url(FONT) format("woff2"); font-weight: 200 1000; }
@page { size: A4; margin: 15mm 14mm; @bottom-left { content: "MNEXT · TITLE"; font: 8pt 'Nunito', sans-serif; color: #047563; } @bottom-right { content: counter(page); font: 8pt 'Nunito', sans-serif; color: #293d66; } }
body { font-family: 'Nunito', 'DejaVu Sans', sans-serif; font-size: 10.5pt; line-height: 1.45; color: #222c3b; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.topbar { background: #222c3b; color: #fff; font-size: 9pt; padding: 5px 12px; }
.brand { padding: 5mm 0 4mm; } .brand img { height: 19mm; display: block; }
.hero { height: 36mm; background: #293d66 center / cover no-repeat; }
.band { background: #047563; color: #fff; padding: 7mm 8mm 8mm; margin-bottom: 5mm; }
.band h1 { font-size: 27pt; font-weight: 300; line-height: 1.15; margin: 0 0 3mm; } .band p { font-size: 13pt; font-weight: 300; margin: 0; }
.small { font-size: 8.5pt; }
h2.chapter { page-break-before: always; font-size: 19pt; font-weight: 300; color: #fff; background: #047563; padding: 7px 14px; margin: 0 0 4mm; }
h3 { font-size: 13pt; font-weight: 700; color: #293d66; margin: 13px 0 5px; page-break-after: avoid; }
a { color: #047563; }
svg { display: block; margin: 6px auto; page-break-inside: avoid; }
ul, ol { padding-left: 20px; } li { margin-bottom: 4px; page-break-inside: avoid; }
.toc { font-size: 12pt; color: #293d66; columns: 2; } .toc li::marker { color: #047563; font-weight: 700; }
.box { border-radius: 10px; padding: 8px 13px; margin: 8px 0; page-break-inside: avoid; }
.info { background: #eff3f2; border-left: 5px solid #1cab7d; } .warn { background: #fff3cd; color: #5c4400; border-left: 5px solid #e0a800; }
.grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
.card { border: 1px solid #d5dedb; border-radius: 8px; padding: 5px 9px 8px; font-size: 9pt; page-break-inside: avoid; }
.card svg { height: 76px !important; margin: 0 auto 3px; }
.four { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; page-break-inside: avoid; font-size: 9.5pt; } .four svg { width: 70% !important; }
.step { page-break-inside: avoid; border-bottom: 1px solid #d5dedb; margin-bottom: 8px; }
.check { margin: 4px 0 10px; }
.scr { display: grid; grid-template-columns: 56mm 1fr; gap: 5mm; align-items: start; margin: 8px 0; page-break-inside: avoid; font-size: 9.3pt; }
.scr img { width: 100%; border: 1px solid #d5dedb; border-radius: 8px; }
.scr p { margin: 0 0 6px; } h4 { margin: 0 0 3px; font-size: 11pt; color: #047563; }
dl { margin: 0 0 8px; } dt { font-weight: 700; color: #293d66; } dd { margin: 0 0 4px; }
table { border-collapse: collapse; width: 100%; margin: 6px 0; font-size: 9.5pt; page-break-inside: avoid; }
th { background: #eff3f2; color: #293d66; text-align: left; } th, td { border: 1px solid #d5dedb; padding: 4px 7px; vertical-align: top; }
.dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%; border: 1px solid #888; margin-right: 6px; }
.cap { font-size: 8.6pt; color: #555; } .center { text-align: center; }
.write { font-size: 14pt; border: 2px dashed #047563; border-radius: 10px; padding: 10px; text-align: center; margin: 8px 0; page-break-inside: avoid; }
code { white-space: nowrap; font-family: 'DejaVu Sans Mono', monospace; font-size: 8.8pt; background: #eff3f2; }
.closing { border-top: 1px solid #d5dedb; margin-top: 8mm; padding-top: 5mm; font-size: 9pt; color: #293d66; page-break-inside: avoid; }
.closing .cols { display: grid; grid-template-columns: 26mm 1fr 1fr 1fr; gap: 4mm; } .closing .logo { width: 24mm; }
.powered { display: flex; align-items: center; gap: 6mm; border-top: 1px solid #d5dedb; margin-top: 4mm; padding-top: 4mm; }
.powered img { height: 9mm; filter: invert(1); opacity: .7; }
"""


def chrome():
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    found = sorted(
        glob.glob(
            os.path.expanduser(
                "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell"
            )
        )
    )
    if not found:
        raise SystemExit("no headless Chromium found; set CHROME")
    return found[-1]


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    out_dir = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else here)
    font = asset("fonts/nunito-latin.woff2", "font/woff2")
    with tempfile.TemporaryDirectory() as tmp:
        for LANG, name in zip(("nl", "en"), MANUALS):
            src = os.path.join(tmp, name + ".html")
            css = CSS.replace("FONT", font).replace("TITLE", title())
            with open(src, "w", encoding="utf-8") as f:
                f.write(
                    f'<!doctype html><html lang="{LANG}"><head><meta charset="utf-8"><title>{title()}</title><style>{css}</style></head><body>{body()}</body></html>'
                )
            out = os.path.join(out_dir, name + ".pdf")
            subprocess.run(
                [chrome(), "--no-sandbox", "--no-pdf-header-footer", f"--print-to-pdf={out}", f"file://{src}"],
                check=True,
                capture_output=True,
            )
            print("wrote", out)
