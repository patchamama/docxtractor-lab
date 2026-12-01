# DocXtractor Lab

Local web app to test ELO DocXtractor 6 and the ELO Textreader. Full documentation (rendered in the app): `docs/docxtractor.{en,es,de}.md`.

## Run

Requirements: Windows, Node 22.5 or later, and for a VM target a user who is a Hyper-V administrator.

1. `npm install`
2. Create a file named `.env` in this folder (git-ignored) with:

```ini
LAB_PORT=5200
# Leave VM_NAME empty to test a DocXtractor installed on this machine.
VM_NAME=Contelo 25
VM_USER=
VM_PASSWORD=
DX_ROOT=C:\DocXtractorII_6
ELO_IX_URL=http://<vm-ip>:9090/ix-Contelo
ELO_USER=
ELO_PASSWORD=
# Object ID under which the "DocXtractor Lab" folder is created.
ELO_TEST_PARENT_ID=1
# SQL Server as seen from the DocXtractor host. Only SELECT statements are issued.
DB_SERVER=SRV01
DB_USER=
DB_PASSWORD=
```

3. `npm start`, then open `http://127.0.0.1:5200`.

`npm test` runs the unit tests.

## Safety

- The server listens on `127.0.0.1` only and rejects foreign `Host` and `Origin` headers. It has no user login: anyone who can use this machine's loopback can use it.
- Secrets stay in `.env`; they are never sent to the browser.
- Writing actions: Exchange submission, ELO object creation, Textreader archiving, license replacement and service restart. License replacement and restart require an explicit confirmation.
- Database access is limited to `SELECT` statements built by the app.
- Use it against test systems only.

## Simulator and test invoices

- `npm run samples` writes five reference invoices with expected results to `samples/`.
- `npm run suite -- docxtractor textreader elo` measures them against the running lab (`FORMAT=pdf|xml|zugferd`).
- `npm run simulator` serves the DocXtractor and Textreader simulator on port 5300; the app can also use it from the Simulator tab.
- Simulator LLM settings in `.env`: `LLM_PROVIDER` (rules, anthropic, openai, ollama), `LLM_MODEL`, `LLM_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`.
