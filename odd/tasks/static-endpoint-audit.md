# Endpoint audit for the static build

Every endpoint the frontend calls, classified again after the Workflows and Documentation tabs were ported: the ones that only read files shipped with the build, or that are nothing but Indexserver calls, run in the browser.

## Specs

S1. Every endpoint the frontend calls has a verdict: done in the browser, or refused with the specific reason it needs the local backend.

S2. Workflows runs in the browser: the read-only repository scan (storage forms, workflow templates, ribbon buttons) is Indexserver work with no Node APIs, so the same module the server uses runs in the page.

S3. Documentation runs in the browser: the guide and the workflow diagrams are markdown files in the repository, shipped with the build.

S4. Reading those files needs no credentials: only the handlers that talk to the Indexserver ask for the Direct connection settings.

S5. Reasons that became inaccurate (the sample PDFs now ship with the build) say what is actually missing.

## Tasks

| ID | Spec | What it covers | Commit |
| --- | --- | --- | --- |
| T1 | S1 | Audit all 55 endpoints the frontend calls | feat commit |
| T2 | S2 | `/api/elo/integration` direct through `lib/discovery.mjs` | feat commit |
| T3 | S3 | `/api/doc` direct from the shipped `docs/*.md` | feat commit |
| T4 | S4 | Lazy Indexserver client in `createApi` | feat commit |
| T5 | S5 | Two reasons corrected, README tables updated | feat commit |

## Audit result

endpoints called by the frontend: 55  |  direct: 8  |  needs backend: 47

### Done in the browser

/api/doc
  /api/elo/integration
  /api/elo/object
  /api/elo/queue
  /api/elo/send
  /api/ocr
  /api/ocr/languages
  /api/ocr/positions

### Needs the local backend, with the reason it gives

Word, HTML and Markdown are built by the local backend
     /api/ocr/export
  it browses the disk of the local machine
     /api/browse
  it connects to the SQL Server from the local backend
     /api/db
  it deletes learning files on the server disk
     /api/learn/forget
  it opens a folder on the server disk
     /api/open-folder
  it powers a machine on through a local script
     /api/vm/power
  it restarts a local process
     /api/elo/restart, /api/restart
  it restores learning files on the server disk
     /api/learn/restore
  it starts a browser on the local machine
     /api/tour/start
  it watches a folder on the local machine
     /api/watch
  it writes the learning files to the server disk
     /api/learn/teach
  it writes the licence to the server disk
     /api/license/install
  the ABBYY engine is started as a local process
     /api/ocr/direct
  the ELO importer runs in the local backend
     /api/send
  the FineReader engine is looked for on the server disk
     /api/finereader/status
  the FineReader engine is started on a machine through the local bridge
     /api/finereader/machine
  the XML and ZUGFeRD variants are built by the local backend (the PDFs ship with this build)
     /api/samples
  the captures are files on the server disk
     /api/capture, /api/captures
  the configuration is held by the local server
     /api/config
  the connection is held by the local server
     /api/elo/connect
  the engines are looked for on the local machine
     /api/engines, /api/status
  the file is read from the server disk
     /api/file
  the generated files are written to the server disk
     /api/generate
  the guided tours are files on the server disk
     /api/tours
  the learning backups are on the server disk
     /api/learn/backups
  the learning files are on the server disk
     /api/learn/list, /api/learn/options, /api/learn/state
  the learning invoices are on the server disk
     /api/learn/invoice
  the licence files are on the server disk
     /api/license, /api/license/inspect
  the logs are files on the server disk
     /api/logs, /api/logs/related
  the machines are discovered by the local server
     /api/targets
  the machines are probed by the local server
     /api/target/probe
  the model list is asked for by the local backend
     /api/sim/models
  the painted reference invoices are built by the local backend (the PDFs ship with this build)
     /api/ocr/samples
  the preview is rendered from files on the server disk
     /api/preview
  the simulated DocXtractor runs in the local backend
     /api/sim, /api/sim/config, /api/sim/extract, /api/sim/prompt
  the stack status is read through the local Indexserver client
     /api/stack
  the target machine is held by the local server
     /api/target

## Log

L1 (user, verbatim): "creo que los workflows si se pudieran obtener directamente sin backend pues es un acceso a un endpoint, asi que revisa los endpoints a los que se llama y refactoriza por si se quedaron algunos sin ver"

L2 (evidence): `lib/discovery.mjs` runs five read-only Indexserver operations (`createSord` for the mask list, `checkoutDocMask`, `findFirstWorkflows`, `checkoutWorkFlow`, `findFirstSords` for "Action definition") and imports nothing from Node; `lib/workflow-docs.mjs` builds the mermaid diagram from that data with no Node APIs. `GET /api/doc` only reads `docs/{docxtractor,workflows}.{en,es,de}.md`, which are repository files.

L3 (two defects found and fixed while verifying in Chrome): the browser resolved `../lib/discovery.mjs` from `/docxtractor-lab/static-mode.js` to `/lib/discovery.mjs`, outside the site, so the path is now resolved from `import.meta.url` per environment and the build publishes `lib/` next to the page; and `createApi` built the Indexserver client before dispatching, so `/api/doc` demanded credentials it does not need.

L4 (still refused, on purpose): the Word/HTML/Markdown export (`lib/ocr-export.mjs` needs Node to zip), the painted reference invoices (built by `lib/invoice.mjs`, which needs Node), the Watcher (watches a local folder), the SQL Server, the simulator, the logs, licences, learning files and tours (local files), restarts and VM power (local processes).

## Second pass (user: "se puede mejorar mucho más")

Same method, handler by handler. Three verdicts changed and two reasons were wrong.

endpoints called by the frontend: 55  |  direct: 9  |  needs backend: 46

### Done in the browser after this pass

/api/doc
  /api/elo/integration
  /api/elo/object
  /api/elo/queue
  /api/elo/send
  /api/ocr
  /api/ocr/languages
  /api/ocr/positions
  /api/preview

### Corrections

| Endpoint | Before | Now | Evidence |
| --- | --- | --- | --- |
| `/api/preview` | needs the server disk | **direct** | `lib/stack.mjs` imports nothing and builds the stack id, the file names and `import.xml` in memory (`planStacks`) |
| `/api/db` | "connects to the SQL Server from the local backend" | refused, reason fixed | `lib/sql.mjs` loads the `mssql` driver: the browser has no TCP sockets and Transact-SQL has no HTTP endpoint. The Database tab opens a web SQL client instead |
| `/api/learn/*` | "the learning files are on the server disk" | refused, reason fixed | the learning tables live in the SQL Server; only the backups are files on the disk |

### Impossible without a backend, and why

- **SQL Server / PostgreSQL** (`/api/db`, `/api/learn/*`): the browser cannot open a TCP connection or speak TDS/postgres wire protocol. Only a web SQL client (its own HTTP UI) is reachable, which is what the Database tab now offers as a link.
- **`/api/sim/models` and `/api/sim/extract`**: the calls are plain HTTP to the provider, but `lib/models.mjs` pulls `lib/extract.mjs`, which needs `node:fs` and `node:zlib` to read invoices. The Simulator tab also needs the simulated DocXtractor. Left with the backend on purpose, not by oversight.
- **`/api/ocr/export`**: a `.docx` is a zip and browsers can deflate (`CompressionStream`), so it is possible, but it means porting `lib/ocr-export.mjs` off `node:zlib` and `Buffer`. Written down as a candidate, not done here.
