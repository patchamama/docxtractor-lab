# ELO DocXtractor: Funktionsweise und Test

Umgebung: VM **Contelo 25** (Rechner `SRV01`), DocXtractor 6.0 in `C:\DocXtractorII_6`, ELO Indexserver 25.00.010. Tests am 30.11.2026.

Jede Aussage nennt ihre Quelle: **[getestet]** auf dieser VM ausgeführt, **[Code]** in installierten Skripten oder Konfiguration gelesen, **[Doku]** Handbuch oder Kurs von ELO / Insiders, **[Community]** Beitrag der ELO Community.

## 1. Überblick

```mermaid
flowchart LR
  subgraph Eingang
    EX[Exchange-Verzeichnis<br/>import.xml + Steuerdatei]
    IX[ELO Repository<br/>IX Importer]
    FL[ELO Flows<br/>eigenes Invoice-Skript]
    ML[E-Mail / Ordner<br/>Mailroom]
  end
  EX --> IMP
  IX --> IMP
  FL --> IMP
  ML --> IMP
  IMP[Importer] --> AN[Analyser<br/>OCR + Extraktion]
  AN --> VE{Alles sicher?}
  VE -- nein --> VER[Verifier / AutoVerifier]
  VE -- ja --> LM[LearnModule]
  VER --> LM
  LM --> EXP[Exporter]
  EXP --> XML[export.xml]
  EXP --> ELO[Metadaten in ELO]
  AN <--> MDB[(Matching-DB<br/>Kreditoren, Empfänger, Bestellungen)]
  LM --> MDB
```

| Komponente | Aufgabe |
|---|---|
| Activator | Windows-Dienst, Voraussetzung für den CoordinatorKernel [Doku] |
| CoordinatorKernel | Steuert Bildstapel und Komponenten, Logging. **Ohne ihn wird nichts verarbeitet** [Doku] |
| Importer | Liest Bildstapel aus seinem Eingangskanal [Doku] |
| Analyser | Bildvorverarbeitung, OCR, Klassifikation, Extraktion, Prüfung [Doku] |
| MatchingServer | Abgleich mit der Matching-DB [Doku] |
| Verifier / AutoVerifier | Nachbearbeitung unsicherer Felder [Doku] |
| LearnModule | Sammelt verifizierte Beispiele und leitet Regeln ab [Doku] |
| Exporter | Übergibt das Ergebnis [Doku] |

## 2. Mandanten dieser Installation

| Mandant | Eingang | Matching-DB | Teststand |
|---|---|---|---|
| `Invoice` | ELO Flows und seit dieser Änderung das Exchange-Verzeichnis | `DocXtractor_Matching_DB` | Exchange **[getestet]**; Flows **[Code]** |
| `Invoice4Datev` | ELO Repository (IX Importer) | `DocXtractor_DB` | **[getestet]** durchgängig |
| `InvoiceClassic` | ELO Repository (IX Importer) | `DocXtractor_Matching_Classic_DB` | Nicht getestet |
| `Order` | Exchange-Verzeichnis (Auslieferung) | `DocXtractor_Order_DB` | Import **[getestet]** (5 s); für Bestellungen gedacht |
| `Mailroom` | E-Mail und Dateiordner | `DocXtractor_Mailroom_DB` | Nicht getestet |

Außerdem: `DocXtractor_Control_DB` (Stapelsteuerung) und `DocXtractor_Result_DB` (Ergebnisse, Statistik, Logs) [Code][Doku].

## 3. Kanal A: Exchange-Verzeichnis (Standard-XML-Import)

Verzeichnis: `C:\DocXtractorII_6\<Mandant>\Exchange` (Eintrag `Import / ExchangeDirectory`) [Code].

### Schritte

