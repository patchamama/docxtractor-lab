# DocXtractor Lab

**Try it online (no install, no backend):** <https://patchamama.github.io/docxtractor-lab/> — the page talks straight to your ELO Indexserver. What runs there and what needs the local backend: [Static build on GitHub Pages](#static-build-on-github-pages).

**English** | [Español](README.es.md) | [Deutsch](README.de.md)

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

A local test bench for **ELO DocXtractor 6** and the **ELO Textreader**. Send invoices through the same channels the real system uses, watch every step, and compare what comes back with what the invoice really says.

> **Use it against test systems only.** The app can write to a VM and to an ELO repository, and can replace the product license.

## Run it in Docker (macOS, Linux, Windows)

No DocXtractor or Windows is needed: DocXtractor is simulated next to a real SQL Server and, if you give one, a real ELO.

```sh
MSSQL_ACCEPT_EULA=Y docker compose up -d --build   # then open http://localhost:5200
```

- `MSSQL_ACCEPT_EULA=Y` accepts the Microsoft SQL Server EULA (Developer edition, not for production). The image is amd64: on Apple Silicon enable Rosetta in Docker Desktop.
- `ELO_IX_URL`, `ELO_USER`, `ELO_PASSWORD` connect an existing ELO; `ELO_PUBLIC_URL` adds the links to its web applications.
- The DocXtractor folder (`/app/runtime/docxtractor`, a volume) has the Exchange folder of every subsystem.
- An ELO without DocXtractor: the lab adds the DocXtractor fields to the invoice form `Beleg` (it creates the form if missing) and answers the documents it sends itself (`DX_STATUS = Start`). Use a test repository.
- The demo databases are created on first use. Their names and main tables follow DocXtractor; the columns are a reconstruction, not the schema of the product.
- Works: Connection, Exchange folder, ELO, Textreader, Test invoices, Viewer, Simulator, Watcher, Compare, Learning, Database, Logs. Not available without a Windows DocXtractor: license installation, service restarts, Hyper-V and the ABBYY engine.

- **Models**: the Simulator tab loads the models of the chosen provider. Ollama is preset to this computer (`http://host.docker.internal:11434` in Docker), and models that read images are marked for OCR; OpenAI and Anthropic list theirs with the API key.
- **Status panel**: the header shows whether the real DocXtractor is detected and whether the simulator runs. A container cannot see a native DocXtractor.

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

![Animated flow of the five scenarios](docs/img/flows.en.svg)

The animation loops through five scenarios (45 s). The path, the boxes in use and the caption change with each one. It is generated by `node scripts/make-animation.mjs`.

| # | Started by | Engine | Result |
| --- | --- | --- | --- |
| 1 | Script or app over IX REST | Textreader | Plain text |
| 2 | Files in the Exchange folder | DocXtractor | Export XML / analysis JSON |
| 3 | Workflow export node | DocXtractor (Invoice) | Fields back in ELO |
| 4 | Workflow node, button or IX upload with `DX_STATUS = Start` | DocXtractor (Invoice4Datev) | ELO metadata |
| 5 | Formal-check workflow | DocXtractor LearnModule | Rows in the learn tables |

