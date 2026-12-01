# Vollständige Workflow-Diagramme

Erzeugt von `scripts/make-workflow-docs.mjs` aus den Vorlagen des Test-Repositorys. Alle verbundenen Knoten sind dargestellt. In anderen Installationen können die Vorlagen abweichen.

**Legende:** blau 👤 = Aufgabe für eine Person · gelb = Knoten mit DocXtractor-Bezug · Raute = Entscheidung (ja/nein laut Verbindungstyp) · doppelter Rand = Sub-Workflow.

## Ribbon-Buttons und was sie starten

| Button im DATEV-Ribbon (Aktion) | Startet | Sendet an DocXtractor |
| --- | --- | --- |
| `CreateDynamicFolder` | `sol.datev.accounting.DynamicFolder` | Nein |
| `LockAndUnlockInvoice` | `sol.datev.accounting.Base.SetLock` (Vorlage in der Aktion benannt) | Nein |
| `StartConfigurationWorkflow` | Eine Serverfunktion; die Definition nennt keine Vorlage | Nicht geprüft |

Die üblichen Einstiege „Beleg ablegen“ und „Rechnung ablegen“ sind Client-Skripte, die der Scan nicht erkennt [community]; ihr Code wurde nicht geprüft.

## sol.datev.accounting.Base

Hauptworkflow einer Eingangsrechnung in ELO for DATEV. Analyse, formelle Prüfung und spätere Schritte werden als Sub-Workflows aufgerufen.

```mermaid
flowchart TD
  n0(["sol.datev.accounting.Base"])
  n11(["Ende"])
  n35["FEEDCOMMENT : Start invoice approval"]
  n39["MOVE : Move invoice to proper location"]
  n47["CHANGECOLOR : Unprocessed invoice"]
  n48["CHANGECOLOR : Processed invoice"]
  n63["PROCESS STATUS : Process"]
  n64["PROCESS STATUS : Done"]
  n76["PROCESS STATUS : Done"]
  n77["REMOVEACL : Remove ACL"]
  n81["CHANGERIGHTS : Change rights"]
  n86["CHANGEWFNAME : Change workflow name"]
  n87["CHANGEINVOICENAME : Change invoice name"]
  n91[["Automatic Analysis<br/>sol.datev.accounting.Base.Analysis"]]
  n92["Rejected"]
  n93["Done"]
  n97[["Clearing<br/>sol.datev.accounting.Base.Clearing"]]
  n98["Rejected"]
  n99["Approval"]
  n100["Formal Check"]
  n101(["Done"])
  n102[["Formal Check"]]
  n103["Rejected"]
  n104["Done"]
  n105["USERTOINDEX : clear"]
  n106["Done"]
  n107["Rejected"]
  n108[["Accounting<br/>sol.datev.accounting.Base.Accounting"]]
  n109[["DATEV Export"]]
  n110["Done"]
  n111["Rejected"]
  n112[["Approval<br/>sol.datev.accounting.Base.Approval"]]
  n113["Done"]
  n114["MOVE : Move rejected invoice"]
  n115[["Extend Business Partner<br/>sol.datev.accounting.Base.RequestBusinessPartner"]]
  n116["Done"]
  n123["Done"]
  n124[["Review<br/>sol.datev.accounting.Base.Review"]]
  n125["Rejected"]
  n126["DEFAULTVALUES: apply accounting defaults"]
  n127["MOVE : Move invoice to proper location"]
  n128["REMOVEACL : Remove ACL"]
  n129{"New business partner required"}
  n130["Skipped"]
  n131["DUPLICATE:Process invoice"]
  n132{"DECISION:Is Duplicate"}
  n133(["End"])
  n134["CHANGERIGHTS : Change rights"]
  n76 --> n77
  n48 --> n76
  n0 --> n81
  n86 --> n87
  n87 --> n39
  n91 --> n92
  n97 --> n99
  n97 --> n98
  n97 --> n100
  n92 --> n97
  n102 --> n103
  n103 --> n97
  n100 --> n102
  n108 --> n106
  n108 --> n107
  n107 --> n97
  n106 --> n105
  n63 --> n35
  n35 --> n47
  n112 --> n110
  n112 --> n111
  n110 --> n108
  n111 --> n97
  n109 --> n113
  n113 --> n48
  n98 --> n114
  n114 --> n64
  n115 --> n116
  n102 --> n104
  n124 --> n123
  n124 --> n125
  n125 --> n97
  n39 --> n124
  n93 --> n126
  n105 --> n127
  n127 --> n109
  n64 --> n128
  n128 --> n101
  n104 --> n129
  n129 -->|ja| n115
  n47 --> n91
  n91 --> n93
  n115 --> n130
  n81 --> n63
  n104 --> n86
  n99 --> n124
  n123 --> n112
  n126 --> n131
  n131 --> n132
  n132 -->|ja| n133
  n132 -->|nein| n102
  n77 --> n134
  n134 --> n11
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

### Entscheidungen

| Knoten | Bedingung für „ja“ |
| --- | --- |
| New business partner required | `ELO_WF_STATUS=BP_IS_MISSING` |
| DECISION:Is Duplicate | `ACCOUNTING_STATUS=13` |

## sol.datev.accounting.Base.Analysis

Prüft, ob DocXtractor zuständig ist, sendet das Dokument (DX_STATUS = Start) und wartet auf die Antwort.

```mermaid
flowchart TD
  n0(["sol.datev.accounting.Base.Analysis"])
  n1["👤 Extract invoice data"]:::user
  n2["👤 DocXtractor response"]:::dx
  n3["FEEDCOMMENT : Send to DocXtractor"]:::dx
  n4["STATUS : 1 Data analysis"]
  n8{"ZUGFeRD data read?"}
  n9["FEEDCOMMENT : Invoice data extracted"]
  n11{"DocXtractor installed?"}:::dx
  n12{"DocXtractor rejected?"}:::dx
  n13(["Rejected invoice"])
  n14(["Automatic analysis done"])
  n16["CHECK: Check FiscalYear in Datev Connect"]
  n17{"DocXtractor enabled by documentType"}:::dx
  n18["DEFAULTVALUES: apply accounting defaults"]
  n19["STATUS : DX_STATUS is SKIPPED"]:::dx
  n20["STATUS : DX_STATUS is SKIPPED"]:::dx
  n21["Extract Company Code in Datev Connect"]
  n22["Extract Business Partner in Datev Connect"]
  n23["SET: DocXtractor status Start"]:::dx
  n28["Remove rows with no tax fields"]
  n1 --> n8
  n8 -->|ja| n9
  n0 --> n4
  n4 --> n1
  n12 -->|ja| n13
  n2 --> n12
  n11 -->|ja| n17
  n17 -->|ja| n3
  n9 --> n19
  n19 --> n18
  n11 -->|nein| n20
  n20 --> n14
  n17 -->|nein| n20
  n18 --> n21
  n21 --> n16
  n3 --> n23
  n23 --> n2
  n16 --> n22
  n22 --> n14
  n12 -->|nein| n28
  n28 --> n16
  n8 -->|nein| n11
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