1. Ordner `Exchange\<StackID>\` anlegen.
2. Dateien hineinkopieren (PDF, TIFF, XML).
3. `Exchange\<StackID>\import.xml` schreiben.
4. **Zuletzt** die leere Datei `Exchange\<StackID>.sf_import_start` anlegen. Das ist die **Steuerdatei** (Trigger).

```xml
<?xml version="1.0" encoding="UTF-8"?>
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="LAB_20261130_0" SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
```

| Attribut | Bedeutung |
|---|---|
| `Category` | Eingangskategorie aus `Config\Categories.xml` |
| `Priority` | 1 (höchste) bis 9 |
| `StackID` | Wie Ordner- und Steuerdateiname |
| `SubSystem` | Mandant |
| `DocID` | Images mit gleicher `DocID` bilden ein Dokument |
| `LocationID` | Datei relativ zum Stapelordner |

**Stapel:** entweder ein Stapel je Rechnung (zum Vergleichen empfohlen) oder mehrere `IMAGE` mit verschiedener `DocID` in einem Stapel.

### Zustände der Steuerdatei [Doku][getestet]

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

### Ergebnis

- **`export.xml`**: schreibt der Standard-XML-Export **nach** Analyse und Verifikation. Ein Stapel mit unsicherem Feld wartet im Verifier. In den Tests wurde **noch keine** `export.xml` beobachtet.
- **`lab_analysis_*.json`**: ergänzt dieses Lab bei `Invoice` direkt nach der Analyse, im selben JSON-Format wie für ELO Flows. **[getestet]**: 63 Felder, 43 mit Wert.

```json
{ "data": { "analyseresult": {
  "success": true, "subsystem": "Invoice", "documentClass": "Invoice/Default", "state": "ANALYSER",
  "fields": { "INV_AMOUNT": { "value": 774.69, "verified": true, "checkState": "OK",
              "geo": { "left": 2133, "top": 2268, "width": 99, "height": 31, "pageIndex": 0 } } },
  "tables": { "InvoiceItems": { "columns": ["..."], "rows": ["..."] } }
} } }
```

Feldpräfixe: `INV_` Rechnung, `INVI_` Positionen, `VE_` Kreditor, `RE_` Rechnungsempfänger, `TOP_` Zahlungsbedingungen.

## 4. Kanal B: ELO Flows (Mandant Invoice)

`Invoice` enthält eigene Skripte in `Invoice\Data\Custom\Databases` (`FlowsImporter.spl`, `FlowsExporter.spl`, `FlowsCommon.spl`), die Standardimport und -export überschreiben [Code]. Der Importer **fragt** ELO ab; ELO sendet nichts aktiv.

Basis-URL: `<IX ohne /ix>/plugin/de.elo.ix.plugin.proxy/flows/api/v1/trigger/com.elo.flows/ELOBase/v2/GenericQuery?trigger=<FlowId>`

| Eintrag `[Flows]` | Standardwert | Zweck |
|---|---|---|
| `FlowIdGetDocuments` | `DX_GET_DOCUMENTS` (hier `DX_GET_INVOICE`) | Offene Dokumente auflisten |
| `FlowIdLoadDocument` | `DX_LOAD_DOCUMENT` | Datei als Base64 liefern |
| `FlowIdWriteInfos` | `DX_WRITE_INFO` | Status und Task-ID schreiben |
| `FlowIdWriteMetaData` | `DX_FILL_INVOICE` | JSON-Ergebnis übergeben |
| `Category` | `Default` (hier `Invoice`) | Stapelkategorie |
| `SupportedDocFormats` | `pdf;tif;tiff` | Formate |

```mermaid
sequenceDiagram
  participant DX as Importer / Exporter
  participant F as ELO Flows
  participant E as ELO Repository
  loop jeder Importer-Zyklus
    DX->>F: POST GenericQuery?trigger=DX_GET_INVOICE
    F->>E: offene Dokumente suchen
    F-->>DX: singleFlowResult.data.data.documents.sords
  end
  DX->>F: LoadDocument { data: { guid } }
  F-->>DX: data.data.file (Base64) + fileExtension
  DX->>F: WriteInfos DX_STATUS=IMPORTER
  DX->>F: WriteInfos DX_TASK_ID=StackID
  Note over DX: Analyser, Verifier, LearnModule
  DX->>F: WriteInfos DX_STATUS=ANALYSER / VERIFIER / LEARNMODULE / EXPORTER
  DX->>F: WriteMetaData (JSON analyseresult)
  DX->>F: WriteInfos DX_STATUS=DONE
```

Der Status steht im **Aspekt** `DOCXTRACTOR` des Dokuments, Felder `DX_STATUS` und `DX_TASK_ID`. Werte: `IMPORTER`, `ANALYSER`, `VERIFIER`, `LEARNMODULE`, `EXPORTER`, `DONE`, `COORDINATOR`, `IMPORT_ERROR`, `EXPORTER_ERROR` [Code]. Die mitgelieferte Testfunktion setzt den Startwert `START`.

**Nicht getestet:** Über diesen Kanal wurde kein Dokument gesendet, die Flow-Definitionen in ELO wurden nicht geprüft. Der Vertrag stammt von der DocXtractor-Seite.

## 5. Kanal C: ELO for DATEV (Invoice4Datev, IX Importer)

Das Gegenstück zu Flows bei ELO for DATEV ist der **IX Importer**: DocXtractor sucht direkt im Indexserver [Code][getestet].

Suche: Maske `Beleg`, Feld `DX_STATUS` = `Start`, maximal 10 Treffer.

```mermaid
sequenceDiagram
  participant A as Absender (Workflow oder Lab)
  participant E as ELO Indexserver
  participant DX as Invoice4Datev
  A->>E: Ordner mit Maske Beleg
  A->>E: Unterdokument (Freie Eingabe) mit PDF/TIFF
  A->>E: Map ACCOUNTING_DATEV_DOCTYPE = INCOMING
  A->>E: DX_STATUS = Start
  DX->>E: ixFindSORD(Beleg, DX_STATUS, Start)
  DX->>E: Unterdokument herunterladen
  DX->>E: DX_STATUS = in DX Verarbeitung
  Note over DX: Analyse und Stammdatenabgleich
  DX->>E: Metadaten ACCOUNTING_* und DX_STATUS = Done
