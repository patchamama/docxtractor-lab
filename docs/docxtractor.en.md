# ELO DocXtractor: how it works and how to test it

Environment: VM **Contelo 25** (computer `SRV01`), DocXtractor 6.0 in `C:\DocXtractorII_6`, ELO Indexserver 25.00.010. Tests run on 2026-11-30.

Every statement carries its source: **[tested]** run on this VM, **[code]** read in the installed scripts or configuration, **[docs]** ELO / Insiders manual or course, **[community]** ELO Community post.

## 1. Overview

```mermaid
flowchart LR
  subgraph Intake
    EX[Exchange folder<br/>import.xml + trigger]
    IX[ELO repository<br/>IX Importer]
    FL[ELO Flows<br/>custom Invoice script]
    ML[E-mail / folder<br/>Mailroom]
  end
  EX --> IMP
  IX --> IMP
  FL --> IMP
  ML --> IMP
  IMP[Importer] --> AN[Analyser<br/>OCR + extraction]
  AN --> VE{All certain?}
  VE -- no --> VER[Manual Verifier / AutoVerifier]
  VE -- yes --> LM[LearnModule]
  VER --> LM
  LM --> EXP[Exporter]
  EXP --> XML[export.xml]
  EXP --> ELO[Metadata in ELO]
  AN <--> MDB[(Matching DB<br/>vendors, recipients, orders)]
  LM --> MDB
```

| Component | Role |
|---|---|
| Activator | Windows service, required to start the CoordinatorKernel [docs] |
| CoordinatorKernel | Controls stacks and components, collects logs. **Nothing is processed without it** [docs] |
| Importer | Reads stacks from its intake channel [docs] |
| Analyser | Pre-processes images, runs OCR, classifies, extracts, validates [docs] |
| MatchingServer | Matches data against the Matching DB [docs] |
| Verifier / AutoVerifier | Review of uncertain fields [docs] |
| LearnModule | Collects verified samples and derives rules [docs] |
| Exporter | Delivers the result [docs] |

## 2. Subsystems of this installation

| Subsystem | Intake | Matching DB | Test status |
|---|---|---|---|
| `Invoice` | ELO Flows and, since this change, the Exchange folder | `DocXtractor_Matching_DB` | Exchange **[tested]**; Flows **[code]** |
| `Invoice4Datev` | ELO repository (IX Importer) | `DocXtractor_DB` | **[tested]** end to end |
| `InvoiceClassic` | ELO repository (IX Importer) | `DocXtractor_Matching_Classic_DB` | Not tested |
| `Order` | Exchange folder (as delivered) | `DocXtractor_Order_DB` | Import **[tested]** (5 s); meant for orders |
| `Mailroom` | E-mail and simple folder | `DocXtractor_Mailroom_DB` | Not tested |

Also: `DocXtractor_Control_DB` (stack control) and `DocXtractor_Result_DB` (results, statistics, logs) [code][docs].

## 3. Channel A: Exchange folder (Standard XML Import)

Folder: `C:\DocXtractorII_6\<subsystem>\Exchange` (entry `Import / ExchangeDirectory`) [code].

### Steps

1. Create `Exchange\<StackID>\`.
2. Copy the files into it (PDF, TIFF, XML).
3. Write `Exchange\<StackID>\import.xml`.
4. **Last**, create the empty file `Exchange\<StackID>.sf_import_start`. This is the **trigger**.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="LAB_20261130_0" SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
```

| Attribute | Meaning |
|---|---|
| `Category` | Intake category from `Config\Categories.xml` |
| `Priority` | 1 (highest) to 9 |
| `StackID` | Same as the folder and trigger name |
| `SubSystem` | Subsystem |
| `DocID` | Images with the same `DocID` form one document |
| `LocationID` | File relative to the stack folder |

**Batches:** either one stack per invoice (best for comparing) or several `IMAGE` elements with different `DocID` in one stack.

### Trigger states [docs][tested]

```mermaid
stateDiagram-v2
  [*] --> sf_import_start
  sf_import_start --> sf_import_reading
  sf_import_reading --> sf_import_finished
  sf_import_reading --> sf_import_reading_error
  sf_import_finished --> sf_export_writing: after verification
  sf_export_writing --> sf_export_finished
  sf_export_writing --> sf_export_writing_error
```

