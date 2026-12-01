# DocXtractor Lab

[English](README.md) | [Español](README.es.md) | **Deutsch**

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.5-339933?logo=nodedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_modules-F7DF1E?logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-vanilla-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-light%20%2F%20dark-1572B6?logo=css3&logoColor=white)
![PowerShell](https://img.shields.io/badge/PowerShell-5.1-5391FE?logo=powershell&logoColor=white)
![Hyper-V](https://img.shields.io/badge/Hyper--V-PowerShell_Direct-0078D4?logo=windows&logoColor=white)
![SQL Server](https://img.shields.io/badge/SQL_Server-read--only-CC2927)
![ELO](https://img.shields.io/badge/ELO-Indexserver_REST-004B87)
![DocXtractor](https://img.shields.io/badge/ELO_DocXtractor-6.0-004B87)
![Mermaid](https://img.shields.io/badge/Mermaid-11.4.1-FF3670?logo=mermaid&logoColor=white)
![E-invoicing](https://img.shields.io/badge/E--invoicing-CII_%2F_ZUGFeRD--style-6A1B9A)
![LLM](https://img.shields.io/badge/LLM_(optional)-Anthropic%20%7C%20OpenAI%20%7C%20Ollama-555555)
![Tests](https://img.shields.io/badge/tests-node%3Atest-2E7D32)

Lokaler Prüfstand für **ELO DocXtractor 6** und den **ELO Textreader**. Er sendet Rechnungen über dieselben Kanäle wie das echte System, zeigt jeden Schritt und vergleicht das Ergebnis mit dem tatsächlichen Rechnungsinhalt.

> **Nur mit Testsystemen verwenden.** Die App kann in eine VM und in ein ELO-Repository schreiben und die Produktlizenz ersetzen.

## Inhalt

- [Funktionsumfang](#funktionsumfang)
- [Architektur](#architektur)
- [Schnellstart](#schnellstart)
- [Die App Tab für Tab](#die-app-tab-für-tab)
- [Abläufe](#abläufe)
- [Rechnungstypen](#rechnungstypen)
- [Simulator](#simulator)
- [Messergebnisse](#messergebnisse)
- [Konfiguration](#konfiguration)
- [Befehle](#befehle)
- [Sicherheit](#sicherheit)
- [Einschränkungen und offene Punkte](#einschränkungen-und-offene-punkte)
- [Projektaufbau](#projektaufbau)
- [Weitere Dokumentation](#weitere-dokumentation)

## Funktionsumfang

| Bereich | Funktionen |
|---|---|
| Senden | Exchange-Verzeichnis (Standard-XML-Import), ELO-Repository (IX Importer, ELO for DATEV), ELO Textreader |
| Beobachten | Grafischer Ablauf, Zustände der Steuerdatei, `import.xml`, Exchange-Beobachter mit Beispielsicherung |
| Vergleichen | Erkannte Felder und Tabellen, fünf Referenzrechnungen mit Erwartungswerten, Vergleich zwischen Läufen |
| Erzeugen | PDF-, CII-XML- und ZUGFeRD-artige Rechnungen mit aktuellem Datum |
| Verstehen | Ermittlung von Workflows, Masken und Buttons; Dokumentation in drei Sprachen |
| Betreiben | Dienste und Komponenten, hervorgehobene Logs, Lizenzprüfung, SQL-Ansicht nur lesend |
| Simulieren | Ersatz für DocXtractor und Textreader mit regelbasierter oder LLM-Extraktion |

## Architektur

```mermaid
flowchart LR
  subgraph PC["Eigener Rechner"]
    UI["Browser-Oberfläche<br/>reines JS"] -->|"HTTP auf 127.0.0.1"| API["Node.js-Server"]
    API --> PS["PowerShell-Brücke<br/>freigegebene Aktionen"]
    API --> SIM["Eingebauter Simulator"]
  end
  subgraph VM["DocXtractor-Host: Hyper-V-VM oder lokal"]
    EX["Exchange-Verzeichnisse"]
    DX["DocXtractor-Dienste"]
    SQL[("SQL Server")]
    ELO["ELO Indexserver"]
    TR["ELO Textreader"]
  end
  PS -->|"PowerShell Direct"| EX
  PS -->|"Status, Logs, Lizenz"| DX
  PS -->|"nur SELECT"| SQL
  API -->|"REST, Basic Auth"| ELO
  EX --> DX
  DX <--> ELO
  DX <--> SQL
  ELO --> TR
  SIM -.->|"gleiche Protokolle"| API
```

Kein Web-Framework, kein Build-Schritt. Einzige Laufzeitabhängigkeit ist Mermaid für die Diagramme.

## Schnellstart

### Voraussetzungen

- Windows und Node.js ab 22.5.
- Für eine VM: ein Windows-Benutzer als **Hyper-V-Administrator** und ein Konto in der VM.
- Für die ELO- und Textreader-Tabs: Zugriff auf die REST-API des Indexservers.
- Für den Tab Database: ein SQL-Login mit Leserecht.

Erprobt wurde die App mit genau einer VM (DocXtractor 6.0, ELO Indexserver 25). Ein **lokal** installierter DocXtractor wird vom Code unterstützt, wurde aber **nicht getestet**.

### Installieren und starten

1. `npm install`
2. Datei `.env` im Projektordner anlegen (von Git ignoriert). Ohne sie schlägt `npm start` fehl.

```ini
LAB_PORT=5200
# Leave VM_NAME empty to test a DocXtractor installed on this machine.
VM_NAME=
VM_USER=
VM_PASSWORD=
DX_ROOT=C:\DocXtractorII_6

# ELO Indexserver, for the ELO and Textreader tabs.
ELO_IX_URL=http://<vm-ip>:9090/ix-<repository>
ELO_USER=
ELO_PASSWORD=
# Object ID under which the "DocXtractor Lab" folder is created.
ELO_TEST_PARENT_ID=1

# SQL Server as seen from the DocXtractor host.
DB_SERVER=
DB_USER=
DB_PASSWORD=
```

3. `npm start`, dann `http://127.0.0.1:5200` öffnen.

**Kein DocXtractor vorhanden?** Mit leerer `.env` starten, Tab **Simulator** öffnen und *Use the simulator as target* wählen.

- **Bis zur Wahl des Simulators ist das Ziel der lokale Rechner.** Ohne lokalen DocXtractor zeigen Kopfzeile und Tab Connection einen Fehler wie „Pfad `C:\DocXtractorII_6` nicht gefunden“ (in der Sprache des Windows). Das ist erwartet.
- **Die Tabs Workflows, License und Database funktionieren mit dem Simulator nicht**, weil er diese Teile nicht umsetzt. Der Tab Logs zeigt nur Fehler des Simulators.

### Einen DocXtractor-Mandanten vorbereiten

Der Exchange-Kanal funktioniert nur, wenn der Mandant ihn besitzt:

- SmartBlocks `StdXmlImport` und `StdXmlExport` aktiv, Lizenz mit `Import&Export: XML`;
- kein Skript im **Custom**-Zweig überschreibt `OnImporterImportStack`;
- für Logs die Komponente in `System\Config\Components.cfg` auf `DetailTS` stellen (beim üblichen `NoLog` wird nichts geschrieben).

Das sofortige Ergebnis `lab_analysis_*.json` braucht ein kleines eigenes Skript im Mandanten. **Die App installiert es nicht.** Ohne dieses kommen Ergebnisse nur über `export.xml` (nach Verifikation) oder über ELO. Siehe Abschnitt 12 der [ausführlichen Dokumentation](docs/docxtractor.de.md).

> **Achtung:** Nutzt der Mandant auch ELO Flows, Skripte prüfen, die bei jedem Stapel `$ArchivId` voraussetzen. In unseren Tests führte das zu einer Neustartschleife des Importers, bis es abgesichert wurde (Abschnitt 20).

## Die App Tab für Tab

Die Oberfläche ist englisch. Die Kopfzeile zeigt stets das gewählte Ziel und ob `CoordinatorKernel` läuft.

| Tab | Aktion | Anzeige | Schreibt? |
|---|---|---|---|
| **Connection** | *Detect installations* (lokal und laufende VMs), Ziel wählen | Dienste, Komponenten, Mandanten mit Eingangskanal, SmartBlocks und eigenen Skripten | Nein |
| **Exchange folder** | Eine oder mehrere Dateien, Mandant, Kategorie, Priorität, ein Stapel je Datei oder einer; *Review trigger and import.xml*; *Send* | Jeder geschriebene Pfad, `import.xml`, Steuerdatei, Live-Ablauf mit Wartezeit, Felder, Tabellen, JSON oder XML | Ja: Exchange-Verzeichnis |
| **ELO / DATEV** | PDF oder TIFF über ELO senden; Masken und `INCOMING` oder `OUTGOING` wählen | Ablauf nach `DX_STATUS`, zurückgeschriebene Metadaten, jede Anfrage als `curl`, Objekte mit der Maske | Ja: ELO-Objekte |
| **Textreader** | Dateien wählen, *Extract text* | Volltext, Wartezeit, Download | Ja: Ablage in ELO |
| **Test invoices** | Format und Engines wählen, einen oder alle fünf Fälle starten, Generator nutzen | Erwartet gegen erhalten je Feld mit Trefferquote und Übersicht | Ja, je Engine |
| **Viewer** | PDF oder XML öffnen | PDF-Seiten, Übersicht und Positionen aus CII- oder UBL-XML, eingebettetes ZUGFeRD-XML | Nein: bleibt im Browser |
| **Simulator** | Anbieter wählen, Ziel umschalten, Extraktion testen, Prompt ansehen | Gefundene Felder, fehlende oder unbekannte Schlüssel, Ergebnis-JSON | Nur lokal; ein LLM-Anbieter erhält das Dokument |
| **Workflows** | *Scan the repository* | Masken mit DocXtractor-Feldern, Workflows mit markierten Knoten und Diagrammen, Aufrufer, Buttons | Nein |
| **Watcher** | *Start watching*, während ein anderes System sendet | Neue und geänderte Stapel, Dateien, `import.xml`; *Capture as local sample* | Lokale Kopie in `runtime/` |
| **Compare** | Nach mehreren Läufen öffnen | Die letzten fünf Ergebnisse nebeneinander, Unterschiede markiert. Geht beim Neuladen verloren | Nein |
| **Database** | Verbinden, Datenbank und Tabelle wählen | Datenbanken mit Zugriffsanzeige, Zeilenzahl, bis zu 100 Zeilen; Geheimnisse maskiert | Nein: nur `SELECT` |
| **License** | Lizenz lesen, neue Datei prüfen, ersetzen, neu starten | Typ, Ablauf, Resttage, Grenzen, Funktionen | Ja: `INSTALL` eingeben oder bestätigen |
| **Logs** | Logdatei wählen, filtern | Hervorgehobene Zeilen, Windows-Ereignisse, Loglevel je Komponente; Zugangsdaten maskiert | Nein |
| **Documentation** | Englisch, Spanisch, Deutsch umschalten | Gerenderte Dokumentation mit Diagrammen | Nein |

## Abläufe

### Kanal A: Exchange-Verzeichnis

```mermaid
sequenceDiagram
  participant App as DocXtractor Lab
  participant Dir as Exchange-Verzeichnis
  participant Imp as Importer
  participant Ana as Analyser
  App->>Dir: Stapelordner anlegen, Dateien kopieren
  App->>Dir: import.xml schreiben
  App->>Dir: StackID.sf_import_start anlegen (leer, zuletzt)
  Imp->>Dir: in sf_import_reading umbenennen
  Imp->>Dir: in sf_import_finished umbenennen
  Imp->>Ana: Stapel übergeben
  Ana-->>Dir: Analyseergebnis
  App->>Dir: abfragen, bis Ergebnis oder Fehler vorliegt
  Note over Ana,Dir: export.xml entsteht erst nach der Verifikation
```

```xml
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="LAB_..." SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
```

Zustände der Steuerdatei:

```mermaid
stateDiagram-v2
  [*] --> sf_import_start
  sf_import_start --> sf_import_reading
  sf_import_reading --> sf_import_finished
  sf_import_reading --> sf_import_reading_error
  sf_import_finished --> sf_export_writing: nach Verifikation
  sf_export_writing --> sf_export_finished
  sf_export_writing --> sf_export_writing_error
```

### Kanal B: ELO-Repository (IX Importer, ELO for DATEV)

```mermaid
sequenceDiagram
  participant App as DocXtractor Lab
  participant IX as ELO Indexserver
  participant DX as Invoice4Datev
  App->>IX: Container mit Maske "Beleg" anlegen
  App->>IX: Unterdokument (PDF oder TIFF) mit reinen Dateibytes
  App->>IX: Map ACCOUNTING_DATEV_DOCTYPE = INCOMING
  App->>IX: DX_STATUS = Start setzen
  DX->>IX: Maske "Beleg" mit DX_STATUS = Start suchen
  DX->>IX: Unterdokument laden, Status "in DX Verarbeitung"
  DX->>IX: Metadaten ACCOUNTING_* schreiben, DX_STATUS = Done
  App->>IX: Metadaten abfragen
```

Zwei Stolpersteine aus den Tests: Der Upload muss die Dateibytes enthalten (ein `multipart`-Body wird als Dokument gespeichert), und ohne den Map-Wert scheitert der Import mit `invoiceType IN SET('INCOMING', 'OUTGOING')`.

Das Anlegen dieser Objekte löst DocXtractor aus, startet aber **nicht** den ELO-Geschäftsworkflow.

### Kanal C: Textreader

```mermaid
flowchart LR
  A["Datei"] --> B["Ablage in ELO<br/>DocXtractor Lab / Textreader"]
  B --> C["ELO Textreader"]
  C --> D["fulltextContent"]
  D --> E["Text laden"]
  E --> F["Erwartete Zeichenketten vergleichen"]
```

Der Textreader liefert **nur Text**, keine Rechnungsfelder.

### ELO Flows (dokumentiert, von der App nicht ausgeführt)

Im untersuchten System holt sich der Mandant `Invoice` die Arbeit aus ELO Flows: Der Importer **fragt** einen Flow ab, lädt das Dokument, schreibt `DX_STATUS` in den Aspekt `DOCXTRACTOR`, und der Exporter sendet ein JSON. Der Vertrag stammt von der DocXtractor-Seite; es wurde kein Dokument darüber gesendet. Siehe Abschnitt 4 der [ausführlichen Dokumentation](docs/docxtractor.de.md).

### So erreichen die ELO-Workflows den DocXtractor

```mermaid
flowchart TD
  IB["sol.invoice.Base"] --> IA["sol.invoice.Base.Analysis"]
  IA --> M{"NewDxExportMode?"}
  M --> S1["DX_STATUS = Start<br/>IX Importer"]
  M --> S2["sol.connector_dx.Export<br/>Exchange-Verzeichnis"]
  S1 --> R1["warten: INVOICE_DATACOLLECTION = DocXtractor"]
  S2 --> R1
  DB["sol.datev.accounting.Base"] --> DA["Base.Analysis"]
  DA --> C{"DocXtractor installiert<br/>und für diesen Typ aktiv?"}
  C -->|ja| S3["DX_STATUS = Start"]
  C -->|nein| SK["DX_STATUS = SKIPPED"]
  S3 --> R2["warten: ACCOUNTING_DATACOLLECTION = DocXtractor"]
  DB --> FC["Base.FormalCheck"]
  FC --> L["Lerndatei erzeugen"] --> DONE["DX_STATUS = DONE"]
```

Zusammenfassung einer Installation. Der Tab **Workflows** zeigt die eigene.

## Rechnungstypen

Alle Daten sind **fiktiv**. Die Datumsangaben beziehen sich auf den Erzeugungstag. Die IBANs haben gültige Prüfziffern.

### Die fünf Referenzfälle

| Fall | Inhalt | Prüfziel |
|---|---|---|
| 1 | Bekannter Demo-Kreditor, 19 % USt, 3 Positionen | Basis mit Stammdaten |
| 2 | Unbekannter Kreditor, 7 % USt | Was ohne Stammdaten erkannt wird |
| 3 | Gemischte USt 19 % und 7 % | Trennung zweier Steuersätze |
| 4 | Zwölf Positionen, vierstelliger Betrag | Tabellen und Tausendertrennzeichen |
| 5 | Gutschrift | Erkennung als Gutschrift |

„Bekannt“ bezieht sich auf die Demo-Stammdaten des untersuchten Systems. Auf anderen Systemen fällt Fall 1 anders aus.

### Formate

| Format | Datei | Hinweise |
|---|---|---|
| `pdf` | PDF mit Textebene | **Misst keine OCR-Qualität** |
| `xml` | UN/CEFACT Cross Industry Invoice (XRechnung-CII-Syntax) | Nicht gegen XSD oder Schematron geprüft |
| `zugferd` | PDF mit eingebetteter `factur-x.xml` | ZUGFeRD-artig; PDF/A-3-Konformität wird nicht behauptet |

### Optionen des Generators

Kreditor, USt (19, 7, 0 oder gemischt), 1 bis 20 Positionen, Alter in Tagen (0 bis 60), Startwert (reproduzierbar), Rechnungsnummer, Gutschrift, Format.

### Vergleich der Ergebnisse

Datumswerte werden über ihre Ziffern verglichen, Beträge numerisch (`1.234,56` entspricht `1234.56`), Kennungen ohne Leerzeichen, Namen ohne Beachtung von Groß-/Kleinschreibung und Abständen. Jedes Feld ist `match`, `mismatch` oder `missing`. Beim Textreader muss jede erwartete Zeichenkette im Text stehen. Jede Engine hat **eine eigene Feldliste**, daher sind die Quoten zwischen Engines nicht direkt vergleichbar.

## Simulator

Ein Ersatz, der das Exchange-Protokoll und den von der App genutzten Teil der Indexserver-REST-API spricht und im DocXtractor-Ergebnisformat antwortet (63 Felder und 3 Tabellen aus einem echten Ergebnis).

```mermaid
flowchart LR
  IN["PDF oder XML"] --> P{"Anbieter"}
  P -->|rules| R["CII-XML oder<br/>eingebettetes XML lesen"]
  P -->|LLM| L["Prompt mit Schema und Beispiel"]
  R --> V["Antwort des Anbieters prüfen"]
  L --> V
  V --> E["Vollständige DocXtractor-Antwort aufbauen"]
  E --> O["JSON und Bericht fehlender Schlüssel"]
```

| Anbieter | Liest | Stand |
|---|---|---|
| `rules` | CII-XML, ZUGFeRD (ohne KI) | Getestet |
| `anthropic` | PDF oder XML | Nur mit simulierten Antworten |
| `openai` | PDF oder XML | Nur mit simulierten Antworten |
| `ollama` | Text oder XML (lokal) | Nur mit simulierten Antworten |

Verträge lassen sich mit einem LLM nach einem Schema **nur des Simulators** (`CON_*`) extrahieren. Nicht nachgebildet werden Verifikation, Lernen, `export.xml`, Bild-OCR, ELO Flows und `processOcr`.

> Bei einem externen LLM-Anbieter **verlässt das ganze Dokument das eigene Netz**.

## Messergebnisse

Ein Lauf je Rechnung am 30.11.2026 auf einem System. Eine Momentaufnahme, kein Benchmark.

| Fall (PDF) | DocXtractor `Invoice` | `Invoice4Datev` | Textreader |
|---|---|---|---|
| 1 | 15/17 | 6/7 | 13/13 |
| 2 | 10/17 | 6/7 | 13/13 |
| 3 | 9/20 | 6/7 | 14/14 |
| 4 | 10/17 | 6/7 | 13/13 |
| 5 | 10/17 | 5/7 | 13/13 |

Wissenswert:

- Rechnungen unbekannter Firmen werden **nicht abgelehnt**, Kreditor und Empfänger bleiben aber leer und unbestätigt.
- Beim bekannten Kreditor entsprach die gelieferte IBAN **nicht der gedruckten**. Relevant für Betrugsprüfungen.
- Die Gutschrift wurde **einem anderen vorhandenen Kreditor** zugeordnet.
- Ein ZUGFeRD-Test wurde als `Invoice/Reject_eInvoice` eingestuft (Ursache offen). Ein Test mit reinem XML scheiterte mit `COM17811`.
- Die Textreader-Ergebnisse zu XML und ZUGFeRD sind **nicht schlüssig**: Damals war die Volltextverarbeitung für alle Formate stehen geblieben.

## Konfiguration

| Variable | Standard | Zweck |
|---|---|---|
| `LAB_PORT` | `5200` | Port der App |
| `VM_NAME`, `VM_USER`, `VM_PASSWORD` | leer | Hyper-V-Ziel; leerer Name bedeutet lokal |
| `DX_ROOT` | `C:\DocXtractorII_6` | DocXtractor-Ordner |
| `ELO_IX_URL`, `ELO_USER`, `ELO_PASSWORD` | leer | Indexserver-Zugang |
| `ELO_TEST_PARENT_ID` | `1` | Übergeordneter Testordner |
| `DB_SERVER`, `DB_USER`, `DB_PASSWORD` | `SRV01`, leer, leer | SQL Server |
| `LLM_PROVIDER` | `rules` | `rules`, `anthropic`, `openai`, `ollama` |
| `LLM_MODEL`, `LLM_BASE_URL` | je Anbieter | `openai` und `ollama` brauchen ein Modell |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | leer | LLM-Schlüssel |
| `SIM_PORT`, `SIM_ROOT`, `SIM_DOCUMENT_TYPE` | `5300`, `runtime/simulator`, `invoice` | Eigenständiger Simulator |
| `LAB_URL`, `FORMAT` | lokale App, `pdf` | Für `npm run suite` |

## Befehle

| Befehl | Wirkung |
|---|---|
| `npm start` | Web-App starten |
| `npm test` | Unit-Tests; ohne VM oder ELO |
| `npm run samples` | Fünf Rechnungen mit erwartetem JSON nach `samples/` schreiben |
| `npm run suite -- docxtractor textreader elo` | Messung gegen die **laufende** App und echte Engines |
| `npm run simulator` | Eigenständiger Simulator unter `http://127.0.0.1:5300/ix-sim`. Lädt keine `.env`: Variablen in der Shell setzen |

## Sicherheit

- Der Server lauscht auf `127.0.0.1` und weist fremde `Host`-, `Origin`- und Cross-Site-Anfragen ab. **Es gibt keine Anmeldung.**
- Kennwörter aus `.env` gehen nicht an den Browser. Ein gespeichertes Datenbankkennwort gilt nur für den konfigurierten Server und Benutzer.
- PowerShell-Aktionen sind auf eine Freigabeliste beschränkt und erhalten Argumente als Daten.
- Lizenztausch und Dienstneustart verlangen eine Bestätigung und sind an den geprüften Host gebunden. Die alte Lizenz wird gesichert.
- Die Maskierung in Logs und Datenbank ist **nach bestem Bemühen**. Logs als vertraulich behandeln.
- Eine unabhängige Sicherheitsprüfung deckte die erste Version ab; ihre sechs wichtigen Befunde wurden behoben. **Simulator, LLM-Extraktion und Viewer wurden nicht geprüft.**

## Einschränkungen und offene Punkte

| Priorität | Es fehlt |
|---|---|
| Hoch | Verifikationsschritt: Felder korrigieren und bestätigen und `export.xml` beobachten (bisher nie beobachtet) |
| Hoch | Lernnachweis: braucht Verifikation und Lesezugriff auf die DocXtractor-Datenbanken |
| Hoch | Gescannte Testrechnungen (Bild, Rauschen, Drehung) zur echten OCR-Messung |
| Hoch | Sicherheitsprüfung von Simulator, LLM-Extraktion und Viewer |
| Mittel | Tabs für ELO Flows, ERP Datatransfer (HTTP), E-Mail- und Dateiimport; `InvoiceClassic` und `Mailroom` ungetestet |
| Mittel | Erkannte Felder anhand ihrer Koordinaten auf der Seite markieren |
| Mittel | Dauerhafter Verlauf, CSV- oder JSON-Export, Trends; Zuordnung zwischen `INV_*` und `ACCOUNTING_*` |
| Mittel | Bereinigung von Teststapeln und ELO-Objekten; Zähler der lizenzierten Seiten (Demo: 50 pro Tag) |
| Mittel | Echte Prüfung der Anbieter Anthropic, OpenAI und Ollama |
| Mittel | XSD- und Schematron-Prüfung, UBL-Erzeugung, PDF/A-3-konformes ZUGFeRD |
| Niedrig | Ergebnis-Skript aus der App installieren oder prüfen; Loglevel umschalten |
| Niedrig | Per Client-Skript definierte Buttons erkennen |
| Niedrig | Lokales Ziel testen; Oberfläche auf Spanisch und Deutsch |
| Niedrig | Oberflächentests, Continuous Integration, `.env.example`, Lizenzdatei |

## Projektaufbau

```text
server.mjs        Local web server and API
lib/              ELO client, stacks, results, invoices, e-invoices, discovery, extraction, simulator
ps/bridge.ps1     Persistent PowerShell session (VM or local)
ps/actions/       Allow-listed actions run on the DocXtractor host
public/           UI, viewer, Markdown renderer, result comparison
scripts/          Sample writer, live suite, standalone simulator
samples/          Five reference invoices with expected values
docs/             Full documentation (en, es, de)
test/             Unit tests
```

## Weitere Dokumentation

Ausführliche Analyse mit Quellenangabe je Aussage: [English](docs/docxtractor.en.md) · [Español](docs/docxtractor.es.md) · [Deutsch](docs/docxtractor.de.md).

ELO und DocXtractor sind Produkte ihrer jeweiligen Inhaber. Dies ist ein unabhängiges Testwerkzeug und kein offizielles Produkt von ELO oder Insiders.