```

Geprüfte Bedingungen:

- **Container-Modus** (`ContainerMode=1`): Der Treffer ist ein Ordner; importiert werden nur Unterdokumente mit Masken aus `ActiveDocuments` (`Freie Eingabe;Basic Entry`).
- Der **Map-Wert** `ACCOUNTING_DATEV_DOCTYPE` muss `INCOMING` oder `OUTGOING` sein. Sonst meldet `DATEV.spl` `Assertion failed: invoiceType IN SET('INCOMING', 'OUTGOING')` und der Status wird `Dokument kann nicht importiert werden`.
- `DX_STATUS` **zuletzt** setzen.

Testergebnis (`Done` nach 20 s):

| Metadatum | Wert |
|---|---|
| `ACCOUNTING_NUMBER` | 732324 |
| `ACCOUNTING_DATE` | 20251208 |
| `ACCOUNTING_DUE_DATE` | 20251222 |
| `ACCOUNTING_DELIVERY_DATE` | 20251122 |
| `ACCOUNTING_NET_AMOUNT` | 651.00 |
| `ACCOUNTING_TOTAL_AMOUNT` | 774.69 |
| `ACCOUNTING_CURRENCY_CODE` | EUR |
| `DX_DOC_CLASS` | Accounting/Incoming |

Nummer und Beträge stimmen mit dem Ergebnis von `Invoice` für dieselbe Rechnung überein. Kreditoren- und Firmendaten blieben leer; sie hängen von den DATEV-Stammdaten in der Matching-DB ab (Hypothese, Datenbankinhalt nicht geprüft).

Bei DATEV wird das Ergebnis **nach der Analyse** geschrieben, der spätere Export ist deaktiviert (`ixOnExporterExportDocument() { }`) [Code]. Zum Lernen beschreibt ein Community-Beitrag Lerndateien aus `sol.datev.accounting.ix.functions.CreateLearningFile`, die der AutoVerifier verarbeitet [Community].

### Test mit curl

```bash
# ELO_USER and ELO_PASSWORD come from your shell; never write them into scripts.
IX="http://<vm-ip>:9090/ix-Contelo/rest/IXServicePortIF"
curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/findFirstSords" \
  -d '{"findInfo":{"findByIndex":{"maskId":"Beleg"}},"max":5,"sordZ":{"bset":"72057594037927935"}}'

curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/checkoutSord" \
  -d '{"objId":"<id>","editInfoZ":{"bset":"0","sordZ":{"bset":"72057594037927935"}},"lockZ":{"bset":"0"}}'
```

Reihenfolge beim Senden: `createSord`, `checkinSord`, `createDoc`, `checkinDocBegin`, Upload auf die gelieferte URL, `checkinDocEnd`, `checkinMap`, `checkoutSord`, `checkinSord`. Der Tab **ELO / DATEV** zeigt jede Anfrage als `curl`.

> Der Upload an den Document Manager muss **die Dateibytes** als Body senden. Bei `multipart` speichert ELO die HTTP-Hülle als Dokument, und DocXtractor meldet `File not supported`.

## 6. ELO Textreader

Der Textreader erzeugt den **Volltext** eines archivierten Dokuments. Rechnungsfelder extrahiert er nicht.

```mermaid
flowchart LR
  A[Datei] --> B[Ablage in ELO] --> C[ELO Textreader] --> D[fulltextContent .txt] --> E[Download]
```

Die App legt in `DocXtractor Lab/Textreader` ab, fragt `checkoutDoc` ab, bis `fulltextContent` existiert, und lädt ihn herunter **[getestet]** (PDF mit Textebene). Für echte OCR-Bewertung einen Scan verwenden.

`processOcr` existiert ebenfalls und liefert Sprachen und Seitenmaße **[getestet]**, der Ergebnisstrom kam über REST jedoch leer an, daher nutzt die App ihn nicht. Dokumentiertes Binärformat: Kopf `EOCR`, je Zeichen Text, Koordinaten und Konfidenz [Doku].

## 7. Lernen, Kreditoren und Datenbank

### Wie gelernt wird [Doku]

- Das **LearnModule** läuft vor dem Export auf **manuell korrigierten oder bestätigten** Dokumenten.
- Beispiele stehen in `SF_LEARN_SAMPLES`, Regeln in `SF_LEARN_RULES` (Matching-DB).
- Gelernt werden Feldpositionen, Inhalte, Layout und Suchschwellen.
- `LearnMode` wählt: lernen und anwenden, nur lernen, nur anwenden oder keines.
- Bei `Invoice` ist der **Lernschlüssel** `VE_VENDOR_NO` aus `SFI_VENDOR`; Regeln gelten also je Kreditor.

```mermaid
flowchart LR
  ERP[ERP / DATEV / SAP] -->|MatchingDBImporter, ERP Datatransfer| V[(SFI_VENDOR)]
  V --> AN[Analyser]
  AN --> VER[Verifikation]
  VER --> LM[LearnModule]
  LM --> S[(SF_LEARN_SAMPLES)] --> R[(SF_LEARN_RULES)] --> AN
