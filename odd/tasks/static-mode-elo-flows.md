# Static mode: ELO flows that need no local backend

Bring to the static (backend-less) build the flows the local backend already does that are nothing but Indexserver REST calls: archiving a document and waiting for the Textreader, sending through the IX importer, listing objects by mask, and sending the repository's sample invoices.

## Specs

S1. Every backend flow that can be done from the browser with Indexserver REST calls also works in the static build: the browser issues the same operations the server issues, against the Indexserver configured in the Direct connection card.

S2. Specifically, with no backend behind the page: send a sample invoice (or a file chosen by the user) to the Textreader and read back the full text and the preview; send a PDF or TIFF through the IX importer (ELO / DATEV); list archived objects by mask; read one archived object by id; OCR with character positions and the OCR language list.

S3. Options that still need the local backend keep saying so with the specific reason, as before. Nothing that needs the SQL Server, the simulator, the local engine, local logs or local files may be offered as if it worked.

S4. A new deployment publishes the build and the deploy link sits at the top of the README.

## Tasks

| ID | Spec | What it covers | Commit |
| --- | --- | --- | --- |
| T1 | S1 | Port `ensureFolder`, `uploadDocument`, `textreaderExtract`, `sendViaIxImporter`, `findByMask` to `public/static-mode.js` | feat commit |
| T2 | S2 | Ship the sample invoices in the static build with a manifest | feat commit |
| T3 | S2 | Static UI: Textreader (archive + wait, samples, positions) and ELO (send, queue, object) | feat commit |
| T4 | S1 | Protocol-level tests against a stub Indexserver (13 tests in `test/static-mode.test.mjs`) | feat commit |
| T5 | S4 | README: deploy link at the top, plus what the static build can do now | feat commit |
| T6 | S4 | Deploy and verify the live site | pending |

## Log

L1 (user, verbatim): "hay funcionalidades que hace el backend que se pueden hacer directamente en el frontend cuando el backend está offline, me gustaría que se implementen en el frontend, así por ejemplo enviar documentos de ejemplo al textreader o accesos a funcionalidades de elo que están implementadas en el backend que también se pudieran hacer en el frontend directamente deseo que se brinde también esa posibilidad. Agrega esas opciones y has deploy nuevo, más pon el enlace del deploy en el readme al principio."

L2 (evidence): every step of `textreaderExtract` and `sendViaIxImporter` is an Indexserver operation (`findFirstSords`, `createSord`, `checkinSord`, `createDoc`, `checkinDocBegin`, POST of the bytes to the document manager URL, `checkinDocEnd`, `checkoutDoc`, stream download, `checkinMap`) — see `lib/elo.mjs:89-200`. None of them needs the local disk or a local process.

L3 (verified before deploy): 162 tests, 0 failures, 1 skipped; headless Chrome on the built site shows the sample card with the five invoices, the own-file card, the positions card, the ELO send/queue/object cards, the Logs tab still refusing, and zero page errors or failed responses. Local mode keeps its own tabs with no static notice.

L4 (limit, told to the human): the new flows are verified against a stub Indexserver at the protocol level, not against a live ELO. The exact operations match `lib/elo.mjs`, but a real Indexserver can differ (mask ids, permissions, the document manager URL), so the first real send is still the acceptance test.

L5 (live evidence, 2026-12-14): `main` at e75d936 deployed by the Pages workflow (build + deploy green). On https://patchamama.github.io/docxtractor-lab/: `version.json` says 0.5.0, `samples/index.json` lists the five invoices, `samples/case-1_CB-2026-10481.pdf` answers 200, headless Chrome detects the static build from the host alone, shows the sample, own-file, positions, ELO send, ELO queue and ELO object cards, and keeps the Logs tab refused; zero page errors and zero failed responses.
