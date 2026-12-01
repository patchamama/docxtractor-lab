# DocXtractor Lab

**English** | [Español](README.es.md) | [Deutsch](README.de.md)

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

A local test bench for **ELO DocXtractor 6** and the **ELO Textreader**. Send invoices through the same channels the real system uses, watch every step, and compare what comes back with what the invoice really says.

> **Use it against test systems only.** The app can write to a VM and to an ELO repository, and can replace the product license.

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Quick start](#quick-start)
- [The app, tab by tab](#the-app-tab-by-tab)
- [Flows](#flows)
- [Invoice types](#invoice-types)
- [Simulator](#simulator)
- [Measured results](#measured-results)
- [Configuration reference](#configuration-reference)
- [Commands](#commands)
- [Safety](#safety)
- [Known limitations and roadmap](#known-limitations-and-roadmap)
- [Project layout](#project-layout)
- [Further documentation](#further-documentation)
- [FAQ](#faq)

## What it does

| Area | Features |
|---|---|
| Send | Exchange directory (Standard XML Import), ELO repository (IX Importer, ELO for DATEV), ELO Textreader |
| Observe | Graphical flow, trigger states, `import.xml`, Exchange watcher with sample capture |
| Compare | Extracted fields and tables, five reference invoices with expected values, run-to-run comparison |
| Generate | PDF, CII XML and ZUGFeRD-style invoices with recent dates |
| Understand | Workflow, storage form and ribbon button discovery; documentation in three languages |
| Operate | Services and components, logs with highlighting, license check, read-only SQL browser |
| Simulate | DocXtractor and Textreader stand-in with rule-based or LLM extraction |

## Architecture

```mermaid
flowchart LR
  subgraph PC["Your computer"]
    UI["Browser UI<br/>vanilla JS"] -->|"HTTP on 127.0.0.1"| API["Node.js server"]
    API --> PS["PowerShell bridge<br/>allow-listed actions"]
    API --> SIM["Built-in simulator"]
  end
  subgraph VM["DocXtractor host: Hyper-V VM or local machine"]
    EX["Exchange directories"]
    DX["DocXtractor services"]
    SQL[("SQL Server")]
    ELO["ELO Indexserver"]
    TR["ELO Textreader"]
  end
  PS -->|"PowerShell Direct"| EX
  PS -->|"status, logs, license"| DX
  PS -->|"SELECT only"| SQL
  API -->|"REST, basic auth"| ELO
  EX --> DX
  DX <--> ELO
  DX <--> SQL
  ELO --> TR
  SIM -.->|"same protocols"| API
```

No web framework and no build step. The only runtime dependency is Mermaid, used to draw diagrams.

## Quick start

### Requirements

- Windows and Node.js 22.5 or later.
- For a VM target: a Windows user who is a **Hyper-V administrator**, and an account inside the VM.
- For the ELO and Textreader tabs: access to the ELO Indexserver REST API.
- For the Database tab: a SQL login with read permission.

The app was exercised against one DocXtractor 6.0 VM with ELO Indexserver 25. A DocXtractor installed **locally** is supported by the code but has **not been tested**.

### Install and run

1. `npm install`
2. Create a file named `.env` in the project folder (git-ignored). `npm start` fails if it does not exist.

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

3. `npm start`, then open `http://127.0.0.1:5200`.

**No DocXtractor at hand?** Start the app with an empty `.env`, open the **Simulator** tab and choose *Use the simulator as target*.

- **Until you choose the simulator, the target is the local machine.** Without a local DocXtractor the header and the Connection tab show an error such as "path `C:\DocXtractorII_6` not found" (in the language of your Windows). This is expected.
- **The Workflows, License and Database tabs do not work with the simulator**, because it does not implement those parts. The Logs tab only lists simulator errors.

### Preparing a DocXtractor subsystem

The Exchange channel only works if the subsystem has it:

- the smartBlocks `StdXmlImport` and `StdXmlExport` are enabled, and the license includes `Import&Export: XML`;
- no script in the **Custom** branch replaces `OnImporterImportStack`;
- component logging is `DetailTS` in `System\Config\Components.cfg` if you want to see logs (the default `NoLog` writes nothing).

The immediate `lab_analysis_*.json` result needs a small custom hook on the subsystem. It is **not installed by this app**. Without it, results arrive only through `export.xml` (after verification) or ELO. See section 12 of the [full documentation](docs/docxtractor.en.md).

> **Warning:** if the subsystem also uses ELO Flows, check scripts that assume every stack has `$ArchivId`. In our tests this caused an importer restart loop until it was guarded (section 20).

## The app, tab by tab

The user interface is in English. The header always shows the selected target and whether `CoordinatorKernel` is running.

| Tab | What you do | What you see | Writes? |
|---|---|---|---|
| **Connection** | *Detect installations* (local machine and running Hyper-V VMs), choose a target | Services, running components, subsystems with intake channel, smartBlocks and custom scripts | No |
| **Exchange folder** | Pick one or many files, subsystem, category, priority, one stack per file or one batch; *Review trigger and import.xml*; *Send* | Every path written, `import.xml`, the trigger, a live flow with waiting time, fields, tables, raw JSON or XML | Yes: Exchange directory |
| **ELO / DATEV** | Send a PDF or TIFF through ELO; choose forms and `INCOMING` or `OUTGOING` | Flow by `DX_STATUS`, metadata written back, every request as `curl`, list of objects with the form | Yes: ELO objects |
| **Textreader** | Select files, *Extract text* | Plain full text, waiting time, download | Yes: archives in ELO |
| **Test invoices** | Choose format and engines, run one or all five cases, use the generator | Expected versus returned, field by field, with a score; summary table | Yes, per engine |
| **Viewer** | Open a PDF or XML file | PDF pages, invoice summary and lines from CII or UBL XML, XML embedded in ZUGFeRD | No: stays in the browser |
| **Simulator** | Choose a provider, switch the target, try an extraction, show the prompt | Fields found, missing or unknown keys, result JSON | Local only; an LLM provider receives the document |
| **Workflows** | *Scan the repository* | Forms with DocXtractor fields, workflow templates with highlighted nodes and diagrams, callers, ribbon buttons | No |
| **Watcher** | *Start watching* while another system sends | New and changed stacks, files, `import.xml`; *Capture as local sample* | Local copy in `runtime/` |
| **Compare** | Open after some runs | The last five results side by side, differences highlighted. Lost on page reload | No |
| **Database** | Connect, choose database and table | Databases with access flag, row counts, up to 100 rows; secrets masked | No: `SELECT` only |
| **License** | Read the license, check a new file, replace it, restart | Type, expiry, days left, limits, features | Yes: needs typing `INSTALL` or confirming |
| **Logs** | Choose a log file, filter | Highlighted lines, Windows events, log level per component; credentials masked | No |
| **Documentation** | Switch English, Spanish, German | Rendered documentation with diagrams | No |

## Flows

### Channel A: Exchange directory

```mermaid
sequenceDiagram
  participant App as DocXtractor Lab
  participant Dir as Exchange directory
  participant Imp as Importer
  participant Ana as Analyser
  App->>Dir: create stack folder and copy files
  App->>Dir: write import.xml
  App->>Dir: create StackID.sf_import_start (empty trigger, last)
  Imp->>Dir: rename to sf_import_reading
  Imp->>Dir: rename to sf_import_finished
  Imp->>Ana: hand over the stack
  Ana-->>Dir: analysis result
  App->>Dir: poll until a result or an error appears
  Note over Ana,Dir: export.xml is written only after verification
```

```xml
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="LAB_..." SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
```

Trigger states:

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

### Channel B: ELO repository (IX Importer, ELO for DATEV)

```mermaid
sequenceDiagram
  participant App as DocXtractor Lab
  participant IX as ELO Indexserver
  participant DX as Invoice4Datev
  App->>IX: create container with form "Beleg"
  App->>IX: add child document (PDF or TIFF), upload raw bytes
  App->>IX: map ACCOUNTING_DATEV_DOCTYPE = INCOMING
  App->>IX: set DX_STATUS = Start
  DX->>IX: search form "Beleg" with DX_STATUS = Start
  DX->>IX: download the child, status "in DX Verarbeitung"
  DX->>IX: write ACCOUNTING_* metadata, DX_STATUS = Done
  App->>IX: poll the metadata
```

Two traps found while testing: the upload body must be the file bytes (a `multipart` body is stored as the document), and without the map value the import fails with `invoiceType IN SET('INCOMING', 'OUTGOING')`.

Creating these objects triggers DocXtractor but does **not** start the ELO business workflow.

### Channel C: Textreader

```mermaid
flowchart LR
  A["File"] --> B["Archive in ELO<br/>DocXtractor Lab / Textreader"]
  B --> C["ELO Textreader"]
  C --> D["fulltextContent"]
  D --> E["Download text"]
  E --> F["Compare expected strings"]
```

The Textreader returns **text only**, not invoice fields.

### ELO Flows (documented, not driven by the app)

On the analysed system the `Invoice` subsystem pulls work from ELO Flows: the importer **polls** a flow, loads the document, writes `DX_STATUS` into the aspect `DOCXTRACTOR`, and the exporter posts a JSON result. The contract comes from the DocXtractor side; no document was sent through it. See section 4 of the [full documentation](docs/docxtractor.en.md).

### How the ELO business workflows reach DocXtractor

```mermaid
flowchart TD
  IB["sol.invoice.Base"] --> IA["sol.invoice.Base.Analysis"]
  IA --> M{"NewDxExportMode?"}
  M --> S1["set DX_STATUS = Start<br/>IX Importer"]
  M --> S2["sol.connector_dx.Export<br/>Exchange directory"]
  S1 --> R1["wait: INVOICE_DATACOLLECTION = DocXtractor"]
  S2 --> R1
  DB["sol.datev.accounting.Base"] --> DA["Base.Analysis"]
  DA --> C{"DocXtractor installed<br/>and enabled for this type?"}
  C -->|yes| S3["set DX_STATUS = Start"]
  C -->|no| SK["DX_STATUS = SKIPPED"]
  S3 --> R2["wait: ACCOUNTING_DATACOLLECTION = DocXtractor"]
  DB --> FC["Base.FormalCheck"]
  FC --> L["create learning file"] --> DONE["DX_STATUS = DONE"]
```

This is a summary of one installation. Run the **Workflows** tab to see yours.

## Invoice types

All data is **fictitious**. Dates are relative to the day of generation. IBANs have valid check digits.

### The five reference cases

| Case | Content | What it checks |
|---|---|---|
| 1 | Known demo vendor, 19 % VAT, 3 lines | Baseline with master data |
| 2 | Unknown vendor, 7 % VAT | What is read without master data |
| 3 | Mixed 19 % and 7 % VAT | Separation of two tax rates |
| 4 | Twelve lines, four-digit total | Tables and thousands separators |
| 5 | Credit note | Recognition as a credit note |

"Known" refers to the demo master data of the analysed system. On another system the results of case 1 will differ.

### Formats

| Format | File | Notes |
|---|---|---|
| `pdf` | Text-layer PDF | **Does not measure OCR quality** |
| `xml` | UN/CEFACT Cross Industry Invoice (XRechnung CII syntax) | Not validated against XSD or Schematron |
| `zugferd` | PDF with embedded `factur-x.xml` | ZUGFeRD-style; PDF/A-3 conformance is not claimed |

### Generator options

Vendor, VAT (19, 7, 0 or mixed), 1 to 20 lines, days ago (0 to 60), seed (reproducible), invoice number, credit note, format.

### How results are compared

Dates are compared by digits, amounts numerically (`1.234,56` equals `1234.56`), identifiers without spaces, names ignoring case and spacing. Each field is `match`, `mismatch` or `missing`. For the Textreader each expected string must appear in the text. Each engine has its **own field list**, so scores are not directly comparable between engines.

## Simulator

A stand-in that speaks the Exchange directory protocol and the part of the Indexserver REST API this app uses, and answers in the DocXtractor result format (63 fields and 3 tables taken from a real result).

```mermaid
flowchart LR
  IN["PDF or XML"] --> P{"Provider"}
  P -->|rules| R["Parse CII XML<br/>or embedded XML"]
  P -->|LLM| L["Prompt with schema and example"]
  R --> V["Validate provider output"]
  L --> V
  V --> E["Build full DocXtractor envelope"]
  E --> O["Result JSON and report of missing keys"]
```

| Provider | Reads | Status |
|---|---|---|
| `rules` | CII XML, ZUGFeRD (no AI) | Tested |
| `anthropic` | PDF or XML | Tested with mocked responses only |
| `openai` | PDF or XML | Tested with mocked responses only |
| `ollama` | Text or XML (local) | Tested with mocked responses only |

Contracts can be extracted with an LLM using a **simulator-only** schema (`CON_*`). The simulator does not imitate verification, learning, `export.xml`, image OCR, ELO Flows or `processOcr`.

> With an external LLM provider **the whole document leaves your network**.

## Measured results

One run per invoice on 2026-11-30, one system. A snapshot, not a benchmark.

| Case (PDF) | DocXtractor `Invoice` | `Invoice4Datev` | Textreader |
|---|---|---|---|
| 1 | 15/17 | 6/7 | 13/13 |
| 2 | 10/17 | 6/7 | 13/13 |
| 3 | 9/20 | 6/7 | 14/14 |
| 4 | 10/17 | 6/7 | 13/13 |
| 5 | 10/17 | 5/7 | 13/13 |

Worth knowing:

- Invoices from unknown companies are **not rejected**, but vendor and recipient stay empty and unverified.
- For the known vendor the returned IBAN was **not the printed one**. Relevant for fraud checks.
- The credit note was assigned to **a different existing vendor**.
- One ZUGFeRD test was classified `Invoice/Reject_eInvoice` (cause not determined). One plain XML test failed with `COM17811`.
- Textreader results for XML and ZUGFeRD are **inconclusive**: full-text processing had stopped for all formats at that time.

## Configuration reference

| Variable | Default | Purpose |
|---|---|---|
| `LAB_PORT` | `5200` | Web app port |
| `VM_NAME`, `VM_USER`, `VM_PASSWORD` | empty | Hyper-V target; empty name means local |
| `DX_ROOT` | `C:\DocXtractorII_6` | DocXtractor folder |
| `ELO_IX_URL`, `ELO_USER`, `ELO_PASSWORD` | empty | Indexserver access |
| `ELO_TEST_PARENT_ID` | `1` | Parent of the test folder |
| `DB_SERVER`, `DB_USER`, `DB_PASSWORD` | `SRV01`, empty, empty | SQL Server |
| `LLM_PROVIDER` | `rules` | `rules`, `anthropic`, `openai`, `ollama` |
| `LLM_MODEL`, `LLM_BASE_URL` | provider default | Required for `openai` and `ollama`: a model |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | empty | LLM keys |
| `SIM_PORT`, `SIM_ROOT`, `SIM_DOCUMENT_TYPE` | `5300`, `runtime/simulator`, `invoice` | Standalone simulator |
| `LAB_URL`, `FORMAT` | local app, `pdf` | Used by `npm run suite` |

## Commands

| Command | What it does |
|---|---|
| `npm start` | Start the web app |
| `npm test` | Unit tests; no VM or ELO needed |
| `npm run samples` | Write the five invoices and expected JSON to `samples/` |
| `npm run suite -- docxtractor textreader elo` | Measure against the **running** app and real engines |
| `npm run simulator` | Standalone simulator; Indexserver subset at `http://127.0.0.1:5300/ix-sim`. It does not load `.env`: set variables in the shell |

## Safety

- The server listens on `127.0.0.1` and rejects foreign `Host`, `Origin` and cross-site requests. **It has no user login.**
- Passwords in `.env` are not sent to the browser. A stored database password is used only with the configured server and user.
- PowerShell actions are allow-listed and receive arguments as data.
- License replacement and service restart require confirmation and are bound to the host you checked. The old license is backed up.
- Log and database masking is **best effort**. Treat logs as sensitive.
- An independent security review covered the first version, and its six important findings were fixed. **The simulator, LLM extraction and viewer were not reviewed.**

## Known limitations and roadmap

| Priority | Missing |
|---|---|
| High | Verification step: correct and confirm fields, and observe `export.xml` (never observed yet) |
| High | Proof of learning: needs verification plus read access to the DocXtractor databases |
| High | Scanned test invoices (image, noise, rotation) to measure real OCR |
| High | Security review of simulator, LLM extraction and viewer |
| Medium | Tabs for ELO Flows, ERP Datatransfer (HTTP), e-mail import and simple file import; `InvoiceClassic` and `Mailroom` untested |
| Medium | Highlight extracted fields on the page using their coordinates |
| Medium | Persistent run history, CSV or JSON export, trends; a field mapping between `INV_*` and `ACCOUNTING_*` |
| Medium | Cleanup of test stacks and ELO objects; licensed page counter (the demo license allows 50 per day) |
| Medium | Live validation of the Anthropic, OpenAI and Ollama providers |
| Medium | XSD and Schematron validation, UBL generation, PDF/A-3 compliant ZUGFeRD |
| Low | Install or check the result hook from the app; switch log levels from the app |
| Low | Detect ribbon buttons defined by client scripts |
| Low | Test the local (non-VM) target; UI in Spanish and German |
| Low | Browser UI tests, continuous integration, `.env.example`, license file |

## Project layout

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

## Further documentation

Detailed analysis, including what each statement is based on: [English](docs/docxtractor.en.md) · [Español](docs/docxtractor.es.md) · [Deutsch](docs/docxtractor.de.md).

## FAQ

Based on one installation (DocXtractor 6.0, ELO Indexserver 25). Each answer states its basis: **tested** (run by us), **code** (read in installed scripts or configuration), **manual** or **community** (not verified by us).

### DocXtractor and Textreader

**What is the difference between DocXtractor and the Textreader?**

| | DocXtractor | ELO Textreader |
|---|---|---|
| Purpose | Understand a document: classify and extract fields | Produce the full text for search |
| Result | Fields, tables, position, verification state | Plain text |
| Starts | Only when a document reaches one of its intake channels | When ELO processes a document for full text (tested with PDF) |
| Master data | Matches vendors, recipients, orders | None |
| Human step | Verifier for uncertain fields | None |
| License | Own license; the demo used here limits pages per day | Part of the ELO installation |

On the analysed system the Textreader logs show the ABBYY FineReader engine, and the DocXtractor license lists OmniPage OCR (**tested**, **code**). They are separate OCR paths.

**Does the Textreader know what an invoice number is?** No. It returns text. Any field logic would be yours.

**Does DocXtractor use the Textreader's text?** We found nothing showing that it does. In our Exchange tests DocXtractor ran its own analysis on the file (**tested**).

**Which one should I use?**

```mermaid
flowchart TD
  A{"What do you need?"} --> B["Only the text of a document"] --> C["Textreader"]
  A --> D["Invoice fields"] --> E{"Where is the document?"}
  E --> F["Already in ELO"] --> G["IX Importer: form + DX_STATUS<br/>or ELO Flows"]
  E --> H["A file outside ELO"] --> I["Exchange directory:<br/>import.xml + trigger"]
```

### Starting the processing from ELO

**How can processing be started from ELO?**

| Way | How it works | Basis |
|---|---|---|
| Ribbon entry, "Beleg ablegen" (ELO for DATEV) or "Rechnung ablegen" (ELO Invoice) | Creates the container with its form and starts the base workflow. These are client scripts | community |
| Workflow node that sets `DX_STATUS = Start` | The IX Importer then picks the object up | code |
| Workflow node with the direct rule `sol.connector_dx.Export` | ELO writes stack folder, `import.xml` and trigger into the Exchange directory | code, [community](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(198540A4-52AF-5244-90F2-E16D31065F7F)>) |
| ELO Flows | The DocXtractor importer asks a flow for pending documents | code |
| Default workflow assigned to a storage form | The workflow starts when a document is filed with that form | manual; not checked on our system |
| Own client script button | Writes the Exchange files from the client | community |

**Is there a ribbon button defined in the repository that sends to DocXtractor?** Among the buttons stored as `Action definition` we found none that does. Buttons defined by client scripts are not detected by the **Workflows** tab (**tested**).

**If I create the folder and set `DX_STATUS = Start` myself, does the whole ELO process run?** No. DocXtractor processes it, but the ELO business workflow is not started (**tested** through the API; no workflow was started by the app).

**My workflow stays at "DocXtractor response". Why?** That node waits until `*_DATACOLLECTION` equals `DocXtractor` (**code**). Check, in this order: is `CoordinatorKernel` running, did the importer take the document, is the document waiting in the Verifier, did the export fail.

**Which workflows send contracts or other documents to DocXtractor?** In the 346 templates scanned, only the invoice solutions referenced DocXtractor (**tested**).

### Ways to call them

**Is there a REST API to send an invoice to DocXtractor and get the answer back?** We found no such API in the analysed installation. Intake works through channels. DocXtractor as a Service uses HTTPS according to the ELO course material; we did not examine it.

| Way | Target | You send | You get back | Status here |
|---|---|---|---|---|
| Files on disk | DocXtractor | Folder, `import.xml`, trigger | `export.xml` after verification | Intake tested; `export.xml` not observed |
| ELO Indexserver REST | DocXtractor through IX Importer | Objects and `DX_STATUS` | Metadata in ELO | Tested (Invoice4Datev) |
| ELO Flows | DocXtractor | A document the flow selects | JSON posted to a flow | Code only |
| E-mail or watched folder | DocXtractor (`Mailroom`) | Mail or file | Depends on export | Not tested |
| HTTP on ports 6060 / 6061 | ERP Datatransfer | **Master data, not invoices** | Status | Only the 401 answer tested |
| Archive in ELO, read full text | Textreader | A document | Text | Tested with PDF |
| `processOcr` (Indexserver) | ELO OCR | Image data or object ID | Result stream | Call accepted; stream was empty over REST for us |

**How do I send an invoice by writing files?**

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

The subsystem must have the Standard XML Import enabled. Without it the trigger is simply never consumed (**tested**).

**How do I query ELO with curl?**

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

Sending through ELO needs several calls: create container, upload the document (**raw bytes**, not `multipart`), set the map value, then set `DX_STATUS`. The **ELO / DATEV** tab shows every call as `curl`.

**Why is my trigger file not consumed?** Typical causes: the smartBlock is missing; a Custom script replaces the importer; the license does not include XML import; the component is not running. Set the component log to `DetailTS` to see what it does.

**Why do I get no result file although the import finished?** `export.xml` is written only after analysis **and** verification. A stack with uncertain fields waits.

**Can I send XML or ZUGFeRD invoices?** On our system plain XML through the Exchange directory failed with `COM17811`, and one ZUGFeRD test was classified `Invoice/Reject_eInvoice` (**tested**, one run each). Other configurations may behave differently.

**How are license pages counted?** The demo license here limits pages per day. For ELO for DATEV (Accounting 1.4), a [community post](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(9E3C1539-CDCD-DA7D-3D5B-B8FC73104365)>) explains that every page the Analyser may search counts, not only pages where it finds data.

### Learning

**Does DocXtractor learn from new invoices?** It has learning mechanisms. We could **not** verify what the analysed installation had learned.

**What makes it learn?** According to the manual, the LearnModule uses documents **corrected or verified** before export. Sending an invoice and reading the result teaches nothing.

```text
send -> analyse -> verify or correct -> LearnModule -> samples -> rules -> next analysis
```

**Where is the learned data?** In `SF_LEARN_SAMPLES` and `SF_LEARN_RULES` of the Matching database (**manual**). We had no read access to those databases.

With ELO for DATEV there is also a file step: after the formal check ELO creates a learning file for DocXtractor (**code**). A [community post](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(90C776CF-C839-7197-7929-9BF195271BB9)>) about DocXtractor 6 SP03 reports that these files are written to the subsystem's `AutoVerifier` folder; the path depends on the installation (**community**). The files are the **input** of the process, not the learned rules. On the analysed system `Invoice4Datev\AutoVerifier` existed and was empty (**tested**), which does not prove that nothing was ever learned.

**Is it per vendor?** On `Invoice`, the learning key is the vendor number `VE_VENDOR_NO` (**manual**).

**Can learning be switched off?** The setting `LearnMode` has four values: 0 off, 1 learn and apply, 2 learn only, 3 apply only (**code**).

**Does DocXtractor create new vendors by itself?** We found no evidence of that. Vendors come from master data imported from the leading system; unknown or one-time vendors have a CPD handling (**code**, **manual**). Learning is not the same as creating a vendor.

**What happens with an unknown vendor or recipient?** The invoice is not rejected. In our test, number and amounts were read, vendor and recipient stayed empty and unverified, and nothing was exported after 60 seconds (**tested**).

**Can I trust the vendor data returned?** Check it. We saw a returned IBAN that differed from the printed one, and a credit note assigned to a different existing vendor (**tested**).

**How can I prove that it learned?** Send a new invoice, correct and confirm it in the Verifier, look for new rows in both tables, then send another invoice of the same vendor and compare.

### ELO for DATEV

**How is DocXtractor connected to ELO for DATEV?** Through the **IX Importer**: the subsystem `Invoice4Datev` searches the Indexserver for the form `Beleg` with `DX_STATUS = Start` (**tested**).

**What does the document need?**

1. A **container** (folder) with the form `Beleg`.
2. Inside it, the PDF or TIFF with a form listed in `ActiveDocuments` (`Freie Eingabe` or `Basic Entry`).
3. The map value `ACCOUNTING_DATEV_DOCTYPE` = `INCOMING` or `OUTGOING`.
4. `DX_STATUS = Start`, set **last**.

These values come from the configuration of one system. Check yours.

**What do the status values mean?**

| `DX_STATUS` | Meaning |
|---|---|
| `Start` | Waiting for the importer |
| `wird importiert` | Import started (configured default; we did not observe it) |
| `in DX Verarbeitung` | DocXtractor has the document |
| `Done` | DocXtractor wrote its metadata |
| `Dokument kann nicht importiert werden` | Import failed; read the importer log |
| `SKIPPED` | The workflow decided not to use DocXtractor |

**What did the workflow do before sending?** The analysis workflow checks that DocXtractor applies to the document type and file extension, then extracts company and business partner through DATEV Connect, then sets `DX_STATUS = Start` (**code**).

**Which data comes back?** Metadata such as `ACCOUNTING_NUMBER`, `ACCOUNTING_DATE`, `ACCOUNTING_NET_AMOUNT`, `ACCOUNTING_TOTAL_AMOUNT`, `ACCOUNTING_CURRENCY_CODE` and `DX_DOC_CLASS` (**tested**). It does not return per-field positions through this channel.

**Why is the vendor empty in DATEV?** It probably depends on the vendor master data synchronised from DATEV. We did not verify the database content.

**How does learning work with DATEV?** The workflow `FormalCheck` creates a learning file and sets `DX_STATUS = DONE` (**code**). A [community post](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(3F5DB89E-10AB-EB9B-946A-CB49EE1F0D53)>) describes a case where `Done` was set before the formal check and affected learning files.

**Can invoices be imported automatically, without the ribbon button?** The IX Importer needs the container structure above. A [community discussion](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(67A13398-2317-1C8E-EA36-E010823EF2D7)>) covers doing it with an automation rule: what the button sets has to be reproduced by that rule.

---

ELO and DocXtractor are products of their respective owners. This is an independent test tool and is not an official ELO or Insiders product.