```

### Werden neue Kreditoren angelegt?

**Lernen ist nicht dasselbe wie das Anlegen eines Kreditors.** In den geprüften Quellen kommen die Kreditoren in `SFI_VENDOR` per Import aus dem führenden System (ERP, DATEV). Unbekannte oder einmalige Lieferanten laufen über **CPD** (`CPD.spl`) [Code]. ELO Invoice kennt zudem einen Flow (`DX_FILL_INVOICE_WITH_ERP`) zum Anlegen neuer Kreditoren [Community]. Ein Beleg dafür, dass DocXtractor selbstständig Kreditoren in die Matching-DB schreibt, wurde nicht gefunden.

### Relevante Tabellen [Code]

| Tabelle | Erwarteter Inhalt |
|---|---|
| `SFI_VENDOR` (und `_INCOMING`, `_OUTGOING`) | Kreditoren |
| `SFI_RECIPIENT` (und Varianten) | Empfänger / Gesellschaften |
| `SFI_BANK` | Banken |
| `SFI_ORDER`, `SFI_ORDER_ITEM` | Bestellungen und Positionen |
| `SFI_VAT_RATES`, `SFI_COUNTRY` | Referenzdaten |
| `SFI_LEARNKEY`, `SFI_LEARN_TOP` | Lernschlüssel und Schwellen |
| `SF_LEARN_SAMPLES`, `SF_LEARN_RULES` | Beispiele und Regeln |
| `sf_log` | Logs und Statuswechsel (Result-DB) |
| `sf_exported_docs` | Exportierte Dokumente |

**Prüfstand:** am 2026-12-01 per SQL geprüft (`SELECT`). Vor dem Lerntest waren die Lerntabellen von `Invoice` und `Invoice4Datev` leer; `InvoiceClassic` hatte 5 Samples und 3 Regeln, `Order` 20 und 13, `Mailroom` 8 und 8 **[getestet]**.

```sql
SELECT TOP (50) * FROM DocXtractor_Matching_DB.dbo.SFI_VENDOR;
SELECT TOP (50) * FROM DocXtractor_Matching_DB.dbo.SF_LEARN_RULES;
SELECT TOP (50) stack_id, logtime, message FROM DocXtractor_Result_DB.dbo.sf_log WHERE logname = 'StackState' ORDER BY logtime DESC;
```

## 8. Stammdaten per HTTP (ERP Datatransfer)

Ein `shell2http`-Dienst **[Code]**: Port 6060 für `Invoice`, 6061 für `Mailroom`. Er lädt **Abgleichdaten**, keine Rechnungen. Ohne Anmeldung antwortet er mit `401` **[getestet]**.

| Methode und Pfad | Aktion |
|---|---|
| `POST /insert`, `/insertDB` | Daten einfügen |
| `POST /update` | Aktualisieren |
| `POST /delete`, `/deleteAll` | Löschen (**destruktiv**) |
| `GET /status`, `/lastError` | Status |

```bash
curl -u "$DX_ERP_USER:$DX_ERP_PASSWORD" "http://<vm-ip>:6060/status"
curl -u "$DX_ERP_USER:$DX_ERP_PASSWORD" -F "uplfile=@vendors.csv" "http://<vm-ip>:6060/insert"
```

Das zweite Beispiel ist aus der Befehlszeile des Dienstes abgeleitet und wurde nicht ausgeführt; das Dateiformat beschreibt die Doku zum ERP Datatransfer. **Sicherheitshinweis:** Das Dienstkennwort ist in der Windows-Prozessliste sichtbar. Ändern und den Portzugriff einschränken.

## 9. Weitere Kanäle und neue Typen

- **E-Mail-Import** (`MailImport`) und **SimpleFileImporter** sind bei `Mailroom` aktiv. Nicht getestet.
- Sind E-Mail-Import und Standard-XML-Import gemeinsam aktiv, jeden Importer mit `-SPLImport <Modus>` einschränken [Doku].

### Neue Dokumentklasse

1. **DocumentManager** für den Mandanten öffnen.
2. Klasse anlegen (Kopie von `Default` oder `Base`); Klassifikation, Felder, Tabellen, Prüfungen und Lernschlüssel definieren.
3. Zu exportierende Felder markieren.
4. Bei neuer Eingangskategorie `Categories.xml` anpassen.
5. Nur im **Custom**-Zweig ändern; Produktdateien sind signiert.
6. CoordinatorKernel neu starten oder im Coordinator „Mandanten aktualisieren“.

### Neuer Eingangskanal

1. SmartBlock aktivieren (DocumentManager). Lizenz prüfen.
2. Einträge im Configurator setzen.
3. Prüfen, ob ein **Custom**-Skript `OnImporterImportStack` überschreibt: Das kann den Kanal abschalten (so war es bei `Invoice`).
4. Neu starten und mit einem einzigen Dokument testen.

Ein **neuer Mandant** braucht eigenes Exchange-Verzeichnis, Matching-DB, Komponenten und Lizenz [Doku].

### Neuer Tab in der App

Funktion in `public/app.js` ergänzen (Liste `TABS`) und Route in `server.mjs`. Für Arbeiten auf dem Host ein Skript unter `ps/actions/` anlegen.

## 10. Lizenz

Verzeichnis: `C:\DocXtractorII_6\System\Config\License` [getestet].

| Angabe | Wert |
|---|---|
| Typ | Demo SF6 |
| Ablauf | 30.03.2027 22:00 UTC |
| Seiten pro Tag | **50** |
| Import & Export XML | Enthalten |
| `E-Invoice Documents` | 0 |

Der Tab **License** liest die aktuelle Datei, prüft eine neue (Produkt, Signatur vorhanden, Ablauf), sichert nach `C:\DocXtractorLab-backup` und ersetzt sie. Die Signatur prüft DocXtractor beim Start. Der Austausch wurde auf der VM **nicht ausgeführt**. Typischer Fehler: `No license available for product 'SF6.0'. (COM19813)`.

## 11. Logs und Diagnose

- Windows-Protokoll **Anwendung**, Quelle `smartFIX`.
- `.sfl`-Dateien in `System\Log\<Server>\`. Standard je Komponente ist **`NoLog`**; in `System\Config\Components.cfg` auf `DetailTS` ändern und neu starten [Community][getestet].
- Der CoordinatorKernel protokolliert auch in die Result-DB [Doku].
- `DetailTS`-Dateien wachsen schnell und können Rechnungsdaten enthalten. Danach wieder auf `NoLog` stellen.

| Symptom | Auf dieser VM gefundene Ursache |
|---|---|
| Steuerdatei bleibt liegen | SmartBlock `StdXmlImport` fehlte **und** ein Custom-Skript überschrieb den Importer |
| `Dokument kann nicht importiert werden` + `File not supported` | `multipart`-Upload als Dokument gespeichert |
| Gleicher Status + `invoiceType IN SET(...)` | Map `ACCOUNTING_DATEV_DOCTYPE` fehlt |
| CoordinatorKernel startet nicht | Keine Lizenz verfügbar |

## 12. Änderungen auf der VM und Rückbau

Sicherungen: `C:\DocXtractorLab-backup\20261130-110700`.

| Änderung | Datei |
|---|---|
| SmartBlocks `StdXmlImport`, `StdXmlExport` | `Invoice\Data\Custom\Databases\Blocks.xml` |
| Zuerst Exchange, sonst Flows | `FlowsImporter.spl` |
| Standardexport für Stapel ohne `$ArchivId` | `FlowsExporter.spl` |
| Analyse-JSON für Exchange-Stapel | `FlowsExporter.spl`, `Slotfunctions.spl` |
| Kein Flows-Aufruf ohne `guid` | `FlowsCommon.spl` |
| Logging `DetailTS` für Importer/Exporter von Invoice und Invoice4Datev sowie die Analyser | `System\Config\Components.cfg` |

Rückbau: `Invoice\CustomDatabases`, `Invoice\Blocks.xml` und `Components.cfg` aus der Sicherung wiederherstellen und `smartFIX CoordinatorKernel` neu starten. Der Flows-Pfad bleibt im Code erhalten, wurde aber nach der Änderung **nicht erneut getestet**.

Angelegte Testdaten: Stapel `CLAUDETEST_*` und `CODEXTEST_*` in den Exchange-Verzeichnissen und in ELO der Ordner `DocXtractor Lab` (inklusive Fehlversuchen).

## 13. Nutzung der App

1. `cd docxtractor-lab` und `npm install`.
2. Datei `.env` anlegen (von Git ignoriert) mit den Schlüsseln aus `README.md`.
3. `npm start`, dann `http://127.0.0.1:5200` öffnen.
4. Als Hyper-V-Administrator ausführen (PowerShell Direct).