### Result

- **`export.xml`**: written by Standard XML Export **after** analysis and verification. A stack with an uncertain field waits in the Verifier. **No `export.xml` has been observed yet** in these tests.
- **`lab_analysis_*.json`**: added by this lab on `Invoice` right after analysis, in the same JSON format that is sent to ELO Flows. **[tested]**: 63 fields, 43 with a value.

```json
{ "data": { "analyseresult": {
  "success": true, "subsystem": "Invoice", "documentClass": "Invoice/Default", "state": "ANALYSER",
  "fields": { "INV_AMOUNT": { "value": 774.69, "verified": true, "checkState": "OK",
              "geo": { "left": 2133, "top": 2268, "width": 99, "height": 31, "pageIndex": 0 } } },
  "tables": { "InvoiceItems": { "columns": ["..."], "rows": ["..."] } }
} } }
```

Field prefixes: `INV_` invoice, `INVI_` line items, `VE_` vendor, `RE_` recipient, `TOP_` terms of payment.

## 4. Channel B: ELO Flows (Invoice subsystem)

`Invoice` has custom scripts in `Invoice\Data\Custom\Databases` (`FlowsImporter.spl`, `FlowsExporter.spl`, `FlowsCommon.spl`) that override the standard importer and exporter [code]. The Importer **polls** ELO; ELO pushes nothing.

Base URL: `<IX without /ix>/plugin/de.elo.ix.plugin.proxy/flows/api/v1/trigger/com.elo.flows/ELOBase/v2/GenericQuery?trigger=<FlowId>`

| `[Flows]` entry | Default | Use |
|---|---|---|
| `FlowIdGetDocuments` | `DX_GET_DOCUMENTS` (here `DX_GET_INVOICE`) | List pending documents |
| `FlowIdLoadDocument` | `DX_LOAD_DOCUMENT` | Return the file as base64 |
| `FlowIdWriteInfos` | `DX_WRITE_INFO` | Write status and task ID |
| `FlowIdWriteMetaData` | `DX_FILL_INVOICE` | Deliver the JSON result |
| `Category` | `Default` (here `Invoice`) | Stack category |
| `SupportedDocFormats` | `pdf;tif;tiff` | Formats |

```mermaid
sequenceDiagram
  participant DX as Importer / Exporter
  participant F as ELO Flows
  participant E as ELO repository
  loop every importer cycle
    DX->>F: POST GenericQuery?trigger=DX_GET_INVOICE
    F->>E: search pending documents
    F-->>DX: singleFlowResult.data.data.documents.sords
  end
  DX->>F: LoadDocument { data: { guid } }
  F-->>DX: data.data.file (base64) + fileExtension
  DX->>F: WriteInfos DX_STATUS=IMPORTER
  DX->>F: WriteInfos DX_TASK_ID=StackID
  Note over DX: Analyser, Verifier, LearnModule
  DX->>F: WriteInfos DX_STATUS=ANALYSER / VERIFIER / LEARNMODULE / EXPORTER
  DX->>F: WriteMetaData (analyseresult JSON)
  DX->>F: WriteInfos DX_STATUS=DONE
```

The state lives in the **aspect** `DOCXTRACTOR` of the document, fields `DX_STATUS` and `DX_TASK_ID`. Values: `IMPORTER`, `ANALYSER`, `VERIFIER`, `LEARNMODULE`, `EXPORTER`, `DONE`, `COORDINATOR`, `IMPORT_ERROR`, `EXPORTER_ERROR` [code]. The bundled test helper sets the initial value `START`.

**Not tested:** no document was sent through this channel, and the flow definitions inside ELO were not reviewed. This contract comes from the DocXtractor side.

## 5. Channel C: ELO for DATEV (Invoice4Datev, IX Importer)

The ELO for DATEV counterpart of Flows is the **IX Importer**: DocXtractor searches the Indexserver directly [code][tested].

Search: metadata form `Beleg`, field `DX_STATUS` = `Start`, at most 10 hits.