Scenarios 3 and 4 summarise the ELO workflows; see [Flows](#flows) for what was tested.

### Components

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
  PS -->|"SELECT; Learning tab: one learn key"| SQL
  API -->|"REST, basic auth"| ELO
  EX --> DX
  DX <--> ELO
  DX <--> SQL
  ELO --> TR
  SIM -.->|"same protocols"| API
```

No web framework and no build step. The only runtime dependency is Mermaid, used to draw diagrams.

## Quick start

### One-click start

| System | How |
| --- | --- |
| Windows | double-click `start.bat` |
| Linux, macOS | `sh start.sh` |

The script uses the installed Node.js if it is 22.5 or later. Otherwise it downloads a portable Node.js into `.tools/` (SHA-256 checked, nothing installed system-wide). It then installs missing packages into this folder, starts the server and opens the default browser. A `.env` file is optional here. The first run may need internet access; stop the server with Ctrl+C.

Only the Node.js part is portable: Hyper-V and a local DocXtractor still need Windows. The Linux and macOS download has **not been tested**.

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

## Static build on GitHub Pages

Every push to `main` publishes the frontend to <https://patchamama.github.io/docxtractor-lab/> (`.github/workflows/pages.yml`). The same output is built locally with `npm run build:static`, which writes `_site/` (git-ignored).

That build has **no backend and no disk**. The page runs in the browser and talks straight to the ELO Indexserver typed in the *Direct connection* card; the URL, the user and the password stay in that browser (localStorage) and are sent only to that Indexserver, the same `POST /rest/IXServicePortIF/<operation>` calls the server makes.

| Works without a backend | Needs one |
|---|---|
| Textreader: send a file or a sample invoice (archived in ELO, full text and preview waited for) | Previews and file reads from the server disk, logs, licences, learning files, tours and documentation |
| Textreader: OCR with character positions, and the OCR language list | The simulator, the SQL Server, restarts, VM power and the ABBYY engine: local processes and state |
| ELO / DATEV: send a PDF or TIFF through the IX importer, list objects by mask, read one object by id | The exchange-folder channel and the guided tour |
| Workflows: the read-only scan of the repository (storage forms, workflow templates, ribbon buttons) | The Watcher: it watches a folder on the local machine |
| Documentation: the guide and the workflow diagrams, shipped as markdown with the build | The Word/HTML/Markdown export and the painted reference invoices |
| Exchange folder: the Standard XML Import request (stack id, file names, `import.xml`) built in the page | Writing that stack into the exchange folder, watching it and reading its logs |
| Database: opens the web SQL client you configure (CloudBeaver, Adminer, ...) | Reading the tables here: a browser has no TCP sockets, and neither SQL Server nor PostgreSQL speaks HTTP |
|  | The five painted reference invoices (`/api/ocr/samples`) and the Word/HTML/Markdown export |

Everything else says so where its controls would be: *Not available in this build: it requires a backend or disk access (reason)*.

Two conditions for the direct calls: the browser must reach the Indexserver, and the Indexserver must allow this origin (CORS). A lab behind the server's network, or without CORS, refuses the call and the page reports what the Indexserver answered.

### The version in the header

It is derived from git, never typed: the nearest tag names the release, the commits after it add `+N`, and the commit id goes in the tooltip (`git describe --tags --always`). Tag the release before the push that deploys it and the header shows the clean version; no file has to be edited and nothing can go stale. `npm run build:static` writes the same record to `version.json`.

### Endpoints the static build calls

The *Direct connection* card lists every endpoint the page uses, with its URL, what it is for and its status:

| Endpoint | URL | How it is detected |
|---|---|---|
| ELO Indexserver (REST) | typed there: `http://host:9090/ix-Repository` | `processOcr {queryLanguages:{}}` |
| Textreader | through the Indexserver | the same call: the Indexserver is what drives the Textreader |
| Document manager (upload) | the URL `checkinDocBegin` returns | derived from the Indexserver URL |
| Streams (text, preview, positions) | the URLs `checkoutDoc` and `processOcr` return | derived from the Indexserver URL |

**Check endpoints** reports four states: *not configured*, *no answer* (network or CORS, with the browser's message), *the Indexserver answers, this one failed* (the OCR operation or permissions, with the Indexserver's message), and *answers* (with the latency and the OCR language count). The header of the page shows the same two verdicts in short form.

Only the Indexserver URL can be typed, because it is the only endpoint this page talks to: the Textreader has no usable HTTP API of its own (see the FAQ) and the other two URLs are handed out by the Indexserver for each job.

## The app, tab by tab

The user interface is in English. The header always shows the selected target and whether `CoordinatorKernel` is running.

| Tab | What you do | What you see | Writes? |
|---|---|---|---|
| **Connection** | A three-step wizard: 1 machine (this computer or a Hyper-V VM, with user and password, and a button to start or shut down VMs), 2 the DocXtractor folder (found by its program file on every drive, or picked in a folder window), 3 the ELO Indexserver for the Textreader and the workflows. Step 4 lists the web applications found (ELO WebClient, AdminConsole, Automation Services, Flows, DocXtractor ERP Datatransfer) with a link that opens each in a new tab The DocXtractor web clients that IIS serves (for example the Verifier at `/smartFIX/Clients/Verifier/#/TaskSelection`) get a link too. | The machine, its DocXtractor and ELO, and the state of each web application | **Yes:** can start or shut down a VM (confirmation needed) |
| **Exchange folder** | Pick one or many files, subsystem, category, priority, one stack per file or one batch; *Review trigger and import.xml*; *Send*; *Open the Exchange folder* | Every path written, `import.xml`, the trigger, a live flow with a spinner and the time spent waiting, the files of the stack (each opens in a window with highlighting, with a button for its folder), the log lines about the stack coloured, fields, tables, raw JSON or XML | Yes: Exchange directory; opening a folder of a VM connects to its share with the saved account |
| **ELO / DATEV** | Send a PDF or TIFF through ELO; choose forms and `INCOMING` or `OUTGOING` | Flow by `DX_STATUS`, metadata written back, every request as `curl`, list of objects with the form | Yes: ELO objects |
| **Textreader** | Select files, *Extract text*; *OCR with character positions* draws the boxes the OCR found over an image; *Restart the Textreader* or *Restart the Indexserver* | Plain full text, waiting time, download | Yes: archives in ELO; a restart interrupts the service (confirmation needed) |
| **Test invoices** | Choose format and engines, run one or all five cases, use the generator | Expected versus returned, field by field, with a score; summary table | Yes, per engine |
| **Viewer** | Open a PDF or XML file | PDF pages, invoice summary and lines from CII or UBL XML, XML embedded in ZUGFeRD | No: stays in the browser |
| **Simulator** | Choose a provider, switch the target, try an extraction, show the prompt | Fields found, missing or unknown keys, result JSON | Local only; an LLM provider receives the document |
| **Workflows** | *Scan the repository* | Forms with DocXtractor fields, workflow templates with highlighted nodes and diagrams, callers, ribbon buttons | No |
| **Watcher** | *Start watching* while another system sends | New and changed stacks, files, `import.xml`; *Capture as local sample* | Local copy in `runtime/` |
| **Compare** | Open after some runs | The last five results side by side, differences highlighted. Lost on page reload | No |
| **Learning** | Show the learn tables, forget one key (a backup is saved first), send an invoice, teach the correct values with a learn file | What was read, and the learn rows before and after, with SQL to check them | **Yes:** deletes or restores one learn key and writes a learn file (`Invoice4Datev`) |
| **Guided tour** | Press *Run the tour* | A step-by-step report with a screenshot of the ELO WebClient for each change: the task, the workflow diagram with the active node, the invoice feed and the metadata DocXtractor wrote | **Yes:** files an invoice, starts the ELO for DATEV workflow on it and sets `DX_STATUS` (needs Edge or Chrome) |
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

**Complete diagrams** of the main workflows, with the choices of each person task and the DATEV ribbon buttons: [docs/workflows.en.md](docs/workflows.en.md).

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

**LLM credentials.** In the **Simulator** tab choose the provider and enter the model, the base URL (empty = the provider's default; `https`, or `http` on this machine) and the API key. **Test connection** sends a short request without any document and does not save; **Save** keeps the settings. The key stays in server memory until the server stops: it is never written to disk or returned to the browser, and a stored key is reused only for the same provider and base URL.

A rejected key, an unreachable address or an unusable answer (no JSON, or none of the requested fields) is reported as an error; the simulator's entries on the Logs tab give the reason for failed imports. Each result says whether rules or the LLM produced it, also in the `alteredBy` value of every field (`Simulator (rules)` or `Simulator (LLM <provider> <model>)`).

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

### Local access data

Accounts for each machine can be kept in `runtime/connection-hints.json`. **Git ignores the whole `runtime/` folder**, so the passwords are never published. The file is a list; an entry applies to the machines whose name contains `match` (any case). See [docs/connection-hints.example.json](docs/connection-hints.example.json).

| Entry | Used for |
|---|---|
| `windows` (or `user`/`password`) | Entering a VM by PowerShell Direct: offered as "use the suggested account" |
| `sql` | Default server, login and password of the **Database** and **Learning** tabs, when `.env` sets none |
| `elo` | Indexserver URL, user and password offered in step 3 |
| `postgres`, `adminConsole`, `webClient`, `setup` | Only stored for your reference: the app does not use them |

The browser never receives a password from this file: the server applies it. **When the page opens, the app looks into this computer and every running VM with a known account. If only one machine has DocXtractor it is chosen with its folder, and if only one has the Textreader with ELO it is connected.** Machines without a known account are listed so that you can enter one.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Start the web app |
| `npm test` | Unit tests; no VM or ELO needed |
| `npm run samples` | Write the five invoices and expected JSON to `samples/` |
| `npm run suite -- docxtractor textreader elo` | Measure against the **running** app and real engines |
| `npm run simulator` | Standalone simulator; Indexserver subset at `http://127.0.0.1:5300/ix-sim`. It does not load `.env`: set variables in the shell |
| `npm run build:static` | Assemble `_site/`, the static build published on GitHub Pages (no backend, no data) |

## Safety

- The server listens on `127.0.0.1` and rejects foreign `Host`, `Origin` and cross-site requests. **It has no user login.**
- Passwords in `.env` are not sent to the browser. A stored database password is used only with the configured server and user.
- PowerShell actions are allow-listed and receive arguments as data.
- License replacement and service restart require confirmation and are bound to the host you checked. The old license is backed up.
- Log and database masking is **best effort**. Treat logs as sensitive.
- The **Learning** tab is the only one that changes the database. It deletes one learn key only after saving it to `runtime/learn-backups/`, refuses `$Default`, ties each deletion or learn file to the host the data was read from, and can restore a backup. Use it on a test system.
- An independent security review covered the first version, and its six important findings were fixed. **The simulator, LLM extraction and viewer were not reviewed.**

## Known limitations and roadmap

| Priority | Missing |
|---|---|
| High | Verification step: correct and confirm fields, and observe `export.xml` (never observed yet) |
| High | Show that learning **improves** an extraction: the learn rows are created, but no better result has been observed yet |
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

**Does DocXtractor learn from new invoices?** It stores learned data when a document is verified. In our test the learn tables of `Invoice4Datev` went from empty to filled (**tested**). A better extraction on the next invoice was **not** observed.

**What makes it learn?** According to the manual, the LearnModule uses documents **corrected or verified** before export. Sending an invoice and reading the result teaches nothing.

```text
send -> analyse -> verify or correct -> LearnModule -> samples -> rules -> next analysis
```

**Where is the learned data?** In `SF_LEARN_SAMPLES` and `SF_LEARN_RULES` of the database of each subsystem, for example `DocXtractor_DB` for `Invoice4Datev` and `DocXtractor_Matching_DB` for `Invoice` (**tested**). The **Learning** tab lists both tables.

With ELO for DATEV there is also a file step: after the formal check ELO creates a learning file for DocXtractor (**code**). A [community post](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(90C776CF-C839-7197-7929-9BF195271BB9)>) about DocXtractor 6 SP03 reports that these files are written to the subsystem's `AutoVerifier` folder; the path depends on the installation (**community**). The files are the **input** of the process, not the learned rules. On the analysed system `Invoice4Datev\AutoVerifier` existed and was empty (**tested**), which does not prove that nothing was ever learned.

**Is it per vendor?** In `Invoice4Datev` the keys we saw are `<recipient number>_<vendor number>`, plus `$Default`, which is shared (**tested**). For `Invoice` the manual names the vendor number `VE_VENDOR_NO`.

**Can learning be switched off?** The setting `LearnMode` has four values: 0 off, 1 learn and apply, 2 learn only, 3 apply only (**code**).

**Does DocXtractor create new vendors by itself?** We found no evidence of that. Vendors come from master data imported from the leading system; unknown or one-time vendors have a CPD handling (**code**, **manual**). Learning is not the same as creating a vendor.

**What happens with an unknown vendor or recipient?** The invoice is not rejected. In our test, number and amounts were read, vendor and recipient stayed empty and unverified, and nothing was exported after 60 seconds (**tested**).

**Can I trust the vendor data returned?** Check it. We saw a returned IBAN that differed from the printed one, and a credit note assigned to a different existing vendor (**tested**).

**How can I prove that it learned?** Open the **Learning** tab: show the learned data, optionally forget the key of the test vendor, send an invoice, teach the correct values and compare. New or changed rows prove that data was **stored**. To see whether results improve, send another invoice of the same vendor and compare the fields.

**Can I teach without the Verifier?** In `Invoice4Datev`, yes: the AutoVerifier takes a file `<GUID of the ELO document>.xml` from `Invoice4Datev\AutoVerifier`, applies its values, marks the document verified and sends it on. Ours was consumed within about 5 seconds and the stack left the state `Verifier` (**tested**, **code**). The `Invoice` subsystem has no such folder.

**Why did the next invoice not get better?** We do not know for certain. We tried with two vendors. With one that exists twice in the master data, the vendor stayed empty and the invoice number stayed cut off. With another, DocXtractor kept choosing a different vendor with the same street, although we had taught the right one. This suggests that identifying the vendor depends on the master data and that learning did not change it. The effective `LearnMode` could not be read.

**What happens if nobody verifies?** The stack waits in the state `Verifier`, even when ELO already shows `DX_STATUS = Done` (**tested**). In DATEV the AutoVerifier rejects stacks older than `MaxAgeImageStack` days (2 in the analysed installation) and exports them as `Invoice/Reject` (**code**).

**Can I watch an invoice go through the ELO workflow, with screenshots?** Yes, with the **Guided tour** tab or `node --env-file=.env scripts/guided-tour.mjs`. It files an invoice without `DX_STATUS = Start`, starts `sol.datev.accounting.Base` through the Indexserver API and follows it. For every change it stores the state read from the API and a Playwright screenshot of the WebClient. The report is `runtime/tours/<time>/report.html` (**tested**).

**What did the tour show on our test system?** The workflow runs its automatic nodes by itself and reaches the sub-workflow `Automatic Analysis`, where the node "Extract invoice data" waits for the ELO Automation Services. The task first belongs to *ELO Service* and, after about 25 seconds, to the user the ELOas works as. It then **does not advance**. The feed of the invoice shows an error from ELO Service: `Cannot read property "roles" from undefined (sol.datev.accounting.ix.functions.changeuser.js)`. We forwarded the node ourselves in a demo instance and got the same error from the next node. This points to a **configuration problem of the DATEV solution in that repository**, not to DocXtractor. We did not change that configuration (**tested**; the cause is an inference).

**Why does the tour then set `DX_STATUS` itself?** Because the workflow never reaches its own node "SET: DocXtractor status Start". The tour sets the same value and says so in the report. DocXtractor then answered in about 10 seconds, and the WebClient shows its result in the Form tab.

**Where do I see the active node in the WebClient?** Open **Tasks**, select the task, then **Task → Show workflow**. Finished nodes have a green border, the active one a clock. A task that belongs to another user, for example *ELO Service*, is not in your task list. The URL `#/task/<workflow>/<node>/` opens a task directly (**tested**).

**Can I open the folder of the Exchange files when DocXtractor runs in a VM?** Yes. The **Exchange folder** tab has *Open the Exchange folder* and, for every stack, *Open the stack folder*; the file window has *Open the containing folder*. For a VM the app connects to its administrative share (`\\<address>\C$`) with the account saved for that VM and opens it in the Explorer of this computer. The connection stays until you sign out of Windows. It needs that the VM was looked into in the **Connection** tab (**tested**).

**Every file in the Textreader tab ends with "no full text". What now?** The Textreader gets its documents from the ELO Indexserver, so check both. On the test VM the Textreader and iSearch were healthy, the Textreader's report log (`tr2-report.log`) showed no job since the day before, and the sender thread of the Indexserver (`ft-send-1`) was alive but idle after PostgreSQL connection errors. **Restarting the Indexserver service (`ELO-SRV01-1`) unblocked it**: the text came back in 70 s. The tab has *Restart the Textreader* and *Restart the Indexserver*. The Indexserver needs about three minutes before it answers again, and during that time it replies "403 Access Denied" (**tested**; the cause of the stall is an inference).

**What does the Textreader return, and how does it fit into ELO?** The Indexserver hands each archived document to ELO Textreader as one job per conversion, visible in `tr2-report.log`:

| Job | Output | Used for |
|---|---|---|
| **FT** (full text) | `text/plain; charset=utf-8` | The `fulltextContent` of the document and the iSearch index. This is what the Textreader tab downloads: plain text, no fields, no layout. |
| **OCR** (images, scanned PDFs) | `application/ocr-charpos` | Text with the position of each character (shown in the *OCR with character positions* card of the Textreader tab). |
| **PV** (preview) | `application/pdf` | The preview shown in the ELO clients. |

Tested on the test VM: a PDF gave its text in 38-70 s, and a PNG gave 297 characters of text (85 s) plus a PDF preview (98 s) while the queue was busy. The Indexserver also offers `processOcr`, which runs the OCR directly on image data. With output format 4 it returns a searchable PDF (**tested**). The character positions come with **output format 7**: the stream is an XML in UTF-16 with one `<ch idx=0 c=E org=E l=63 t=67, r=85 b=96 />` per character (recognised character, original character, box in image pixels, origin top left), and it can be read only once, under `/ix-Contelo/rest/getstream?...` (**tested**: 285 characters from a 1240 x 900 PNG). Formats 0-3, 5 and 8 returned an empty stream, so do not use them. The *OCR with character positions* card sends an image (PNG or JPEG) and draws a box per word or per character over it. A PDF can be uploaded too: the chosen page is turned into an image in the browser (pdf.js, about 1240 px wide) and that image is what the OCR reads and what the boxes are drawn on (**tested** with the sample invoice PDF). The card also paints the five sample invoices as PNG images, so you can test without a file of your own. If `processOcr` answers `Unknown ticket`, restart the Indexserver (the OCR service kept a session the Indexserver no longer knew; **tested**, cause inferred).

**How is a file sent to the Textreader, and how does the answer come back? Can it return Word, enriched PDF or HTML?** Through the **Indexserver REST API** (`POST {IX}/rest/IXServicePortIF/<operation>`, Basic authentication); the lab never calls the Textreader itself. *Way A, archiving* (button *Extract text*): `createDoc` and `checkinDocBegin` return an upload URL, the file bytes are posted there, `checkinDocEnd` archives it, and the Indexserver queues the conversion jobs for the Textreader (asynchronous: nothing comes back at once). The lab then asks `checkoutDoc` every 4 s until `docs[0].fulltextContent` has a URL and downloads the text from it; for images `docs[0].preview` also holds a PDF with a text layer (a PDF source gets no preview). *Way B, direct* (card *OCR with character positions*): `processOcr` is synchronous and answers with a one-time stream URL under `/rest/getstream` (format 7: character positions as XML; format 4: searchable PDF). **Word, enriched Word and HTML are not returned**: in its logs the Textreader produced only `text/plain`, `application/pdf` and `application/ocr-charpos` (from PDF, PNG, HTML and XML sources). Its configuration names the HTTP port `8100`, but on the test VM nothing listens there: the Textreader listens on 9060 (HTTP; every path tried answered 404, so **no usable API was found**), 9061, 50666 and 50667 (**tested**). Its ABBYY FineReader Engine 12.5 runs as child processes of the Textreader with an ELO OEM licence file that ELO writes to a temporary folder at each start; that licence data is inside ELO's own jar, so a small Java program (`scripts/abbyy/Convert.java`) can start the same engine with it. **Tested on the test VM** (with your authorisation to use ELO's licence there): it converted a one-page PDF invoice to DOCX (one table of 18 rows), HTML, RTF, XLSX, ODT and TXT, with 17 s of recognition, and its text was more exact than the lab's ("Zoll" instead of "Zoil"). What is installed is the *FineReader Engine* only: there is no FineReader window to open (no `FineReader.exe`, nothing in the installed programs), and the licence is an OEM *Engine* licence, not one for the desktop product. The lab's own button works anywhere and needs no licence: Word, HTML and Markdown are **built by the lab** from the word boxes: the *Convert to Word, HTML and Markdown* button of the *OCR with character positions* card OCRs every page of a PDF (up to 30) and rebuilds headings, paragraphs and tables from the layout, so the result is a good reconstruction, not ABBYY output (**tested**: a 12-line invoice came out as a Markdown table, and the Textreader itself read the generated `.docx`). The same explanation is in the Textreader tab.

**Can I send Word or text files, and is the preview returned? What does a request with curl look like?** Yes: the Textreader tab accepts PDF, images, Word (`.docx`), Excel (`.xlsx`), `.txt`, `.xml` and `.html`. When the Textreader has made the **preview PDF** that ELO clients show, the tab has a *Show the preview* button that opens it in a window. **Tested on the test VM**: a Word file gets a preview PDF (35 KB) a few seconds after the text; a PDF and a plain `.txt` get **none** (ELO shows them as they are). The commands below were all run against the test VM (they need `jq`):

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

Every command was run against ELO; the Textreader tab shows the same block.

**Direct conversion with ABBYY FineReader (Word, HTML, RTF, Excel, ODT, text).** The Textreader tab has a card *Direct conversion with ABBYY FineReader*: choose a PDF or an image, the language and the formats, and the lab starts the **ABBYY FineReader Engine that ELO installed for its Textreader, on the machine chosen in the Connection tab**. A small Java program (`scripts/abbyy/Convert.java`), sent by the action `ps/actions/abbyy-convert.ps1`, starts the engine in place with ELO's own licence class, converts, returns the files and removes its temporary folders. **The engine and the licence are not part of this repository** (they are third-party software and an ELO OEM licence, and the repository is published): they are read where ELO put them (`C:\ELO\...`). It needs a machine with ELO and its Textreader installed (not the simulator). **Tested** on the test VM: a one-page invoice gave DOCX, HTML, RTF and TXT in about 60 s (40 s of them loading the engine), and a 12-line invoice a DOCX with one table of 18 rows. This is the real ABBYY result, more faithful than the lab's own reconstruction (*Convert to Word, HTML and Markdown*), which works on any machine and needs no licence.

The card in the Textreader tab offers the same engines and formats as `/finereader.html`: the local copy in `vendor-abbyy` (chosen first if it is there) or the engine of the ELO machine, and Markdown too. **Tested** with the local copy: a three-page English PDF (23 s, all pages, one rule between pages in the Markdown) and a scanned German PDF without a text layer (8 s).

**Which subsystems can I send to in the Exchange folder tab?** The list is read from the selected machine. A subsystem without the smartBlock `StdXmlImport` is shown but cannot be chosen, because its importer never reads the Exchange folder. If the machine does not answer, only `Invoice` and `Order` are offered: these two were tested; the others were **not tested**.

**Try it on its own: `start_finereader.bat` / `start_finereader.sh`.** They start the lab (through `start.bat` / `start.sh`) and open `/finereader.html`: upload PDFs or images, choose the engine, tick Word, HTML and Markdown (and RTF, Excel, ODT, text) and download the results, with a preview of the Markdown and of the HTML. The engine is either **a local copy** in the folder `vendor-abbyy` or **a machine with ELO** (button *Check this machine*). `vendor-abbyy` is ignored by git and must never be committed: create it with `powershell -ExecutionPolicy Bypass -File scripts\abbyy\copy-engine.ps1 [-VmName 'Contelo 25']` (about 2 GB: the engine, ELO's OCR worker jars with the licence data, and ELO's Java, copied from an ELO machine). **Tested** with the copy on the PC that runs the lab: 12 to 30 s per PDF, with no VM running. Markdown is not an ABBYY format: it is written from ABBYY's XML export (lines and tables; **tested**: a 12-line invoice became a Markdown table; a table that starts with data gets an empty header row, and rows with merged cells fall back to lines of text). The local copy and Hyper-V need Windows; `start_finereader.sh` also starts the page elsewhere, but only a machine reachable from there can then be used (**not tested** on Linux or macOS).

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

**Why is the vendor empty in DATEV?** In our first tests the test vendors did not exist in `DocXtractor_DB` (**tested** with SQL). With vendors from its master data a vendor was filled in, but not always the right one.

**How does learning work with DATEV?** The workflow `FormalCheck` creates a learning file and sets `DX_STATUS = DONE` (**code**). A [community post](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(3F5DB89E-10AB-EB9B-946A-CB49EE1F0D53)>) describes a case where `Done` was set before the formal check and affected learning files.

**Can invoices be imported automatically, without the ribbon button?** The IX Importer needs the container structure above. A [community discussion](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(67A13398-2317-1C8E-EA36-E010823EF2D7)>) covers doing it with an automation rule: what the button sets has to be reproduced by that rule.

---

ELO and DocXtractor are products of their respective owners. This is an independent test tool and is not an official ELO or Insiders product.