| Tab | Zweck |
|---|---|
| Connection | Installationen erkennen; Dienste, Komponenten, Mandanten |
| Exchange folder | Rechnungen senden; Ordner, `import.xml`, Steuerdatei, Wartezeit, Ergebnis |
| ELO / DATEV | Über ELO senden und `curl`-Anfragen ansehen |
| Textreader | Volltext |
| Watcher | Beobachten, was ein anderes System sendet, und Beispiele sichern |
| Compare | Ergebnisse vergleichen |
| Database, License, Logs | Betrieb |
| Test invoices | Fünf Referenzrechnungen und ein Generator, erwartet gegen erhalten |
| Workflows | Masken, Workflows, Knoten und Buttons ermitteln |

## 14. Workflows, Masken und Buttons

Vollständige Diagramme der wichtigsten Workflows: [workflows.de.md](workflows.de.md), in der App auch unter **Documentation → Workflow diagrams**.

Aus diesem Repository gelesen **[getestet]**: 117 Masken, 346 Workflowvorlagen, 85 Menüband-Buttons als `Action definition`. Der Tab **Workflows** wiederholt die Suche und zeichnet jeden Workflow mit hervorgehobenen beteiligten Knoten.

### Masken mit DocXtractor-Feldern

| Maske | Felder | Verwendung |
|---|---|---|
| `Beleg` | `DX_STATUS`, `DX_DOC_CLASS`, `ACCOUNTING_DATACOLLECTION` | ELO for DATEV; danach sucht `Invoice4Datev` |
| `Receipt Document` | dieselben | ELO for DATEV (englischer Name; hier nicht als `DocMask` des Importers konfiguriert) |
| `Eingangsrechnung` | `DX_STATUS`, `DX_DOC_CLASS`, `INVOICE_DATACOLLECTION` | ELO Invoice |
| `Incoming Invoice` | dieselben | ELO Invoice; konfigurierte `DocMask` von `Invoice` |

