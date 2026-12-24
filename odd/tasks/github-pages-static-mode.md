# GitHub Pages deployment with a static (backend-less) mode

Publish the DocXtractor Lab frontend on GitHub Pages so it can be used from the browser, keeping only the features that work through direct calls to Textreader and other reachable APIs, and marking the rest as unavailable because they need a backend or disk access.

## Specs

S1. The repository publishes its frontend on GitHub Pages, built from `main` on every push, at `https://patchamama.github.io/docxtractor-lab/`. No manual step is needed to refresh it.

S2. In the published build, every option that can work through a direct browser call to Textreader or another directly reachable API keeps working: the user supplies the endpoint (for example the ELO Indexserver/IX base URL or the Textreader URL) and the browser calls it directly, without going through the local Node server.

S3. Every option that cannot work without the local backend shows, in place of its controls, the message that it is not available because it requires a backend or disk access. The message names which backend it needs. The option never fails silently and never shows an empty or broken panel.

S4. The local run (`npm start`, `docker compose up`) behaves exactly as before: no feature is hidden or degraded when the Node server is present.

S5. The repository publishes a signed-off release that includes the static build, with notes in Spanish and English.

## Tasks

| ID | Spec | What it covers | Commit |
| --- | --- | --- | --- |
| T1 | S1 | Static build (`scripts/build-static.mjs`), Pages workflow, relative asset paths, static-mode detection | feat commit |
| T2 | S2 | `public/static-mode.js`: the browser calls `processOcr` (positions), `processOcr` languages and `checkoutSord` on the Indexserver with Basic auth | feat commit |
| T3 | S3 | Availability map with one reason per endpoint, tab gates and per-feature notices in the Textreader tab | feat commit |
| T4 | S4 | Local run unchanged: full suite plus a headless Chrome check against the running server | verified |
| T5 | S5 | README.md and README.es.md sections, version bumped to 0.4.0 | feat commit (tests and docs travel with the behavior) |

## Log

L1 (user, verbatim): "me gustaria que se haga un release en https://github.com/patchamama/docxtractor-lab y un deploy"

L2 (user, verbatim, answering what "deploy" means): "deseo que se haga un deploy en gh del frontend de forma que se pueda usar con las opciones que sean posible directamente con llamadas a textreader y otras api que se puedan hacer directamente, en el caso de funcionalidades que requieren un backend que se ponga que no está disponible porque requieren de un backend o acceso al disco."

L3 (user, decision): release target is the existing `v0.3.1` tag, notes in Spanish and English. Done before this feature: https://github.com/patchamama/docxtractor-lab/releases/tag/v0.3.1

L4 (scope, decided while mapping): the only Textreader feature that needs nothing but the Indexserver is the OCR with character positions (`processOcr`, output format 7, plus the character stream). Archiving a document and waiting for its full text needs the local importer, so it is refused with that reason. Reading an object by id (`checkoutSord`) and the OCR language list are also direct.

L5 (constraint, told to the human): a direct call only works if the browser can reach the Indexserver and the Indexserver allows this origin (CORS). The app cannot bypass that; when the call is refused, the page shows what the Indexserver answered.

L6 (security note for review): in the static build the Indexserver URL, user and password are stored in that browser's localStorage and sent to the configured host only. Stream downloads are refused when the issued URL points at another origin, the same rule `lib/elo.mjs` applies on the server.

L7 (release): the public release v0.3.1 with notes in Spanish and English was published before this feature, on the existing tag. This feature bumps the version to 0.4.0; publishing its own release stays a human decision.

L8 (delivery shape): the work is 789 authored changed lines in two commits, past the ~400-line slice. Boundary as committed: slice 1 = the whole mechanism (shared parser, static module, wiring, build script, workflow, tests) because a module without its wiring does not produce a deployable site; slice 2 = this tracking document. Delivered by pushing the feature branch to `main`, because the Pages workflow only deploys from `main`.

L9 (deploy evidence, 2026-12-14): Pages enabled with `build_type=workflow`; `main` at 129f5c2 deployed by run 49282234513 (build + deploy green). Live checks on https://patchamama.github.io/docxtractor-lab/ without any query flag: `/`, `app.js`, `static-mode.js`, `ocr-parse.mjs`, `vendor/mermaid.js`, `vendor/pdf.mjs` and `version.json` all answer 200; `version.json` says 0.4.0; headless Chrome reads health "Static build: the browser talks straight to the ELO Indexserver", shows the Direct connection card, and reports no page errors and no failed responses. The first run failed in `npm ci` because the version bump broke package-lock.json; fixed in 129f5c2 and pinned by test/versions.test.mjs.

L10 (open): a v0.4.0 release for this feature is prepared but not published; that stays a human decision.
