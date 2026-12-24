# Endpoint panel and detection in the static build

Show, in the static build, which endpoints the page calls, let the Indexserver URL be set in Connection, and detect whether the Indexserver and the Textreader answer.

## Specs

S1. The Connection tab of the static build lists every endpoint the page uses, what each one is used for, and where its URL comes from.

S2. The Indexserver URL is editable there. The other three (document manager upload, streams, Textreader) are derived from it, and the page says so instead of offering a field that cannot work.

S3. A status panel says whether the Indexserver answers (reachable, authenticated, latency) and whether the Textreader answers through it. The four states are distinguishable: not configured, unreachable (network or CORS), reachable but the OCR operation failed (Textreader or permissions), and answering.

S4. The header of the page shows that status in a short form, and it is refreshed when the settings change.

S5. The reason a direct Textreader URL is not offered is visible in the UI: this build reaches the Textreader through the Indexserver, and no usable direct Textreader HTTP API exists (tested, see README FAQ).

## Tasks

| ID | Spec | What it covers | Commit |
| --- | --- | --- | --- |
| T1 | S1-S3 | `ENDPOINTS`, `IxError`, `probeEndpoints` in `public/static-mode.js` | feat commit |
| T2 | S1-S5 | Connection card with the endpoint table, URL field and Check button | feat commit |
| T3 | S4 | Header health in the static build | feat commit |
| T4 | S3 | Tests for the four states | feat commit |
| T5 | S5 | README section | feat commit |
| T6 | S5 | Deploy and verify live | pending |

## Log

L1 (user, verbatim): "mejora que se ponga en un panel de status si se detectan los endpoints a los que se llama como textreader y opción de poner url de estos endpoints en Connection pues puede ser que no se use elo api ix para algunos, pon ahí los endpoints necesarios que se usan"

L2 (evidence, `README.md:662` and `public/textreader-curl.js`): the lab never calls the Textreader itself. Every read and write is `POST {Indexserver}/rest/IXServicePortIF/<operation>`; the Textreader is driven by the Indexserver through `processOcr` and by the queued conversion jobs. A direct Textreader HTTP API was looked for and not found (port 8100 configured but nothing listening; 9060/9061/50666/50667 answer 404 on every path). So the page offers one editable URL and marks the rest as derived, and detection of the Textreader is `processOcr {queryLanguages:{}}` through the Indexserver.

L3 (verified before deploy): 165 tests, 0 failures, 1 skipped. Headless Chrome on the built site: the header reads "● Indexserver: not configured · ● Textreader: not configured", the Connection tab renders the four endpoint rows with their URL provenance and "used for" text, and with no credentials Check endpoints leaves the Indexserver and Textreader rows at "not configured", the other two at "derived from the Indexserver URL", with zero page errors and zero requests made.

L4 (test guard widened): `test/ui-modules.test.mjs` stripped `export function|const|let` but not `export class`, so the new `IxError` class looked like a syntax error. The guard now strips `export class` too.