Alle vier erlauben Ordner und Dokumente.

### Ist eine bestimmte Maske nötig?

| Kanal | Voraussetzung |
|---|---|
| IX Importer (`Invoice4Datev`) | **Ja.** Das Objekt braucht die Maske aus `[IXImporter] DocMask` (`Beleg`) und `DX_STATUS=Start`. Im Container-Modus brauchen Unterdokumente eine Maske aus `ActiveDocuments` (`Freie Eingabe`, `Basic Entry`), dazu die Map `ACCOUNTING_DATEV_DOCTYPE` |
| ELO Flows (`Invoice`) | Der Flow `DX_GET_INVOICE` wählt aus; der Status liegt im Aspekt `DOCXTRACTOR`. Seine internen Kriterien wurden nicht geprüft |
| Exchange-Verzeichnis | **Nein.** Es zählen nur `import.xml`, `Category` und `SubSystem` |
| Textreader | Keine DX-Felder nötig; er verarbeitet den Volltext archivierter Dokumente |

Der IX Importer verlangt keinen bestimmten Ordner: Er sucht nach Maske und Status im gesamten für seinen Benutzer sichtbaren Repository. Die Ablageorte bestimmen die Workflows der Lösung.

### Wer ruft wen auf

```mermaid
flowchart TD
  IB[sol.invoice.Base<br/>und BaseMitFlows] --> IA[sol.invoice.Base.Analysis]
  IA --> M{NewDxExportMode?}
  M --> S1[SET: DX_STATUS Start<br/>IX Importer]
  M --> S2[DocXtractor export<br/>sol.connector_dx.Export, subsystem Invoice<br/>Exchange-Verzeichnis]
  S1 --> W1[DocXtractor response<br/>wartet auf INVOICE_DATACOLLECTION = DocXtractor]
  S2 --> W1
  DB[sol.datev.accounting.Base<br/>und BaseMitFlows] --> DA[sol.datev.accounting.Base.Analysis]
  DA --> C1[DocXtractor installed?<br/>enabled by documentType?]
  C1 --> E1[Firma und Geschäftspartner aus DATEV Connect]
  E1 --> S3[SET: DocXtractor status Start]
  S3 --> W2[DocXtractor response<br/>wartet auf ACCOUNTING_DATACOLLECTION = DocXtractor]
  DB --> FC[sol.datev.accounting.Base.FormalCheck]
  FC --> L[LEARNFILE: Create Learnfile<br/>Lernrückmeldung]
  L --> DONE[DX_STATUS = DONE]
```

Das Diagramm fasst die beteiligten Knoten zusammen; die vollständige Reihenfolge zeigt der Tab Workflows. Bei ELO for DATEV entscheidet `DocXtractor enabled by documentType` nach `ACCOUNTING_TYPE` und den Endungen `pdf, jpg, jpeg, tif, tiff`; sonst wird der Status `SKIPPED` [Code].

**Verträge und andere Dokumente:** Keine der durchsuchten Vorlagen sendet Verträge oder andere Dokumentarten an DocXtractor. Es erscheinen nur die Rechnungslösungen (`sol.invoice`, `sol.datev.accounting`). Der Textreader braucht keinen Workflow.

### Buttons für den Eingang

- Die `Action definition`-Buttons der Registerkarte **DATEV** dienen der Verwaltung (Firmenordner, Sperren, Konfiguration). **Keiner der gefundenen startet direkt einen Workflow, der an DocXtractor sendet** [getestet].
- Üblich ist **„Beleg ablegen“** bei ELO for DATEV [Community] und **„Rechnung ablegen“** bei ELO Invoice [Community]: Sie legen den Container mit Maske an und starten den Basis-Workflow. Es sind Client-Skripte, die der Scanner nicht erkennt. Ihr Code wurde hier nicht geprüft.
- ELO kann einer Maske auch einen Standardworkflow zuweisen, der bei der Ablage startet [Doku]. Ob diese vier Masken einen haben, wurde nicht geprüft.

> Das Anlegen des Ordners mit Maske und `DX_STATUS=Start` (wie in dieser App) löst DocXtractor aus, **startet aber nicht** den ELO-Geschäftsworkflow.

## 15. Testrechnungen und Ergebnisse

`samples/` enthält 5 Rechnungen mit erwartetem JSON (`npm run samples` erzeugt sie mit aktuellen Daten neu). Die App erzeugt sie immer relativ zu heute. `npm run suite -- docxtractor textreader elo` wiederholt die Messung bei laufender App.

Messung vom 30.11.2026 **[getestet]** (ein Lauf je Rechnung):