```mermaid
sequenceDiagram
  participant A as Sender (workflow or lab)
  participant E as ELO Indexserver
  participant DX as Invoice4Datev
  A->>E: folder with form Beleg
  A->>E: child document (Freie Eingabe) with PDF/TIFF
  A->>E: map ACCOUNTING_DATEV_DOCTYPE = INCOMING
  A->>E: DX_STATUS = Start
  DX->>E: ixFindSORD(Beleg, DX_STATUS, Start)
  DX->>E: download the child document
  DX->>E: DX_STATUS = in DX Verarbeitung
  Note over DX: analysis and master data matching
  DX->>E: ACCOUNTING_* metadata and DX_STATUS = Done
```

Verified conditions:

- **Container mode** (`ContainerMode=1`): the hit is a folder; only children with a form listed in `ActiveDocuments` (`Freie Eingabe;Basic Entry`) are imported.
- The **map value** `ACCOUNTING_DATEV_DOCTYPE` must be `INCOMING` or `OUTGOING`. Otherwise `DATEV.spl` raises `Assertion failed: invoiceType IN SET('INCOMING', 'OUTGOING')` and the status becomes `Dokument kann nicht importiert werden`.
- Set `DX_STATUS` **last**.

Test result (`Done` after 20 s):

| Metadata | Value |
|---|---|
| `ACCOUNTING_NUMBER` | 732324 |
| `ACCOUNTING_DATE` | 20251208 |
| `ACCOUNTING_DUE_DATE` | 20251222 |
| `ACCOUNTING_DELIVERY_DATE` | 20251122 |
| `ACCOUNTING_NET_AMOUNT` | 651.00 |
| `ACCOUNTING_TOTAL_AMOUNT` | 774.69 |
| `ACCOUNTING_CURRENCY_CODE` | EUR |
| `DX_DOC_CLASS` | Accounting/Incoming |

Number and amounts match the `Invoice` result for the same invoice. No vendor or company data was filled in; that depends on the DATEV master data in the Matching DB (hypothesis, database content not verified).

In DATEV the result is written **after analysis** and the later export is disabled (`ixOnExporterExportDocument() { }`) [code]. For learning, a community post describes "learning files" created by `sol.datev.accounting.ix.functions.CreateLearningFile` and processed by the AutoVerifier [community].

### Testing with curl

```bash
# ELO_USER and ELO_PASSWORD come from your shell; never write them into scripts.
IX="http://<vm-ip>:9090/ix-Contelo/rest/IXServicePortIF"
curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/findFirstSords" \
  -d '{"findInfo":{"findByIndex":{"maskId":"Beleg"}},"max":5,"sordZ":{"bset":"72057594037927935"}}'

curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/checkoutSord" \
  -d '{"objId":"<id>","editInfoZ":{"bset":"0","sordZ":{"bset":"72057594037927935"}},"lockZ":{"bset":"0"}}'
```

Send sequence: `createSord`, `checkinSord`, `createDoc`, `checkinDocBegin`, upload to the returned URL, `checkinDocEnd`, `checkinMap`, `checkoutSord`, `checkinSord`. The **ELO / DATEV** tab shows every request as `curl`.

> The upload to the document manager must send **the file bytes** as the body. With `multipart`, ELO stores the HTTP envelope as the document and DocXtractor fails with `File not supported`.

## 6. ELO Textreader

The Textreader produces the **full text** of an archived document. It does not extract invoice fields.

```mermaid
flowchart LR
  A[File] --> B[Archived in ELO] --> C[ELO Textreader] --> D[fulltextContent .txt] --> E[Download]
```

The app archives into `DocXtractor Lab/Textreader`, polls `checkoutDoc` until `fulltextContent` exists and downloads it **[tested]** (PDF with a text layer). To judge real OCR, use a scan.

`processOcr` also exists and returns languages and page dimensions **[tested]**, but its result stream came back empty over REST, so the app does not use it. Documented binary format: `EOCR` header, then text, coordinates and confidence per character [docs].

## 7. Learning, vendors and database

### How it learns [docs]

