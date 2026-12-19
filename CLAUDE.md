# DYBDAL – brief til Claude Code

## Hvem jeg er
- Tømrer med svennebrev, studerer BIM-konstruksjon på fagskole.
- Jeg har ADHD og dysleksi. Skriv kort, enkelt og i punktlister når du forklarer noe til meg.
- Jeg er ikke utvikler. Forklar hva du gjør i én–to setninger før du gjør det.

## Idéen
Prosjektets modell og plan går inn. Hver person får bare sine egne oppgaver, én om gangen, på et språk de forstår.

Versjon 1 er **bare for tømreren**.

## Tre prinsipper (gjelder alt du lager)
1. **Én ting om gangen.** Det første brukeren ser, er neste oppgave.
2. **Byggeplass-språk.** Ikke «IfcWallStandardCase», men «Yttervegg, 48×198, 9,1 m».
3. **Sporbart.** Hvert tall skal kunne klikkes for å vise hvor det kommer fra i IFC-en (entitet, GlobalId, egenskap).

## Versjon 1 – omfang

### Skal være med
1. **Last inn IFC:** dra og slipp en .ifc-fil.
2. **Les vegger:** hent alle vegger med type, lengde, høyde og tykkelse.
3. **Vegglisten:** vis veggene på byggeplass-språk.
4. **Enkel fremdrift:** jeg setter ukenummer på hver vegg for hånd.
5. **Tømrervisning:** viser én vegg om gangen, sortert etter uke.
   - Stort kort med: navn, lengde, dimensjon, anslått antall stendere og c/c.
   - Knapp: **«Ferdig – neste»**.
   - Øverst: **«Her slapp du sist»**.
6. **Lagring:** alt lagres automatisk i nettleseren (localStorage, med try/catch).

### Skal IKKE være med nå
- Innlogging, brukere eller roller
- Kalkyle og priser
- Avvik, BCF, Solibri-import
- Flere fag (elektro, rør osv.)
- Dokumentopplasting eller AI-funksjoner

Spør meg før du legger til noe som ikke står på «skal være med»-lista.

## Teknisk
- Enkel nettapp som kjører lokalt i nettleseren.
- Les IFC med **web-ifc** (That Open Company).
- 3D-visning er **valgfritt** i versjon 1. Lag den bare hvis resten virker. Bruk da Three.js / That Open Components.
- Hold koden enkel. Få filer. Ingen tunge rammeverk uten grunn.

## Kjente problemer i mine IFC-filer
Testfilene er mine egne Revit 2027-eksporter (ARK og RIB) av en leilighet.
- **Enheter:** lengder er i **cm**. Les enheten fra IfcUnitAssignment, ikke anta mm.
- **ARK-modellen** har **hvert veggsjikt som egen vegg.** Appen må tåle dette. Foreslå hvordan sjikt kan grupperes til én tømrervegg.
- **RIB-modellen** har **stendere som IfcColumn**, ikke IfcMember. Tell dem som stendere når de står i en vegg.
- Når appen anslår antall stendere ut fra lengde og c/c, skal det merkes **«ca.»**.

## Byggeplass-språk – eksempler
| IFC | Vis som |
|---|---|
| IfcWall, IsExternal = true | Yttervegg |
| IfcWall, IsExternal = false | Innervegg |
| Lengde 910 cm | 9,1 m |
| Stender 48×198, c/c 600 | 48×198, c/c 600 |

Hvis en verdi mangler i IFC-en: skriv **«Mangler i modellen»**. Ikke gjett.

## Slik vil jeg jobbe
1. Start med å foreslå **mappestruktur og en plan i 3–4 steg.** Vent på mitt ja.
2. Ta **ett steg om gangen.** Si hva jeg skal teste etter hvert steg.
3. Når noe feiler: forklar årsaken kort, og foreslå én løsning.

## Ferdig når
- Jeg kan dra inn min egen IFC og se veggene på byggeplass-språk.
- Jeg kan sette uke på veggene.
- Tømrervisningen viser én vegg om gangen og husker hvor jeg slapp.
- Jeg kan klikke på et tall og se hvor det kommer fra.

## Beslutninger underveis
- **Eget repo** for DYBDAL (ikke inni rehab-app).
- **c/c = 600** som standard når c/c mangler i modellen. Kan endres, og vises merket «antatt».
- Testfila `tests/fixtures/test-cm.ifc` er **laget for hånd** for testing. Den er ikke en ekte Revit-eksport.
- Appen skal tåle IFC fra **både Revit og Archicad**, og både IFC2x3 og IFC4.
  - Revit (ARK): hvert sjikt kan være egen IfcWall → grupperes etter plassering.
  - Archicad: én IfcWall med sjiktene i IfcMaterialLayerSet → stendersjiktet finnes blant sjiktene.
  - IFC2x3 bruker mengdesettet `BaseQuantities`, IFC4 bruker `Qto_WallBaseQuantities`.
- Dimensjon (48×198) leses bare fra navn (sjikt, type, vegg). Står den ikke der: «Mangler i modellen».
- Testfilene `revit-sjikt-cm.ifc` og `archicad-2x3-mm.ifc` er laget av `tests/fixtures/generator/make-fixtures.py`. De er ikke ekte eksporter.