| Fall | DocXtractor `Invoice` | `Invoice4Datev` | Textreader |
|---|---|---|---|
| 1 bekannter Kreditor, 19 % | 15/17 | 6/7 | 13/13 |
| 2 unbekannter Kreditor, 7 % | 10/17 | 6/7 | 13/13 |
| 3 gemischte USt 19 % und 7 % | 9/20 | 6/7 | 14/14 |
| 4 zwölf Positionen | 10/17 | 6/7 | 13/13 |
| 5 Gutschrift | 10/17 | 5/7 | 13/13 |

Beobachtungen:

- **Lieferdatum:** in keinem Fall erkannt (`0000` bei `Invoice`, leer bei DATEV). Das kann am Layout dieser Testrechnungen liegen.
- **Unbekannter Kreditor (2, 3, 4):** Die `VE_*`-Felder bleiben leer. Kreditorendaten stammen offenbar aus dem Stammdatenabgleich.
- **Bekannter Kreditor (1):** Zurückgegeben wird die IBAN des bekannten Datensatzes, **nicht die gedruckte**. Relevant für Betrugsprüfungen.
- **Gemischte USt (3):** `Invoice` las nur den 19-%-Anteil (netto 318,80, brutto 379,37 statt 452,72). Bei DATEV stimmten Netto und Brutto.
- **Gutschrift (5):** `INV_CREDIT_NOTE` wurde nicht gesetzt und **ein falscher vorhandener Kreditor** zugeordnet. Ein Fehltreffer, der immer geprüft werden muss.
- **Textreader 100 %:** Diese PDFs haben eine Textebene, das **misst keine OCR-Qualität**. Dafür Scans verwenden.
- DocXtractor lernt aus diesen Läufen nicht, weil keiner verifiziert wurde oder das LearnModule durchlief.

## 16. Elektronische Rechnungen: XML und ZUGFeRD

Die App erzeugt jede Rechnung als PDF, XML (Cross Industry Invoice, die CII-Syntax der XRechnung) und als Hybrid-PDF im ZUGFeRD-Stil. Der Tab **Viewer** öffnet PDF, CII- oder UBL-XML und das eingebettete XML. Keine Prüfung gegen das offizielle Schema oder Schematron; PDF/A-3-Konformität wird nicht behauptet.

Tests am 30.11.2026, eine Rechnung je Format **[getestet]**:

| Format | DocXtractor `Invoice` (Exchange) | Textreader |
|---|---|---|
| PDF | 15/17 | 13/13 in der früheren Messung |
| ZUGFeRD | Importiert und extrahiert das XML, klassifiziert aber `Invoice/Reject_eInvoice`: 0/17 | Kein Ergebnis (nicht schlüssig) |
| Reines XML | Importfehler `COM17811`: unbekanntes Format | Kein Ergebnis (nicht schlüssig) |

- Warum ZUGFeRD abgelehnt wird, ist offen. Ungeprüfte Hypothesen: Die Lizenz nennt `E-Invoice Documents = 0`, oder die Testrechnungen bestehen die Konformitätsprüfung nicht.
- Der Standard-XML-Import dieses Mandanten akzeptiert reines XML nicht als Image. Andere Eingänge (E-Mail, Flows) wurden nicht mit XML getestet.
- **Unterstützt der Textreader XRechnung-XML? Das lässt sich nicht sagen.** Zu diesem Zeitpunkt lieferte er auch für eine **Kontroll-PDF** keinen Text (früher am Tag 4 s) und erholte sich nach Neustart von `ELO-Textreader-1` nicht. Wiederholen, sobald die Volltextverarbeitung wieder läuft.

## 17. Blockiert DocXtractor Rechnungen unbekannter Firmen?

**Er lehnt sie nicht ab, sie laufen aber nicht von selbst durch** **[getestet]**.

Test mit unbekanntem Kreditor **und** Empfänger: `success=true`, `invalid=false`, Klasse `Invoice/Default`. Nummer, Datum und Beträge erkannt und bestätigt. Kreditor und Empfänger (`VE_*`, `RE_*`, deren Nummern) blieben **leer und unbestätigt**. 60 Sekunden später kein Export.

- Der Stapel wartet vermutlich auf manuelle Verifikation oder Stammdaten [Doku]; im Coordinator nicht geprüft.
- Bei unbekanntem Kreditor erreichte `Invoice4Datev` `Done` mit Nummer und Beträgen, ohne Kreditorendaten.
- Beobachtetes Risiko: Bei der Gutschrift wurde **ein anderer vorhandener Kreditor** zugeordnet.

## 18. Lernt DocXtractor, und wie?

**Er speichert Lerndaten, sobald ein Dokument verifiziert wird [getestet]. Eine bessere Extraktion wurde danach nicht beobachtet.**

### Der Mechanismus in ELO for DATEV [Code]