- The **LearnModule** runs before export, on documents **corrected or verified by a person**.
- Samples go to `SF_LEARN_SAMPLES`, rules to `SF_LEARN_RULES` (Matching DB).
- It learns field positions, contents, layout and search thresholds.
- `LearnMode` selects: learn and apply, learn only, apply only, or neither.
- On `Invoice` the **learning key** is `VE_VENDOR_NO` from `SFI_VENDOR`, so rules are per vendor.

```mermaid
flowchart LR
  ERP[ERP / DATEV / SAP] -->|MatchingDBImporter, ERP Datatransfer| V[(SFI_VENDOR)]
  V --> AN[Analyser]
  AN --> VER[Verification]
  VER --> LM[LearnModule]
  LM --> S[(SF_LEARN_SAMPLES)] --> R[(SF_LEARN_RULES)] --> AN
```

### Does it create new vendors?

**Learning is not the same as creating a vendor.** In the reviewed sources, the vendors in `SFI_VENDOR` are imported from the leading system (ERP, DATEV). Unknown or one-time suppliers are handled through **CPD** (`CPD.spl`) [code]. ELO Invoice also has a flow (`DX_FILL_INVOICE_WITH_ERP`) related to creating new vendors [community]. No evidence was found that DocXtractor inserts vendors into the Matching DB on its own.

### Relevant tables [code]

| Table | Expected content |
|---|---|
| `SFI_VENDOR` (and `_INCOMING`, `_OUTGOING`) | Vendors |
| `SFI_RECIPIENT` (and variants) | Recipients / companies |
| `SFI_BANK` | Banks |
| `SFI_ORDER`, `SFI_ORDER_ITEM` | Orders and lines |
| `SFI_VAT_RATES`, `SFI_COUNTRY` | Reference data |
| `SFI_LEARNKEY`, `SFI_LEARN_TOP` | Learning keys and thresholds |
| `SF_LEARN_SAMPLES`, `SF_LEARN_RULES` | Samples and rules |
| `sf_log` | Logs and stack state changes (Result DB) |
| `sf_exported_docs` | Exported documents |

**Review status:** reviewed with SQL on 2026-12-01 (`SELECT`). Before the learning test, the learn tables of `Invoice` and `Invoice4Datev` were empty; `InvoiceClassic` held 5 samples and 3 rules, `Order` 20 and 13, `Mailroom` 8 and 8 **[tested]**.

```sql
SELECT TOP (50) * FROM DocXtractor_Matching_DB.dbo.SFI_VENDOR;
SELECT TOP (50) * FROM DocXtractor_Matching_DB.dbo.SF_LEARN_RULES;
SELECT TOP (50) stack_id, logtime, message FROM DocXtractor_Result_DB.dbo.sf_log WHERE logname = 'StackState' ORDER BY logtime DESC;
```

## 8. Master data over HTTP (ERP Datatransfer)

A `shell2http` service **[code]**: port 6060 for `Invoice`, 6061 for `Mailroom`. It loads **matching data**, not invoices. Without credentials it answers `401` **[tested]**.

| Method and path | Action |
|---|---|
| `POST /insert`, `/insertDB` | Insert data |
| `POST /update` | Update |
| `POST /delete`, `/deleteAll` | Delete (**destructive**) |
| `GET /status`, `/lastError` | State |

```bash
curl -u "$DX_ERP_USER:$DX_ERP_PASSWORD" "http://<vm-ip>:6060/status"
curl -u "$DX_ERP_USER:$DX_ERP_PASSWORD" -F "uplfile=@vendors.csv" "http://<vm-ip>:6060/insert"
```

The second example is derived from the service command line and was not run; see the ERP Datatransfer documentation for the file format. **Security warning:** the service password is visible in the Windows process list. Change it and restrict access to the port.

## 9. Other channels and adding a new type

- **E-Mail Import** (`MailImport`) and **SimpleFileImporter** are active on `Mailroom`. Not tested.
- If E-Mail Import and Standard XML Import are both active, restrict each Importer with `-SPLImport <mode>` [docs].

### New document class