### Auswahl der Person (die Buttons der Aufgabe)

| Aufgabe | Mögliche nächste Schritte |
| --- | --- |
| Extract invoice data | ZUGFeRD data read? |
| DocXtractor response | DocXtractor rejected? |

### Entscheidungen

| Knoten | Bedingung für „ja“ |
| --- | --- |
| ZUGFeRD data read? | `ELO_WF_STATUS=EXTRACTED` |
| DocXtractor installed? | `ELO_WF_STATUS=DX_ENABLED` |
| DocXtractor rejected? | `DX_DOC_CLASS=Invoice/Reject` |
| DocXtractor enabled by documentType | `ELO_WF_STATUS=DX_ENABLED` |

## sol.datev.accounting.Base.FormalCheck

Die manuelle Prüfung durch eine Person. Die Knoten danach erzeugen die Lerndatei, mit der DocXtractor lernt.

```mermaid
flowchart TD
  n0(["sol.datev.accounting.Base.FormalCheck"])
  n1["👤 Formal check/manual capture"]:::user
  n2["Forward for approval"]
  n3["STATUS : 2 Formal check"]
  n4["CHANGEUSER : Formal check"]
  n5["Forward to clearing"]
  n6["FEEDCOMMENT : Formally checked"]
  n7{"Skip formal check?"}
  n8(["Rejected"])
  n9(["Done"])
  n10(["Skipped"])
  n11["DEFAULTVALUES : Apply defaults"]
  n12["LEARNFILE: Create Learnfile"]:::dx
  n13["LEARNFILE: Create empty learnfile"]:::dx
  n14["STATUS : DX_STATUS is DONE"]:::dx
  n15["STATUS : DX_STATUS is DONE"]:::dx
  n16["OCR:Clear map fields"]
  n17["OCR:Prepare OCR Info"]:::dx
  n21["MAPTOGRP: Convert for test"]
  n1 --> n2
  n1 --> n5
  n4 --> n1
  n7 -->|nein| n3
  n7 -->|ja| n10
  n5 --> n13
  n11 --> n7
  n12 --> n14
  n13 --> n15
  n15 --> n8
  n3 --> n16
  n16 --> n4
  n6 --> n17
  n17 --> n12
  n2 --> n6
  n14 --> n21
  n21 --> n9
  n0 --> n11
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

### Auswahl der Person (die Buttons der Aufgabe)

| Aufgabe | Mögliche nächste Schritte |
| --- | --- |
| Formal check/manual capture | Forward for approval · Forward to clearing |

### Entscheidungen

| Knoten | Bedingung für „ja“ |
| --- | --- |
| Skip formal check? | `ELO_WF_STATUS=SKIP` |

## sol.invoice.Base

Hauptworkflow einer Eingangsrechnung in ELO Invoice.

```mermaid
flowchart TD
  n0(["sol.invoice.Base"])
  n11(["Done"])
  n35["FEEDCOMMENT : Start invoice approval"]
  n39["MOVE : Move invoice to proper location"]
  n47["CHANGECOLOR : Unprocessed invoice"]
  n48["CHANGECOLOR : Processed invoice"]
  n63["PROCESS STATUS : Process"]
  n64["PROCESS STATUS : Done"]
  n76["PROCESS STATUS : Done"]
  n77["REMOVEACL : Remove ACL"]
  n81["CHANGERIGHTS : Change rights"]
  n86["CHANGEWFNAME : Change workflow name"]
  n87["CHANGEINVOICENAME : Change invoice name"]
  n91[["Automatic Analysis<br/>sol.invoice.Base.Analysis"]]
  n92["Rejected"]
  n93["Done"]
  n94["Done"]
  n95["Rejected"]
  n96[["Line Approval<br/>sol.invoice.Base.ApprovalLines"]]
  n97[["Clearing<br/>sol.invoice.Base.Clearing"]]
  n98["Rejected"]
  n99["Approval"]
  n100["Formal Check"]
  n101(["Done"])
  n102[["Formal Check<br/>sol.invoice.Base.FormalCheck"]]
  n103["Rejected"]
  n104["Done"]
  n106["ERP Export"]
  n107["Rejected"]
  n108[["Accounting<br/>sol.invoice.Base.Accounting"]]
  n109[["ERP Export<br/>sol.invoice.Base.Export"]]
  n110["Done"]
  n111["Rejected"]
  n112[["Approval<br/>sol.invoice.Base.Approval"]]
  n113["Done"]
  n114["MOVE : Move rejected invoice"]
  n115[["Manual posting<br/>sol.invoice.Base.ManualPosting"]]
  n116["Manual Posting"]
  n76 --> n77
  n48 --> n76
  n81 --> n63
  n0 --> n81
  n86 --> n87
  n87 --> n39
  n47 --> n91
  n91 --> n93
  n91 --> n92
  n96 --> n94
  n96 --> n95
  n39 --> n96
  n97 --> n98
  n92 --> n97
  n95 --> n97
  n102 --> n104
  n102 --> n103
  n104 --> n86
  n103 --> n97
  n100 --> n102
  n93 --> n102
  n108 --> n106
  n108 --> n107
  n107 --> n97
  n63 --> n35
  n35 --> n47
  n112 --> n110
  n112 --> n111
  n94 --> n112
  n110 --> n108
  n111 --> n97
  n109 --> n113
  n113 --> n48
  n98 --> n114
  n114 --> n64
  n64 --> n101
  n99 --> n86
  n77 --> n11
  n97 --> n99
  n97 --> n100
  n106 --> n109
  n108 --> n116
  n116 --> n115
  n115 --> n113
  n97 --> n116
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