1. Nach der formellen Prüfung erzeugt der ELO-Workflow `sol.datev.accounting.Base.FormalCheck` aus den Metadaten eine Lerndatei (Vorlage `sol.datev.accounting/Configuration/Templates/LearnFile`).
2. Die Datei `<GUID des ELO-Dokuments>.xml` gelangt nach `Invoice4Datev\AutoVerifier`.
3. Die Komponente `AutoverifierInvoiceDatev` (`AutoVerifier.spl`) simuliert den Verifier: Sie findet den Stapel über die GUID, schreibt jeden Wert in sein Feld (bei Angabe mit Position), markiert alle Felder als verifiziert und schickt den Stapel zum Exporter.
4. Das `LearnModule` aktualisiert danach `SF_LEARN_SAMPLES` und `SF_LEARN_RULES`.

Ist die Datei nicht verwendbar, wird sie mit Endungen wie `_invalid`, `_no_stack_available` oder `_cannot_be_processed` umbenannt. Stapel, die länger als `MaxAgeImageStack` Tage in `Verifier` bleiben, werden automatisch abgewiesen.

### Versuch [getestet]

| Schritt | Ergebnis |
|---|---|
| Vorher | `DocXtractor_DB`: 0 Samples, 0 Regeln; alle Teststapel warten in `Verifier` |
| Erste Lerndatei | Nach etwa 5 s verarbeitet; Stapel aus der Control-DB verschwunden; 3 Samples und 2 Regeln, Schlüssel `<Mandant>_<Kreditor>` und `$Default` |
| Zweite, gleicher Kreditor | Gleiche Zeilenzahl, Inhalt aktualisiert |
| Weitere Rechnung dieses Kreditors | Keine Änderung: Kreditor leer, Rechnungsnummer abgeschnitten |
| Zweiter Kreditor: `ELO Academy GmbH` beigebracht | Neuer Schlüssel gespeichert; die nächste Rechnung wurde weiter `ELO Akademie GmbH` zugeordnet, einem anderen Kreditor mit derselben Straße |
| Tab Learning: vergessen und wiederherstellen | Inhalt (SHA-256) und Zeitstempel identisch mit dem Original |

**Nicht geprüft:** warum sich die Extraktion nicht änderte, der wirksame `LearnMode` (0 aus, 1 lernen und anwenden, 2 nur lernen, 3 nur anwenden) und das Lernen in `Invoice` ohne AutoVerifier-Ordner. Dass die doppelten Kreditorensätze (81600 und 8160000) den ersten Fall erklären, ist nur eine Hypothese.

Der Tab **Learning** der App wiederholt den Versuch.

## 19. Simulator

Zum Testen ohne VM und Lizenz. Im Tab **Simulator** "Use the simulator as target" wählen; alle Sende-Tabs nutzen ihn dann. Separat überwacht `npm run simulator` die Exchange-Verzeichnisse und stellt den simulierten Indexserver unter `http://127.0.0.1:5300/ix-sim` bereit.

- Verzeichnisprotokoll: gleiche Steuerdateien, `import.xml` und Ergebnis-JSON.
- ELO: nur die REST-Operationen dieser App; kein vollständiger Indexserver, kein `processOcr`, keine ELO Flows.
- Keine Simulation von Verifikation, Lernen, `export.xml` oder Bild-OCR.
- Formatprüfung: fehlende oder unbekannte Schlüssel in der **Antwort des Anbieters** und im Endergebnis (63 Felder und 3 Tabellen aus einem echten Ergebnis).
- Verträge nutzen ein Schema **nur des Simulators** (`CON_*`).

| Anbieter | Hinweise | Stand |
|---|---|---|
| `rules` | CII-XML und ZUGFeRD, ohne KI | **[getestet]**: 5/5 je Format |
| Anthropic | Messages API, akzeptiert PDF | nur mit simulierten Antworten |
| OpenAI | Chat Completions, akzeptiert PDF | nur mit simulierten Antworten |
| Ollama | lokal, erhält Text | nur mit simulierten Antworten |

`.env`: `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. **Bei einem externen LLM verlässt das ganze Dokument Ihr Netz.**

## 20. Vorfall beim Testen und Behebung

Nach dem Aktivieren des Exchange-Verzeichnisses bei `Invoice` brachte eine ZUGFeRD-Rechnung Importer und Analyser für einen großen Teil einer Stunde in eine **Neustartschleife**.

- Ursache: `checkCoordinatorStacks` (Flows-Skript) setzte `$ArchivId` voraus, die Ordnerstapel nicht haben. Zudem scheiterte eine vorhandene Zeile bei der Klasse `Reject_eInvoice` ohne Feld `VE_NAME`.
- Behebung: drei Absicherungen in `FlowsImporter.spl` und `Slotfunctions.spl`.
- Beim ersten Versuch wurde eine UTF-8-Datei falsch kodiert gespeichert, `Invoice` startete einige Minuten nicht; wiederhergestellt und mit erhaltener Kodierung erneut angewendet.
- Endzustand: Analyser stabil; der Importer startet neu, **wenn ELO Flows nicht innerhalb von 10 s antwortet** (Verhalten des Flows-Skripts).
- Die `.spl`-Dateien sind **UTF-8 mit BOM**; beim Bearbeiten beibehalten.
- Sicherung davor: `Invoice\before-loopfix-155237` unter `C:\DocXtractorLab-backup\20261130-110700`.
