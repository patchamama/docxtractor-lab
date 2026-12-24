# DocXtractor Lab

**Online ausprobieren (ohne Installation, ohne Backend):** <https://patchamama.github.io/docxtractor-lab/> — die Seite spricht direkt mit dem ELO Indexserver.

[English](README.md) | [Español](README.es.md) | **Deutsch**

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.5-339933?logo=nodedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_modules-F7DF1E?logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-vanilla-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-light%20%2F%20dark-1572B6?logo=css3&logoColor=white)
![PowerShell](https://img.shields.io/badge/PowerShell-5.1-5391FE?logo=powershell&logoColor=white)
![Hyper-V](https://img.shields.io/badge/Hyper--V-PowerShell_Direct-0078D4?logo=windows&logoColor=white)
![SQL Server](https://img.shields.io/badge/SQL_Server-2022-CC2927)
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
- [Häufige Fragen](#häufige-fragen)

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

![Animierter Ablauf der fünf Szenarien](docs/img/flows.de.svg)

Die Animation durchläuft fünf Szenarien in einer Schleife (45 s). Pfad, beteiligte Kästen und Beschreibung wechseln jeweils. Erzeugt wird sie mit `node scripts/make-animation.mjs`.

| # | Gestartet durch | Engine | Ergebnis |
| --- | --- | --- | --- |
| 1 | Skript oder App über IX-REST | Textreader | Klartext |
| 2 | Dateien im Exchange-Verzeichnis | DocXtractor | Export-XML / Analyse-JSON |
| 3 | Export-Knoten im Workflow | DocXtractor (Invoice) | Felder zurück in ELO |
| 4 | Workflow-Knoten, Button oder IX-Upload mit `DX_STATUS = Start` | DocXtractor (Invoice4Datev) | ELO-Metadaten |
| 5 | Workflow der formellen Prüfung | LearnModule von DocXtractor | Zeilen in den Lerntabellen |

Szenario 3 und 4 fassen die ELO-Workflows zusammen; unter [Abläufe](#abläufe) steht, was getestet wurde.

### Komponenten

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
  PS -->|"SELECT; Tab Learning: ein Lernschlüssel"| SQL
  API -->|"REST, Basic Auth"| ELO
  EX --> DX
  DX <--> ELO
  DX <--> SQL
  ELO --> TR
  SIM -.->|"gleiche Protokolle"| API
```

Kein Web-Framework, kein Build-Schritt. Einzige Laufzeitabhängigkeit ist Mermaid für die Diagramme.

## Schnellstart

### Start mit einem Klick

| System | Aufruf |
| --- | --- |
| Windows | Doppelklick auf `start.bat` |
| Linux, macOS | `sh start.sh` |

Das Skript nutzt das installierte Node.js, wenn es Version 22.5 oder neuer ist. Andernfalls lädt es ein portables Node.js nach `.tools/` (SHA-256-geprüft, ohne Systeminstallation). Danach installiert es fehlende Pakete in diesen Ordner, startet den Server und öffnet den Standardbrowser. Eine `.env`-Datei ist hier optional. Der erste Start braucht eventuell Internet; Strg+C beendet den Server.

Portabel ist nur der Node.js-Teil: Hyper-V und ein lokaler DocXtractor benötigen weiterhin Windows. Der Download unter Linux und macOS wurde **nicht getestet**.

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
| **Connection** | Ein Assistent in drei Schritten: 1 Maschine (dieser Rechner oder eine Hyper-V-VM, mit Benutzer und Kennwort, sowie Schaltflächen zum Starten oder Herunterfahren von VMs), 2 der DocXtractor-Ordner (anhand der Programmdatei auf allen Laufwerken gefunden oder im Ordnerfenster gewählt), 3 der ELO-Indexserver für Textreader und Workflows. Schritt 4 listet die gefundenen Webanwendungen (ELO-WebClient, AdminConsole, Automation Services, Flows, ERP Datatransfer von DocXtractor) mit einem Link, der jede in einem neuen Tab öffnet Auch die von IIS bereitgestellten Webclients von DocXtractor (etwa der Verifier unter `/smartFIX/Clients/Verifier/#/TaskSelection`) erhalten einen Link. | Die Maschine, ihr DocXtractor und ELO sowie der Zustand jeder Webanwendung | **Ja:** kann eine VM starten oder herunterfahren (mit Bestätigung) |
| **Exchange folder** | Eine oder mehrere Dateien, Mandant, Kategorie, Priorität, ein Stapel je Datei oder einer; *Review trigger and import.xml*; *Send*; *Open the Exchange folder* | Jeder geschriebene Pfad, `import.xml`, Steuerdatei, Live-Ablauf mit Spinner und Wartezeit, die Dateien des Stapels (jede öffnet sich in einem Fenster mit Hervorhebung, mit Button für ihren Ordner), die farbig markierten Logzeilen zum Stapel, Felder, Tabellen, JSON oder XML | Ja: Exchange-Verzeichnis; das Öffnen eines VM-Ordners verbindet mit ihrer Freigabe mit dem gespeicherten Konto |
| **ELO / DATEV** | PDF oder TIFF über ELO senden; Masken und `INCOMING` oder `OUTGOING` wählen | Ablauf nach `DX_STATUS`, zurückgeschriebene Metadaten, jede Anfrage als `curl`, Objekte mit der Maske | Ja: ELO-Objekte |
| **Textreader** | Dateien wählen, *Extract text*; *Restart the Textreader* oder *Restart the Indexserver* | Volltext, Wartezeit, Download | Ja: Ablage in ELO; ein Neustart unterbricht den Dienst (mit Bestätigung) |
| **Test invoices** | Format und Engines wählen, einen oder alle fünf Fälle starten, Generator nutzen | Erwartet gegen erhalten je Feld mit Trefferquote und Übersicht | Ja, je Engine |
| **Viewer** | PDF oder XML öffnen | PDF-Seiten, Übersicht und Positionen aus CII- oder UBL-XML, eingebettetes ZUGFeRD-XML | Nein: bleibt im Browser |
| **Simulator** | Anbieter wählen, Ziel umschalten, Extraktion testen, Prompt ansehen | Gefundene Felder, fehlende oder unbekannte Schlüssel, Ergebnis-JSON | Nur lokal; ein LLM-Anbieter erhält das Dokument |
| **Workflows** | *Scan the repository* | Masken mit DocXtractor-Feldern, Workflows mit markierten Knoten und Diagrammen, Aufrufer, Buttons | Nein |
| **Watcher** | *Start watching*, während ein anderes System sendet | Neue und geänderte Stapel, Dateien, `import.xml`; *Capture as local sample* | Lokale Kopie in `runtime/` |
| **Compare** | Nach mehreren Läufen öffnen | Die letzten fünf Ergebnisse nebeneinander, Unterschiede markiert. Geht beim Neuladen verloren | Nein |
| **Learning** | Lerntabellen anzeigen, einen Schlüssel vergessen (vorher wird gesichert), Rechnung senden, richtige Werte per Lerndatei beibringen | Das Gelesene sowie die Lernzeilen vorher und nachher, mit SQL zur Kontrolle | **Ja:** löscht oder stellt einen Lernschlüssel wieder her und schreibt eine Lerndatei (`Invoice4Datev`) |
| **Guided tour** | *Run the tour* drücken | Ein Schritt-für-Schritt-Bericht mit Screenshot des ELO-WebClients zu jeder Änderung: Aufgabe, Workflow-Diagramm mit aktivem Knoten, Feed der Rechnung und die von DocXtractor geschriebenen Metadaten | **Ja:** legt eine Rechnung ab, startet darauf den Workflow von ELO for DATEV und setzt `DX_STATUS` (braucht Edge oder Chrome) |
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

**Vollständige Diagramme** der wichtigsten Workflows mit der Auswahl jeder Benutzeraufgabe und den DATEV-Ribbon-Buttons: [docs/workflows.de.md](docs/workflows.de.md).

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

**LLM-Zugangsdaten.** Im Tab **Simulator** den Anbieter wählen und Modell, Basis-URL (leer = Standard des Anbieters; `https` oder `http` auf diesem Rechner) und API-Schlüssel eingeben. **Test connection** sendet eine kurze Anfrage ohne Dokument und speichert nichts; **Save** übernimmt die Einstellungen. Der Schlüssel bleibt bis zum Beenden des Servers im Arbeitsspeicher: Er wird nie auf die Platte geschrieben oder an den Browser zurückgegeben, und ein gespeicherter Schlüssel wird nur für denselben Anbieter und dieselbe Basis-URL wiederverwendet.

Ein abgelehnter Schlüssel, eine nicht erreichbare Adresse oder eine unbrauchbare Antwort (kein JSON oder keines der verlangten Felder) wird als Fehler gemeldet; die Einträge des Simulators im Tab Logs nennen den Grund fehlgeschlagener Importe. Jedes Ergebnis sagt, ob Regeln oder das LLM es erzeugt haben, auch im Wert `alteredBy` jedes Feldes (`Simulator (rules)` oder `Simulator (LLM <Anbieter> <Modell>)`).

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

### Lokale Zugangsdaten

Die Konten je Maschine lassen sich in `runtime/connection-hints.json` ablegen. **Git ignoriert den ganzen Ordner `runtime/`**, die Kennwörter werden also nie veröffentlicht. Die Datei ist eine Liste; ein Eintrag gilt für Maschinen, deren Name `match` enthält (Groß-/Kleinschreibung egal). Ein Beispiel steht in [docs/connection-hints.example.json](docs/connection-hints.example.json).

| Eintrag | Verwendung |
|---|---|
| `windows` (oder `user`/`password`) | Zugang zu einer VM per PowerShell Direct: wird als „vorgeschlagenes Konto verwenden“ angeboten |
| `sql` | Standard-Server, -Login und -Kennwort der Tabs **Database** und **Learning**, wenn `.env` nichts setzt |
| `elo` | In Schritt 3 angebotene Indexserver-URL, Benutzer und Kennwort |
| `postgres`, `adminConsole`, `webClient`, `setup` | Nur zur Erinnerung gespeichert: die App nutzt sie nicht |

Der Browser erhält nie ein Kennwort aus dieser Datei: der Server wendet es an. **Beim Öffnen der Seite prüft die App diesen Rechner und jede laufende VM mit bekanntem Konto. Hat nur eine Maschine DocXtractor, wird sie samt Ordner gewählt; hat nur eine den Textreader mit ELO, wird sie verbunden.** Maschinen ohne bekanntes Konto werden aufgelistet, damit Sie eines eingeben können.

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
- Nur der Tab **Learning** ändert die Datenbank. Er löscht einen Lernschlüssel erst nach der Sicherung in `runtime/learn-backups/`, verweigert `$Default`, bindet jede Löschung oder Lerndatei an den Host, von dem die Daten gelesen wurden, und kann die Sicherung zurückspielen. Nur auf einem Testsystem verwenden.
- Eine unabhängige Sicherheitsprüfung deckte die erste Version ab; ihre sechs wichtigen Befunde wurden behoben. **Simulator, LLM-Extraktion und Viewer wurden nicht geprüft.**

## Einschränkungen und offene Punkte

| Priorität | Es fehlt |
|---|---|
| Hoch | Verifikationsschritt: Felder korrigieren und bestätigen und `export.xml` beobachten (bisher nie beobachtet) |
| Hoch | Nachweis, dass Lernen eine Extraktion **verbessert**: Die Zeilen entstehen, ein besseres Ergebnis wurde noch nicht beobachtet |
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

## Häufige Fragen

Grundlage ist eine einzige Installation (DocXtractor 6.0, ELO Indexserver 25). Jede Antwort nennt ihre Quelle: **getestet** (selbst ausgeführt), **Code** (in installierten Skripten oder Konfiguration gelesen), **Handbuch** oder **Community** (von uns nicht geprüft).

### DocXtractor und Textreader

**Worin unterscheiden sich DocXtractor und Textreader?**

| | DocXtractor | ELO Textreader |
|---|---|---|
| Zweck | Dokument verstehen: klassifizieren und Felder extrahieren | Volltext für die Suche erzeugen |
| Ergebnis | Felder, Tabellen, Position, Prüfstatus | Reiner Text |
| Start | Nur wenn ein Dokument einen Eingangskanal erreicht | Wenn ELO ein Dokument für den Volltext verarbeitet (mit PDF getestet) |
| Stammdaten | Abgleich von Kreditoren, Empfängern, Bestellungen | Keine |
| Manueller Schritt | Verifier für unsichere Felder | Keiner |
| Lizenz | Eigene; die genutzte Demo begrenzt Seiten pro Tag | Teil der ELO-Installation |

Auf dem untersuchten System zeigen die Textreader-Logs die Engine ABBYY FineReader, die DocXtractor-Lizenz nennt OmniPage-OCR (**getestet**, **Code**). Es sind getrennte OCR-Wege.

**Weiß der Textreader, was eine Rechnungsnummer ist?** Nein. Er liefert Text. Eine Feldlogik müsste man selbst bauen.

**Nutzt DocXtractor den Text des Textreaders?** Wir haben keinen Hinweis darauf gefunden. In den Exchange-Tests analysierte DocXtractor die Datei selbst (**getestet**).

**Welchen soll ich nehmen?**

```mermaid
flowchart TD
  A{"Was wird benötigt?"} --> B["Nur der Text eines Dokuments"] --> C["Textreader"]
  A --> D["Rechnungsfelder"] --> E{"Wo liegt das Dokument?"}
  E --> F["Bereits in ELO"] --> G["IX Importer: Maske + DX_STATUS<br/>oder ELO Flows"]
  E --> H["Datei außerhalb von ELO"] --> I["Exchange-Verzeichnis:<br/>import.xml + Steuerdatei"]
```

### Verarbeitung aus ELO starten

**Wie lässt sich die Verarbeitung aus ELO starten?**

| Weg | Funktionsweise | Quelle |
|---|---|---|
| Menüband, „Beleg ablegen“ (ELO for DATEV) oder „Rechnung ablegen“ (ELO Invoice) | Legt den Container mit Maske an und startet den Basis-Workflow. Es sind Client-Skripte | Community |
| Workflowknoten, der `DX_STATUS = Start` setzt | Danach holt der IX Importer das Objekt | Code |
| Workflowknoten mit der Direktregel `sol.connector_dx.Export` | ELO schreibt Stapelordner, `import.xml` und Steuerdatei ins Exchange-Verzeichnis | Code, [Community](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(198540A4-52AF-5244-90F2-E16D31065F7F)>) |
| ELO Flows | Der DocXtractor-Importer fragt einen Flow nach offenen Dokumenten | Code |
| Standardworkflow an einer Maske | Startet beim Ablegen eines Dokuments mit dieser Maske | Handbuch; auf unserem System nicht geprüft |
| Eigener Skript-Button im Client | Schreibt die Exchange-Dateien vom Client aus | Community |

**Gibt es einen im Repository definierten Button, der an DocXtractor sendet?** Unter den als `Action definition` gespeicherten fanden wir keinen. Per Client-Skript definierte Buttons erkennt der Tab **Workflows** nicht (**getestet**).

**Wenn ich Ordner und `DX_STATUS = Start` selbst setze, läuft dann der ganze ELO-Prozess?** Nein. DocXtractor verarbeitet das Dokument, der ELO-Geschäftsworkflow startet aber nicht (**getestet** über die API; die App hat keinen Workflow gestartet).

**Mein Workflow bleibt bei „DocXtractor response“ stehen. Warum?** Der Knoten wartet, bis `*_DATACOLLECTION` den Wert `DocXtractor` hat (**Code**). In dieser Reihenfolge prüfen: läuft `CoordinatorKernel`, hat der Importer das Dokument geholt, wartet es im Verifier, ist der Export fehlgeschlagen.

**Welche Workflows senden Verträge oder andere Dokumente an DocXtractor?** In den 346 geprüften Vorlagen verwiesen nur die Rechnungslösungen auf DocXtractor (**getestet**).

### Aufrufmöglichkeiten

**Gibt es eine REST-API, um eine Rechnung an DocXtractor zu senden und die Antwort zu erhalten?** In der untersuchten Installation fanden wir keine. Der Eingang läuft über Kanäle. Laut ELO-Kursmaterial nutzt DocXtractor as a Service HTTPS; das haben wir nicht untersucht.

| Weg | Ziel | Eingabe | Rückgabe | Stand hier |
|---|---|---|---|---|
| Dateien auf der Platte | DocXtractor | Ordner, `import.xml`, Steuerdatei | `export.xml` nach Verifikation | Eingang getestet; `export.xml` nicht beobachtet |
| Indexserver-REST | DocXtractor über IX Importer | Objekte und `DX_STATUS` | Metadaten in ELO | Getestet (Invoice4Datev) |
| ELO Flows | DocXtractor | Vom Flow ausgewähltes Dokument | JSON an einen Flow | Nur Code |
| E-Mail oder überwachter Ordner | DocXtractor (`Mailroom`) | Mail oder Datei | Je nach Export | Nicht getestet |
| HTTP auf Port 6060 / 6061 | ERP Datatransfer | **Stammdaten, keine Rechnungen** | Status | Nur die Antwort 401 getestet |
| In ELO ablegen, Volltext lesen | Textreader | Ein Dokument | Text | Mit PDF getestet |
| `processOcr` (Indexserver) | ELO OCR | Bilddaten oder Objekt-ID | Ergebnisstrom | Aufruf angenommen; Strom kam bei uns über REST leer an |

**Wie sende ich eine Rechnung durch Schreiben von Dateien?**

```powershell
# Run on the DocXtractor host. Adjust the three values.
$exchange = 'C:\DocXtractorII_6\Invoice\Exchange'
$source   = 'C:\Temp\invoice.pdf'
$id       = 'MANUAL_' + (Get-Date -Format 'yyyyMMddHHmmssfff')

New-Item -ItemType Directory -Path "$exchange\$id" | Out-Null
Copy-Item $source "$exchange\$id\0000.pdf"
$xml = @"
<?xml version="1.0" encoding="UTF-8"?>
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="$id" SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
"@
[IO.File]::WriteAllText("$exchange\$id\import.xml", $xml, (New-Object Text.UTF8Encoding $false))

# The trigger goes last, so the importer never sees an incomplete stack.
New-Item -ItemType File -Path "$exchange\$id.sf_import_start" | Out-Null
```

Beim Mandanten muss der Standard-XML-Import aktiv sein. Ohne ihn bleibt die Steuerdatei einfach liegen (**getestet**).

**Wie frage ich ELO mit curl ab?**

```bash
# ELO_USER and ELO_PASSWORD come from your shell; never write them into scripts.
IX="http://<vm-ip>:9090/ix-<repository>/rest/IXServicePortIF"

# Objects with the DATEV form
curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/findFirstSords" \
  -d '{"findInfo":{"findByIndex":{"maskId":"Beleg"}},"max":5,"sordZ":{"bset":"72057594037927935"}}'

# Metadata and DX_STATUS of one object
curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/checkoutSord" \
  -d '{"objId":"<id>","editInfoZ":{"bset":"0","sordZ":{"bset":"72057594037927935"}},"lockZ":{"bset":"0"}}'
```

Das Senden über ELO braucht mehrere Aufrufe: Container anlegen, Dokument hochladen (**reine Bytes**, kein `multipart`), Map-Wert setzen, dann `DX_STATUS`. Der Tab **ELO / DATEV** zeigt jeden Aufruf als `curl`.

**Warum wird meine Steuerdatei nicht abgeholt?** Typische Ursachen: SmartBlock fehlt; ein Custom-Skript ersetzt den Importer; die Lizenz enthält keinen XML-Import; die Komponente läuft nicht. Den Loglevel der Komponente auf `DetailTS` stellen.

**Der Import ist fertig, warum gibt es keine Ergebnisdatei?** `export.xml` entsteht erst nach Analyse **und** Verifikation. Ein Stapel mit unsicheren Feldern wartet.

**Kann ich XML- oder ZUGFeRD-Rechnungen senden?** Auf unserem System scheiterte reines XML über Exchange mit `COM17811`, und ein ZUGFeRD-Test wurde als `Invoice/Reject_eInvoice` eingestuft (**getestet**, je ein Lauf). Andere Konfigurationen können sich anders verhalten.

**Wie werden Lizenzseiten gezählt?** Die genutzte Demolizenz begrenzt die Seiten pro Tag. Für ELO for DATEV (Accounting 1.4) erklärt ein [Community-Beitrag](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(9E3C1539-CDCD-DA7D-3D5B-B8FC73104365)>), dass jede Seite zählt, auf der der Analyser suchen darf, nicht nur Seiten mit Fundstellen.

### Lernen

**Lernt DocXtractor aus neuen Rechnungen?** Er speichert Lerndaten, sobald ein Dokument verifiziert wird. Im Test wurden die zuvor leeren Lerntabellen von `Invoice4Datev` gefüllt (**getestet**). Eine bessere Extraktion bei der nächsten Rechnung wurde **nicht** beobachtet.

**Wodurch lernt er?** Laut Handbuch nutzt das LearnModule vor dem Export **korrigierte oder bestätigte** Dokumente. Nur senden und das Ergebnis lesen lehrt nichts.

```text
send -> analyse -> verify or correct -> LearnModule -> samples -> rules -> next analysis
```

**Wo liegen die Lerndaten?** In `SF_LEARN_SAMPLES` und `SF_LEARN_RULES` der Datenbank des jeweiligen Mandanten, etwa `DocXtractor_DB` für `Invoice4Datev` und `DocXtractor_Matching_DB` für `Invoice` (**getestet**). Der Tab **Learning** zeigt beide Tabellen.

Bei ELO for DATEV gibt es zusätzlich einen Dateischritt: Nach der formellen Prüfung erzeugt ELO eine Lerndatei für DocXtractor (**Code**). Laut einem [Community-Beitrag](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(90C776CF-C839-7197-7929-9BF195271BB9)>) zu DocXtractor 6 SP03 werden diese Dateien in den Ordner `AutoVerifier` des Mandanten geschrieben; der Pfad hängt von der Installation ab (**Community**). Die Dateien sind die **Eingabe** des Prozesses, nicht die gelernten Regeln. Auf dem untersuchten System war `Invoice4Datev\AutoVerifier` vorhanden und leer (**getestet**), was nicht beweist, dass nie gelernt wurde.

**Wird je Kreditor gelernt?** Bei `Invoice4Datev` sahen wir die Schlüssel `<Mandantennummer>_<Kreditorennummer>` und den gemeinsamen `$Default` (**getestet**). Für `Invoice` nennt das Handbuch die Kreditorennummer `VE_VENDOR_NO`.

**Lässt sich das Lernen abschalten?** `LearnMode` hat vier Werte: 0 aus, 1 lernen und anwenden, 2 nur lernen, 3 nur anwenden (**Code**).

**Legt DocXtractor selbst neue Kreditoren an?** Dafür fanden wir keinen Beleg. Kreditoren kommen als Stammdaten aus dem führenden System; für unbekannte oder einmalige gibt es die CPD-Behandlung (**Code**, **Handbuch**). Lernen ist nicht das Anlegen eines Kreditors.

**Was passiert bei unbekanntem Kreditor oder Empfänger?** Die Rechnung wird nicht abgelehnt. Im Test wurden Nummer und Beträge gelesen, Kreditor und Empfänger blieben leer und unbestätigt, und nach 60 Sekunden war nichts exportiert (**getestet**).

**Kann ich den gelieferten Kreditorendaten vertrauen?** Prüfen. Wir sahen eine IBAN, die von der gedruckten abwich, und eine Gutschrift, die einem anderen vorhandenen Kreditor zugeordnet wurde (**getestet**).

**Wie weise ich nach, dass gelernt wurde?** Tab **Learning** öffnen: Lerndaten anzeigen, optional den Schlüssel des Testkreditors vergessen, Rechnung senden, richtige Werte beibringen und vergleichen. Neue oder geänderte Zeilen belegen, dass Daten **gespeichert** wurden. Ob das Ergebnis besser wird, zeigt eine weitere Rechnung desselben Kreditors.

**Geht das Lernen ohne Verifier?** Bei `Invoice4Datev` ja: Der AutoVerifier holt aus `Invoice4Datev\AutoVerifier` eine Datei `<GUID des ELO-Dokuments>.xml`, übernimmt die Werte, markiert das Dokument als verifiziert und schickt es weiter. Unsere wurde nach etwa 5 Sekunden verarbeitet, der Stapel verließ den Status `Verifier` (**getestet**, **Code**). Der Mandant `Invoice` hat diesen Ordner nicht.

**Warum wurde die nächste Rechnung nicht besser?** Sicher wissen wir es nicht. Wir testeten zwei Kreditoren. Beim doppelt in den Stammdaten vorhandenen blieb der Kreditor leer und die Rechnungsnummer abgeschnitten. Beim anderen wählte DocXtractor weiter einen anderen Kreditor mit derselben Straße, obwohl wir den richtigen beigebracht hatten. Das deutet darauf hin, dass die Kreditorenerkennung von den Stammdaten abhängt und durch das Lernen nicht geändert wurde. Der wirksame `LearnMode` ließ sich nicht auslesen.

**Was passiert, wenn niemand verifiziert?** Der Stapel wartet im Status `Verifier`, auch wenn ELO schon `DX_STATUS = Done` zeigt (**getestet**). Bei DATEV weist der AutoVerifier Stapel ab, die älter als `MaxAgeImageStack` Tage sind (2 in der untersuchten Installation), und exportiert sie als `Invoice/Reject` (**Code**).

**Kann ich eine Rechnung mit Screenshots durch den ELO-Workflow laufen sehen?** Ja, mit dem Tab **Guided tour** oder `node --env-file=.env scripts/guided-tour.mjs`. Die Rechnung wird ohne `DX_STATUS = Start` abgelegt, `sol.datev.accounting.Base` per Indexserver-API gestartet und verfolgt. Zu jeder Änderung werden der per API gelesene Zustand und ein Playwright-Screenshot des WebClients gespeichert. Der Bericht liegt unter `runtime/tours/<Zeit>/report.html` (**getestet**).

**Was zeigte die Tour in unserem Testsystem?** Der Workflow führt seine automatischen Knoten selbst aus und erreicht den Sub-Workflow `Automatic Analysis`, in dem der Knoten „Extract invoice data“ auf die ELO Automation Services wartet. Die Aufgabe gehört zuerst *ELO Service* und nach etwa 25 Sekunden dem Benutzer, unter dem ELOas arbeitet. Danach **geht es nicht weiter**. Der Feed der Rechnung zeigt einen Fehler von ELO Service: `Cannot read property "roles" from undefined (sol.datev.accounting.ix.functions.changeuser.js)`. Wir leiteten den Knoten in einer Demo-Instanz selbst weiter und erhielten vom nächsten Knoten denselben Fehler. Das deutet auf ein **Konfigurationsproblem der DATEV-Lösung in diesem Repository**, nicht auf DocXtractor. Die Konfiguration haben wir nicht verändert (**getestet**; die Ursache ist eine Schlussfolgerung).

**Warum setzt die Tour dann `DX_STATUS` selbst?** Weil der Workflow seinen eigenen Knoten „SET: DocXtractor status Start“ nie erreicht. Die Tour setzt denselben Wert und vermerkt das im Bericht. DocXtractor antwortete nach etwa 10 Sekunden; der WebClient zeigt das Ergebnis im Tab Form.

**Wo sehe ich den aktiven Knoten im WebClient?** **Tasks** öffnen, Aufgabe wählen, dann **Task → Show workflow**. Beendete Knoten haben einen grünen Rand, der aktive eine Uhr. Eine Aufgabe eines anderen Benutzers, etwa *ELO Service*, steht nicht in der eigenen Liste. Die URL `#/task/<Workflow>/<Knoten>/` öffnet eine Aufgabe direkt (**getestet**).

**Kann ich den Ordner der Exchange-Dateien öffnen, wenn DocXtractor in einer VM läuft?** Ja. Der Tab **Exchange folder** hat *Open the Exchange folder* und je Stapel *Open the stack folder*; das Dateifenster hat *Open the containing folder*. Bei einer VM verbindet sich die App mit deren administrativer Freigabe (`\\<Adresse>\C$`) mit dem für diese VM gespeicherten Konto und öffnet sie im Explorer dieses Rechners. Die Verbindung bleibt bis zur Windows-Abmeldung. Voraussetzung: die VM wurde im Tab **Connection** untersucht (**getestet**).

**Jede Datei im Tab Textreader endet mit „no full text“. Was tun?** Der Textreader erhält seine Dokumente vom ELO-Indexserver, also beide prüfen. In der Test-VM waren Textreader und iSearch gesund, das Berichtslog des Textreaders (`tr2-report.log`) zeigte seit dem Vortag keinen Auftrag, und der Sende-Thread des Indexservers (`ft-send-1`) lebte, war aber nach PostgreSQL-Verbindungsfehlern untätig. **Ein Neustart des Indexserver-Dienstes (`ELO-SRV01-1`) hat es gelöst**: der Text kam nach 70 s zurück. Der Tab hat *Restart the Textreader* und *Restart the Indexserver*. Der Indexserver braucht etwa drei Minuten, bis er wieder antwortet, und liefert währenddessen „403 Access Denied“ (**getestet**; die Ursache des Stillstands ist eine Schlussfolgerung).

**Was liefert der Textreader und wie ist er in ELO eingebunden?** Der Indexserver übergibt jedes archivierte Dokument als Auftrag pro Konvertierung an den ELO Textreader, sichtbar in `tr2-report.log`:

| Auftrag | Ausgabe | Verwendung |
|---|---|---|
| **FT** (Volltext) | `text/plain; charset=utf-8` | Der `fulltextContent` des Dokuments und der iSearch-Index. Das lädt der Tab Textreader herunter: reiner Text, keine Felder, kein Layout. |
| **OCR** (Bilder, gescannte PDFs) | `application/ocr-charpos` | Text mit der Position jedes Zeichens (in der Karte *OCR with character positions* im Tab Textreader dargestellt). |
| **PV** (Vorschau) | `application/pdf` | Die Vorschau in den ELO-Clients. |

In der Test-VM getestet: ein PDF lieferte seinen Text in 38-70 s, ein PNG 297 Zeichen Text (85 s) und eine PDF-Vorschau (98 s) bei ausgelasteter Warteschlange. Der Indexserver bietet außerdem `processOcr`, das die OCR direkt auf Bilddaten ausführt. Mit Ausgabeformat 4 liefert es ein durchsuchbares PDF (**getestet**). Die Zeichenpositionen kommen mit **Ausgabeformat 7**: Der Stream ist ein XML in UTF-16 mit einem `<ch idx=0 c=E org=E l=63 t=67, r=85 b=96 />` pro Zeichen (erkanntes Zeichen, Originalzeichen, Rahmen in Bildpixeln, Ursprung oben links) und lässt sich nur einmal lesen, unter `/ix-Contelo/rest/getstream?...` (**getestet**: 285 Zeichen aus einem PNG mit 1240 x 900). Die Formate 0-3, 5 und 8 lieferten einen leeren Stream und taugen nicht. Die Karte *OCR with character positions* sendet ein Bild (PNG oder JPEG) und zeichnet einen Rahmen pro Wort oder Zeichen darüber. Auch ein PDF lässt sich hochladen: Die gewählte Seite wird im Browser in ein Bild umgewandelt (pdf.js, etwa 1240 px breit); dieses Bild liest die OCR und darauf werden die Rahmen gezeichnet (**getestet** mit dem PDF der Beispielrechnung). Die Karte zeichnet außerdem die fünf Beispielrechnungen als PNG-Bilder, sodass man ohne eigene Datei testen kann. Antwortet `processOcr` mit `Unknown ticket`, den Indexserver neu starten (der OCR-Dienst hielt eine Sitzung, die der Indexserver nicht mehr kannte; **getestet**, Ursache geschlussfolgert).

**Wie wird eine Datei an den Textreader geschickt und wie kommt die Antwort zurück? Kann er Word, angereichertes PDF oder HTML liefern?** Über die **REST-API des Indexservers** (`POST {IX}/rest/IXServicePortIF/<Operation>`, Basic-Authentifizierung); das Lab ruft den Textreader nie selbst auf. *Weg A, Ablegen* (Schaltfläche *Extract text*): `createDoc` und `checkinDocBegin` liefern eine Upload-URL, die Bytes werden dorthin gesendet, `checkinDocEnd` legt das Dokument ab und der Indexserver stellt die Konvertierungsaufträge für den Textreader in die Warteschlange (asynchron: nichts kommt sofort zurück). Danach fragt das Lab alle 4 s `checkoutDoc` ab, bis `docs[0].fulltextContent` eine URL hat, und lädt den Text herunter; bei Bildern enthält `docs[0].preview` zusätzlich ein PDF mit Textebene (eine PDF-Quelle erhält keine Vorschau). *Weg B, direkt* (Karte *OCR with character positions*): `processOcr` ist synchron und antwortet mit einer einmal lesbaren Stream-URL unter `/rest/getstream` (Format 7: Zeichenpositionen als XML; Format 4: durchsuchbares PDF). **Word, angereichertes Word und HTML werden nicht geliefert**: In seinen Logs erzeugte der Textreader nur `text/plain`, `application/pdf` und `application/ocr-charpos` (aus PDF-, PNG-, HTML- und XML-Quellen). Seine Konfiguration nennt den HTTP-Port `8100`, aber in der Test-VM lauscht dort nichts: Der Textreader lauscht auf 9060 (HTTP; jeder probierte Pfad antwortete mit 404, es wurde also **keine nutzbare API gefunden**), 9061, 50666 und 50667 (**getestet**). Seine ABBYY FineReader Engine 12.5 läuft als Kindprozesse des Textreaders mit einer ELO-OEM-Lizenzdatei, die ELO bei jedem Start in einen temporären Ordner schreibt; diese Lizenzdaten liegen im ELO-eigenen Jar, ein kleines Java-Programm (`scripts/abbyy/Convert.java`) kann daher dieselbe Engine damit starten. **In der Test-VM getestet** (mit deiner Erlaubnis, die ELO-Lizenz dort zu nutzen): Es wandelte eine einseitige PDF-Rechnung in DOCX (eine Tabelle mit 18 Zeilen), HTML, RTF, XLSX, ODT und TXT um, mit 17 s Erkennung, und sein Text war genauer als der des Labs („Zoll“ statt „Zoil“). Installiert ist nur die *FineReader Engine*: Es gibt kein FineReader-Fenster zum Öffnen (keine `FineReader.exe`, nichts in den installierten Programmen), und die Lizenz ist eine OEM-*Engine*-Lizenz, keine für das Desktop-Produkt. Die eigene Schaltfläche des Labs funktioniert überall und braucht keine Lizenz: Word, HTML und Markdown **baut das Lab** aus den Wortrahmen: Die Schaltfläche *Convert to Word, HTML and Markdown* der Karte *OCR with character positions* führt die OCR für jede Seite eines PDFs aus (bis zu 30) und baut Überschriften, Absätze und Tabellen aus dem Layout nach; das Ergebnis ist eine gute Rekonstruktion, keine ABBYY-Ausgabe (**getestet**: Eine Rechnung mit 12 Positionen wurde zu einer Markdown-Tabelle, und der Textreader selbst las die erzeugte `.docx`). Dieselbe Erklärung steht im Tab Textreader.

**Kann ich Word- oder Textdateien senden und wird die Vorschau zurückgegeben? Wie sieht eine Abfrage mit curl aus?** Ja: Der Tab Textreader akzeptiert PDF, Bilder, Word (`.docx`), Excel (`.xlsx`), `.txt`, `.xml` und `.html`. Hat der Textreader die **Vorschau-PDF** erzeugt, die die ELO-Clients zeigen, gibt es im Tab die Schaltfläche *Show the preview*, die sie in einem Fenster öffnet. **In der Test-VM getestet**: Eine Word-Datei erhält wenige Sekunden nach dem Text eine Vorschau-PDF (35 KB); ein PDF und eine `.txt` erhalten **keine** (ELO zeigt sie unverändert). Alle folgenden Befehle wurden gegen die Test-VM ausgeführt (sie brauchen `jq`):

```bash
HOST=http://<server>:9090        # where you reach the Indexserver
IX=$HOST/ix-Contelo               # its web application
AUTH="user:password"              # an ELO user

# 1) Ask for the results of an archived document (objId = its ELO object id)
curl -s -u "$AUTH" -H "Content-Type: application/json" -X POST "$IX/rest/IXServicePortIF/checkoutDoc" -d '{"objId":"358786","editInfoZ":{"bset":"-1","sordZ":{"bset":"72057594037927935"}},"lockZ":{"bset":"0"}}' -o doc.json
# result.document.docs[0].fulltextContent.url = the text; result.document.docs[0].preview.url = the preview PDF.
# Both are missing until the Textreader has finished: repeat the call every few seconds.

# 2) Download them. ELO answers with its internal host name (https://SRV01:9093/...): keep path and query only.
FT=$(jq -r '.result.document.docs[0].fulltextContent.url' doc.json | sed -E 's#^https?://[^/]+##')
PV=$(jq -r '.result.document.docs[0].preview.url' doc.json | sed -E 's#^https?://[^/]+##')
curl -s -u "$AUTH" "$HOST$FT" -o text.txt
curl -s -u "$AUTH" "$HOST$PV" -o preview.pdf

# 3) Direct OCR of an image, with the position of every character (output format 7; 4 returns a searchable PDF)
B64=$(base64 -w0 scan.png)
printf '{"ocrInfo":{"recognizeFile":{"imageData":{"data":"%s","contentType":".png"},"pageNo":0,"outputFormat":7,"recognizeLangs":["German"]}}}' "$B64" > request.json
curl -s -u "$AUTH" -H "Content-Type: application/json" -X POST "$IX/rest/IXServicePortIF/processOcr" -d @request.json -o ocr.json
U=$(jq -r '.result.recognizeFile.textData.stream.url' ocr.json)
curl -s -u "$AUTH" "$IX/rest/$U" -o positions.xml   # UTF-16 XML; the stream can be read only once
```

Jeder Befehl wurde gegen ELO ausgeführt; der Tab Textreader zeigt denselben Block.

**Direkte Konvertierung mit ABBYY FineReader (Word, HTML, RTF, Excel, ODT, Text).** Der Tab Textreader hat eine Karte *Direct conversion with ABBYY FineReader*: PDF oder Bild, Sprache und Formate wählen, und das Lab startet die **ABBYY FineReader Engine, die ELO für seinen Textreader installiert hat, auf der im Tab Connection gewählten Maschine**. Ein kleines Java-Programm (`scripts/abbyy/Convert.java`), gesendet von der Aktion `ps/actions/abbyy-convert.ps1`, startet die Engine vor Ort mit der Lizenzklasse von ELO, konvertiert, liefert die Dateien und löscht seine temporären Ordner. **Engine und Lizenz sind nicht Teil dieses Repositories** (Drittsoftware und eine ELO-OEM-Lizenz, und das Repository ist veröffentlicht): Sie werden dort gelesen, wo ELO sie installiert hat (`C:\ELO\...`). Nötig ist eine Maschine mit installiertem ELO und Textreader (nicht der Simulator). **Getestet** in der Test-VM: Eine einseitige Rechnung ergab DOCX, HTML, RTF und TXT in etwa 60 s (40 s davon für das Laden der Engine), eine Rechnung mit 12 Positionen ein DOCX mit einer Tabelle mit 18 Zeilen. Das ist das echte ABBYY-Ergebnis, genauer als die eigene Rekonstruktion des Labs (*Convert to Word, HTML and Markdown*), die auf jeder Maschine ohne Lizenz funktioniert.

Die Karte im Tab Textreader bietet dieselben Engines und Formate wie `/finereader.html`: die lokale Kopie in `vendor-abbyy` (zuerst gewählt, falls vorhanden) oder die Engine der ELO-Maschine, und auch Markdown. **Getestet** mit der lokalen Kopie: ein dreiseitiges englisches PDF (23 s, alle Seiten, eine Trennlinie zwischen den Seiten im Markdown) und ein gescanntes deutsches PDF ohne Textebene (8 s).

**An welche Mandanten kann ich im Tab Exchange folder senden?** Die Liste wird von der gewählten Maschine gelesen. Ein Mandant ohne den SmartBlock `StdXmlImport` wird angezeigt, ist aber nicht wählbar, weil sein Importer den Exchange-Ordner nie liest. Antwortet die Maschine nicht, werden nur `Invoice` und `Order` angeboten: Diese beiden sind getestet, die übrigen **nicht**.

**Eigenständig ausprobieren: `start_finereader.bat` / `start_finereader.sh`.** Sie starten das Lab (über `start.bat` / `start.sh`) und öffnen `/finereader.html`: PDFs oder Bilder hochladen, die Engine wählen, Word, HTML und Markdown (und RTF, Excel, ODT, Text) ankreuzen und die Ergebnisse herunterladen, mit Vorschau von Markdown und HTML. Die Engine ist entweder **eine lokale Kopie** im Ordner `vendor-abbyy` oder **eine Maschine mit ELO** (Schaltfläche *Check this machine*). `vendor-abbyy` wird von git ignoriert und darf nie eingecheckt werden: Es entsteht mit `powershell -ExecutionPolicy Bypass -File scripts\abbyy\copy-engine.ps1 [-VmName 'Contelo 25']` (etwa 2 GB: die Engine, die OCR-Worker-Jars von ELO mit den Lizenzdaten und das Java von ELO, kopiert von einer ELO-Maschine). **Getestet** mit der Kopie auf dem PC, der das Lab ausführt: 12 bis 30 s pro PDF, ohne laufende VM. Markdown ist kein ABBYY-Format: Es wird aus dem XML-Export von ABBYY geschrieben (Zeilen und Tabellen; **getestet**: Eine Rechnung mit 12 Positionen wurde zu einer Markdown-Tabelle; eine Tabelle, die mit Daten beginnt, erhält eine leere Kopfzeile, und Zeilen mit verbundenen Zellen werden zu Textzeilen). Die lokale Kopie und Hyper-V brauchen Windows; `start_finereader.sh` startet die Seite auch anderswo, dann ist aber nur eine von dort erreichbare Maschine nutzbar (**nicht getestet** unter Linux oder macOS).

### ELO for DATEV

**Wie ist DocXtractor an ELO for DATEV angebunden?** Über den **IX Importer**: Der Mandant `Invoice4Datev` sucht im Indexserver die Maske `Beleg` mit `DX_STATUS = Start` (**getestet**).

**Was braucht das Dokument?**

1. Einen **Container** (Ordner) mit der Maske `Beleg`.
2. Darin PDF oder TIFF mit einer Maske aus `ActiveDocuments` (`Freie Eingabe` oder `Basic Entry`).
3. Den Map-Wert `ACCOUNTING_DATEV_DOCTYPE` = `INCOMING` oder `OUTGOING`.
4. `DX_STATUS = Start`, **zuletzt** gesetzt.

Diese Werte stammen aus der Konfiguration eines Systems. Die eigenen prüfen.

**Was bedeuten die Statuswerte?**

| `DX_STATUS` | Bedeutung |
|---|---|
| `Start` | Wartet auf den Importer |
| `wird importiert` | Import begonnen (konfigurierter Standard; nicht beobachtet) |
| `in DX Verarbeitung` | DocXtractor hat das Dokument |
| `Done` | DocXtractor hat die Metadaten geschrieben |
| `Dokument kann nicht importiert werden` | Import fehlgeschlagen; Importer-Log lesen |
| `SKIPPED` | Der Workflow hat DocXtractor nicht genutzt |

**Was macht der Workflow vor dem Senden?** Der Analyse-Workflow prüft anhand von Dokumentart und Dateiendung, ob DocXtractor gilt, ermittelt Firma und Geschäftspartner über DATEV Connect und setzt `DX_STATUS = Start` (**Code**).

**Welche Daten kommen zurück?** Metadaten wie `ACCOUNTING_NUMBER`, `ACCOUNTING_DATE`, `ACCOUNTING_NET_AMOUNT`, `ACCOUNTING_TOTAL_AMOUNT`, `ACCOUNTING_CURRENCY_CODE` und `DX_DOC_CLASS` (**getestet**). Positionen einzelner Felder liefert dieser Kanal nicht.

**Warum bleibt der Kreditor bei DATEV leer?** In den ersten Tests gab es die Testkreditoren nicht in `DocXtractor_DB` (**getestet** per SQL). Mit Kreditoren aus den Stammdaten wurde ein Kreditor eingetragen, aber nicht immer der richtige.

**Wie funktioniert das Lernen bei DATEV?** Der Workflow `FormalCheck` erzeugt eine Lerndatei und setzt `DX_STATUS = DONE` (**Code**). Ein [Community-Beitrag](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(3F5DB89E-10AB-EB9B-946A-CB49EE1F0D53)>) beschreibt einen Fall, in dem `Done` vor der formellen Prüfung gesetzt wurde und die Lerndateien betraf.

**Lassen sich Rechnungen automatisch ohne Button importieren?** Der IX Importer braucht die beschriebene Containerstruktur. Eine [Community-Diskussion](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(67A13398-2317-1C8E-EA36-E010823EF2D7)>) behandelt den Weg über eine Automatisierungsregel: Sie muss nachbilden, was der Button setzt.

---

ELO und DocXtractor sind Produkte ihrer jeweiligen Inhaber. Dies ist ein unabhängiges Testwerkzeug und kein offizielles Produkt von ELO oder Insiders.