## sol.invoice.Base.Analysis

Analyse in ELO Invoice: Versand über IX Importer oder Exchange-Verzeichnis, danach Warten.

```mermaid
flowchart TD
  n0(["sol.invoice.Base.Analysis"])
  n1["👤 Extract invoice data"]:::user
  n2["👤 DocXtractor response"]:::dx
  n3["FEEDCOMMENT : Send to DocXtractor"]:::dx
  n4["STATUS : 1 Data analysis"]
  n8{"Invoice data extracted?"}
  n9["FEEDCOMMENT : Invoice data extracted"]
  n10["👤 DocXtractor export"]:::dx
  n11{"DocXtractor?"}:::dx
  n12{"DocXtractor rejected?"}:::dx
  n13(["Rejected invoice"])
  n14(["Automatic analysis done"])
  n15{"Check extension"}
  n16{"NewDxExportMode?"}:::dx
  n17["SET: DX_STATUS Start"]:::dx
  n18{"eInvoicing enabled?"}
  n1 --> n8
  n8 -->|ja| n9
  n10 --> n2
  n8 -->|nein| n11
  n2 --> n12
  n0 --> n4
  n12 -->|ja| n13
  n9 --> n14
  n11 -->|nein| n14
  n12 -->|nein| n14
  n11 -->|ja| n15
  n15 -->|ja| n3
  n15 -->|nein| n14
  n3 --> n16
  n16 -->|ja| n17
  n16 -->|nein| n10
  n17 --> n2
  n18 -->|ja| n1
  n18 -->|nein| n11
  n4 --> n18
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

### Auswahl der Person (die Buttons der Aufgabe)

| Aufgabe | Mögliche nächste Schritte |
| --- | --- |
| Extract invoice data | Invoice data extracted? |
| DocXtractor response | DocXtractor rejected? |
| DocXtractor export | DocXtractor response |

### Entscheidungen

| Knoten | Bedingung für „ja“ |
| --- | --- |
| Invoice data extracted? | `ELO_WF_STATUS=EXTRACTED` |
| DocXtractor? | `ELO_WF_STATUS=SOLUTION_ENABLED` |
| DocXtractor rejected? | `DX_DOC_CLASS=Invoice/Reject` |
| Check extension | `ELO_WF_STATUS=TRUE` |
| NewDxExportMode? | `ELO_WF_STATUS=TRUE` |
| eInvoicing enabled? | `ELO_WF_STATUS=SOLUTION_ENABLED` |

## sol.datev.accounting.Base.SetLock

Wird vom DATEV-Ribbon-Button zum Sperren oder Entsperren einer Rechnung gestartet. Sendet nichts an DocXtractor.

```mermaid
flowchart TD
  n0(["sol.datev.accounting.Base.SetLock"])
  n1["👤 Set lock on Invoice"]:::user
  n2["Reklamieren"]
  n3["Reklamation aufheben"]
  n4["Feed:Set lock comment"]
  n5["Feed:Set unlock comment"]
  n6(["Finalize"])
  n9["Status:Lock Invoice"]
  n10["Status:Unlock Invoice"]
  n11["Cancel"]
  n12(["Finalize"])
  n13["CHANGECOLOR: lock document"]
  n14["CHANGECOLOR: unlock document"]
  n0 --> n1
  n9 --> n4
  n10 --> n5
  n2 --> n9
  n3 --> n10
  n1 --> n11
  n11 --> n12
  n1 --> n2
  n1 --> n3
  n4 --> n13
  n13 --> n6
  n14 --> n6
  n5 --> n14
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