1. Open **DocumentManager** for the subsystem.
2. Create the class (copy of `Default` or `Base`); define classification, fields, tables, checks and learning key.
3. Flag the fields to export.
4. Adjust `Categories.xml` if a new intake category is needed.
5. Change only the **Custom** branch; product files are signed.
6. Restart the CoordinatorKernel or "update subsystem" in the Coordinator.

### New intake channel

1. Enable the smartBlock (DocumentManager). Check the license.
2. Set its entries in the Configurator.
3. Check whether a **Custom** script overrides `OnImporterImportStack`: it can disable the channel (that was the case on `Invoice`).
4. Restart and test with a single document.

A **new subsystem** needs its own Exchange folder, Matching DB, components and license [docs].

### New tab in the app

Add the function to `public/app.js` (`TABS` list) and its route in `server.mjs`. For work on the host, add a script under `ps/actions/`.

## 10. License

Folder: `C:\DocXtractorII_6\System\Config\License` [tested].

| Item | Value |
|---|---|
| Type | Demo SF6 |
| Expires | 2027-03-30 22:00 UTC |
| Pages per day | **50** |
| Import & Export XML | Included |
| `E-Invoice Documents` | 0 |

The **License** tab reads the current file, checks a new one (product, signature present, expiry), keeps a copy in `C:\DocXtractorLab-backup` and replaces it. DocXtractor verifies the signature at start-up. The replacement **was not executed** on the VM. Typical error: `No license available for product 'SF6.0'. (COM19813)`.

## 11. Logs and diagnosis

- Windows **Application** log, source `smartFIX`.
- `.sfl` files in `System\Log\<server>\`. Components default to **`NoLog`**; change to `DetailTS` in `System\Config\Components.cfg` and restart [community][tested].
- The CoordinatorKernel also logs into the Result DB [docs].
- `DetailTS` files grow quickly and may contain invoice data. Switch back to `NoLog` afterwards.

| Symptom | Cause seen on this VM |
|---|---|
| Trigger not consumed | Missing `StdXmlImport` smartBlock **and** a Custom script overriding the importer |
| `Dokument kann nicht importiert werden` + `File not supported` | `multipart` upload stored as the document |
| Same status + `invoiceType IN SET(...)` | Missing map `ACCOUNTING_DATEV_DOCTYPE` |
| CoordinatorKernel does not start | No license available |

## 12. Changes made on the VM and rollback

Backups: `C:\DocXtractorLab-backup\20261130-110700`.

| Change | File |
|---|---|
| smartBlocks `StdXmlImport`, `StdXmlExport` | `Invoice\Data\Custom\Databases\Blocks.xml` |
| Exchange first, Flows when it is empty | `FlowsImporter.spl` |
| Standard export for stacks without `$ArchivId` | `FlowsExporter.spl` |
| Analysis JSON for Exchange stacks | `FlowsExporter.spl`, `Slotfunctions.spl` |
| No Flows call without a `guid` | `FlowsCommon.spl` |
| `DetailTS` logging for Invoice and Invoice4Datev importers/exporters and the Analysers | `System\Config\Components.cfg` |

Rollback: restore `Invoice\CustomDatabases`, `Invoice\Blocks.xml` and `Components.cfg` from the backup and restart `smartFIX CoordinatorKernel`. The Flows path is preserved in the code but was **not retested** after the change.

Test data created: `CLAUDETEST_*` and `CODEXTEST_*` stacks in the Exchange folders, and the ELO folder `DocXtractor Lab` (includes failed attempts).

## 13. Using the app

1. `cd docxtractor-lab` and `npm install`.
2. Create a `.env` file (git-ignored) with the keys listed in `README.md`.
3. `npm start`, then open `http://127.0.0.1:5200`.
4. Run it as a Hyper-V administrator (PowerShell Direct).

| Tab | Purpose |
|---|---|
| Connection | Detect installations; services, components, subsystems |
| Exchange folder | Send invoices; folder, `import.xml`, trigger, waiting and result |
| ELO / DATEV | Send through ELO and see the `curl` requests |
| Textreader | Full text |
| Watcher | Observe what another system sends and capture samples |
| Compare | Compare results |
| Database, License, Logs | Operations |
| Test invoices | Five reference invoices and a generator, expected versus returned |
| Workflows | Discover forms, workflows, nodes and buttons |

