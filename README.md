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

ELO and DocXtractor are products of their respective owners. This is an independent test tool and is not an official ELO or Insiders product.