### Auswahl der Person (die Buttons der Aufgabe)

| Aufgabe | Mögliche nächste Schritte |
| --- | --- |
| Set lock on Invoice | Cancel · Reklamieren · Reklamation aufheben |

## sol.datev.accounting.DynamicFolder

Wird vom DATEV-Ribbon-Button zum Anlegen eines Unternehmensordners gestartet (Maske „Company Search“). Sendet nichts an DocXtractor.

```mermaid
flowchart TD
  n0(["sol.datev.accounting.DynamicFolder"])
  n1["👤 Set client code"]:::user
  n2["Dynamischen Ordner erstellen"]
  n3(["Finalize"])
  n4["Create dynamic folder"]
  n5["Abbrechen"]
  n6["Delete folder"]
  n7(["Finalize"])
  n8["Move dynamic folder"]
  n9["Set dynamic folder data"]
  n0 --> n1
  n1 --> n2
  n1 --> n5
  n5 --> n6
  n6 --> n7
  n8 --> n3
  n2 --> n9
  n9 --> n4
  n4 --> n8
  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222
  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222
```

### Auswahl der Person (die Buttons der Aufgabe)

| Aufgabe | Mögliche nächste Schritte |
| --- | --- |
| Set client code | Dynamischen Ordner erstellen · Abbrechen |