## 14. Workflows, metadata forms and buttons

Complete diagrams of the main workflows: [workflows.en.md](workflows.en.md), also under **Documentation → Workflow diagrams** in the app.

Read from this repository **[tested]**: 117 forms, 346 workflow templates, 85 ribbon buttons defined as `Action definition`. The **Workflows** tab repeats the scan and draws each workflow with the involved nodes highlighted.

### Forms with DocXtractor fields

| Form | Fields | Use |
|---|---|---|
| `Beleg` | `DX_STATUS`, `DX_DOC_CLASS`, `ACCOUNTING_DATACOLLECTION` | ELO for DATEV; the one `Invoice4Datev` searches |
| `Receipt Document` | the same | ELO for DATEV (English name; not configured as importer `DocMask` here) |
| `Eingangsrechnung` | `DX_STATUS`, `DX_DOC_CLASS`, `INVOICE_DATACOLLECTION` | ELO Invoice |
| `Incoming Invoice` | the same | ELO Invoice; the configured `DocMask` of `Invoice` |

All four allow folders and documents.

### Is a specific form required?

| Channel | Requirement |
|---|---|
| IX Importer (`Invoice4Datev`) | **Yes.** The object needs the form in `[IXImporter] DocMask` (`Beleg`) and `DX_STATUS=Start`. In container mode children need a form listed in `ActiveDocuments` (`Freie Eingabe`, `Basic Entry`), plus the map `ACCOUNTING_DATEV_DOCTYPE` |
| ELO Flows (`Invoice`) | The flow `DX_GET_INVOICE` selects documents; state lives in aspect `DOCXTRACTOR`. Its internal criteria were not reviewed |
| Exchange folder | **No.** Only `import.xml`, `Category` and `SubSystem` count |
| Textreader | No DX fields needed; it processes the full text of archived documents |

The IX Importer does not require a specific folder: it searches by form and status across the repository its user can see. Placement is decided by the solution workflows.

### Who calls whom

```mermaid
flowchart TD
  IB[sol.invoice.Base<br/>and BaseMitFlows] --> IA[sol.invoice.Base.Analysis]
  IA --> M{NewDxExportMode?}
  M --> S1[SET: DX_STATUS Start<br/>IX Importer]
  M --> S2[DocXtractor export<br/>sol.connector_dx.Export, subsystem Invoice<br/>Exchange directory]
  S1 --> W1[DocXtractor response<br/>waits for INVOICE_DATACOLLECTION = DocXtractor]
  S2 --> W1
  DB[sol.datev.accounting.Base<br/>and BaseMitFlows] --> DA[sol.datev.accounting.Base.Analysis]
  DA --> C1[DocXtractor installed?<br/>enabled by documentType?]
  C1 --> E1[Extract company and partner in DATEV Connect]
  E1 --> S3[SET: DocXtractor status Start]
  S3 --> W2[DocXtractor response<br/>waits for ACCOUNTING_DATACOLLECTION = DocXtractor]
  DB --> FC[sol.datev.accounting.Base.FormalCheck]
  FC --> L[LEARNFILE: Create Learnfile<br/>learning feedback]
  L --> DONE[DX_STATUS = DONE]
```

The diagram summarises the involved nodes; the full order is in the Workflows tab. In ELO for DATEV, `DocXtractor enabled by documentType` decides by `ACCOUNTING_TYPE` and the extensions `pdf, jpg, jpeg, tif, tiff`; otherwise the status becomes `SKIPPED` [code].

**Contracts and other documents:** none of the scanned templates sends contracts or other document types to DocXtractor. Only the invoice solutions (`sol.invoice`, `sol.datev.accounting`) appear. The Textreader needs no workflow.

### Buttons that start the intake

- The `Action definition` buttons on the **DATEV** ribbon tab are administrative (company folder, lock, configuration). **None of the detected ones directly starts a workflow that sends to DocXtractor** [tested].
- The usual entry is **"Beleg ablegen"** in ELO for DATEV [community] and **"Rechnung ablegen"** in ELO Invoice [community]: they create the container with its form and start the base workflow. They are client scripts, which the scanner does not detect. Their code was not verified here.
- ELO can also assign a default workflow to a form, started on filing [docs]. Whether these four forms have one was not verified.

> Creating the folder with the form and `DX_STATUS=Start` (as this app does) triggers DocXtractor but **does not start** the ELO business workflow.

## 15. Test invoices and results

`samples/` holds 5 invoices with their expected JSON (`npm run samples` regenerates them with recent dates). The app always generates them relative to today. `npm run suite -- docxtractor textreader elo` repeats the measurement while the app runs.

Measured on 2026-11-30 **[tested]** (one run per invoice):

| Case | DocXtractor `Invoice` | `Invoice4Datev` | Textreader |
|---|---|---|---|
| 1 known vendor, 19 % | 15/17 | 6/7 | 13/13 |
| 2 unknown vendor, 7 % | 10/17 | 6/7 | 13/13 |
| 3 mixed VAT 19 % and 7 % | 9/20 | 6/7 | 14/14 |
| 4 twelve line items | 10/17 | 6/7 | 13/13 |
| 5 credit note | 10/17 | 5/7 | 13/13 |

Observations:

- **Delivery date:** not extracted in any case (`0000` on `Invoice`, empty on DATEV). It may depend on the layout of these test invoices.
- **Unknown vendor (2, 3, 4):** the `VE_*` fields stay empty. Vendor data appears to come from master data matching.
- **Known vendor (1):** the returned IBAN is the one of the known record, **not the one printed** on the invoice. Relevant for fraud checks.
- **Mixed VAT (3):** `Invoice` read only the 19 % part (net 318.80, total 379.37 instead of 452.72). In DATEV net and total matched.
- **Credit note (5):** `INV_CREDIT_NOTE` was not set and **a wrong existing vendor** was assigned. A false positive that always needs review.
- **Textreader 100 %:** these PDFs have a text layer, so this **does not measure OCR quality**. Use scans for that.
- DocXtractor does not learn from these runs, because none was verified or passed the LearnModule.

## 16. Electronic invoices: XML and ZUGFeRD

The app generates each invoice as PDF, XML (Cross Industry Invoice, the XRechnung CII syntax) and a ZUGFeRD-style hybrid PDF. The **Viewer** tab opens PDF, CII or UBL XML and the embedded XML. The files were not validated against the official schema or Schematron, and PDF/A-3 conformance is not claimed.

Tests on 2026-11-30, one invoice per format **[tested]**:

| Format | DocXtractor `Invoice` (Exchange) | Textreader |
|---|---|---|
| PDF | 15/17 | 13/13 in the earlier measurement |
| ZUGFeRD | Imports and extracts the XML, but classifies `Invoice/Reject_eInvoice`: 0/17 | No result (inconclusive) |
| Plain XML | Import error `COM17811`: unknown format | No result (inconclusive) |

- Why ZUGFeRD is rejected was not determined. Unverified hypotheses: the license states `E-Invoice Documents = 0`, or the test invoices fail compliance checks.
- Standard XML Import of this subsystem does not accept plain XML as an image. Other intakes (e-mail, Flows) were not tested with XML.
- **Does the Textreader support XRechnung XML? This cannot be stated.** At that time it produced no text for a **control PDF** either (4 s earlier that day), and it did not recover after restarting `ELO-Textreader-1`. Repeat once full-text processing works again.

## 17. Does DocXtractor block invoices from unknown companies?

**It does not reject them, but they do not complete on their own** **[tested]**.

Test with unknown vendor **and** recipient: `success=true`, `invalid=false`, class `Invoice/Default`. Number, date and amounts extracted and verified. Vendor and recipient (`VE_*`, `RE_*`, their numbers) stayed **empty and unverified**. No export 60 seconds later.

- The stack is understood to wait for manual verification or master data [docs]; not checked in the Coordinator.
- With an unknown vendor, `Invoice4Datev` reached `Done` with number and amounts, without vendor data.
- Observed risk: for the credit note it assigned **a different existing vendor**.

## 18. Does DocXtractor learn, and how?

**It stores learned data when a document is verified [tested]. A better extraction afterwards was not observed.**

### The mechanism in ELO for DATEV [code]

1. After the formal check, the ELO workflow `sol.datev.accounting.Base.FormalCheck` creates a learn file from the document metadata (template `sol.datev.accounting/Configuration/Templates/LearnFile`).
2. The file `<GUID of the ELO document>.xml` goes to `Invoice4Datev\AutoVerifier`.
3. The component `AutoverifierInvoiceDatev` (`AutoVerifier.spl`) simulates the Verifier: it finds the stack by the GUID, writes each value into its field (using the position, if given), marks all fields verified and sends the stack to the exporter.
4. The `LearnModule` then updates `SF_LEARN_SAMPLES` and `SF_LEARN_RULES`.

The file is renamed with a suffix such as `_invalid`, `_no_stack_available` or `_cannot_be_processed` when it cannot be used. Stacks left in `Verifier` longer than `MaxAgeImageStack` days are rejected automatically.

### Experiment [tested]

| Step | Result |
|---|---|
| Before | `DocXtractor_DB`: 0 samples, 0 rules; all test stacks waiting in `Verifier` |
| First learn file | Consumed in about 5 s; the stack left the Control DB; 3 samples and 2 rules, keys `<recipient>_<vendor>` and `$Default` |
| Second one, same vendor | Same number of rows, updated contents |
| Another invoice of that vendor | No change: vendor empty, invoice number cut off |
| Second vendor: taught `ELO Academy GmbH` | New key stored; the next invoice was still assigned to `ELO Akademie GmbH`, another vendor with the same street |
| Learning tab: forget, then restore | Contents (SHA-256) and timestamps identical to the originals |

**Not verified:** why the extraction did not change, the effective `LearnMode` (0 off, 1 learn and apply, 2 learn only, 3 apply only), and learning in `Invoice`, which has no AutoVerifier folder. The duplicate vendor records (81600 and 8160000) as the cause for the first vendor are only a hypothesis.

Repeat it with the **Learning** tab of the app.

## 19. Simulator

For testing without VM or license. In the **Simulator** tab choose "Use the simulator as target" and all sending tabs use it. Separately, `npm run simulator` watches the Exchange folders and serves the simulated Indexserver at `http://127.0.0.1:5300/ix-sim`.

- Folder protocol: same triggers, `import.xml` and result JSON.
- ELO: only the REST operations this app uses; not a full Indexserver, no `processOcr`, no ELO Flows.
- It does not simulate verification, learning, `export.xml` or image OCR.
- It validates the format: missing or unknown keys in **what the provider returned** and in the final result (63 fields and 3 tables taken from a real result).
- Contracts use a **simulator-only** schema (`CON_*`).

| Provider | Notes | Status |
|---|---|---|
| `rules` | CII XML and ZUGFeRD, no AI | **[tested]**: 5/5 per format |
| Anthropic | Messages API, accepts PDF | mocked responses only |
| OpenAI | Chat Completions, accepts PDF | mocked responses only |
| Ollama | local, receives text | mocked responses only |

`.env` settings: `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. **With an external LLM the whole document leaves your network.**

## 20. Incident during testing and fix

After enabling the Exchange folder on `Invoice`, a ZUGFeRD invoice left the Importer and the Analysers in a **restart loop** for much of an hour.

- Cause: `checkCoordinatorStacks` (Flows script) assumed `$ArchivId`, which folder stacks lack. An existing line also failed for class `Reject_eInvoice`, which has no `VE_NAME` field.
- Fix: three guards in `FlowsImporter.spl` and `Slotfunctions.spl`.
- The first attempt wrote a UTF-8 file in the wrong encoding and `Invoice` did not start for a few minutes; it was restored and reapplied preserving the encoding.
- Final state: Analysers stable; the Importer restarts **when ELO Flows does not answer within 10 s** (behaviour of the Flows script).
- The `.spl` files are **UTF-8 with BOM**; keep it when editing.
- Backup taken before: `Invoice\before-loopfix-155237` under `C:\DocXtractorLab-backup\20261130-110700`.
