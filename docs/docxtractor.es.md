# ELO DocXtractor: cómo funciona y cómo probarlo

Entorno analizado: VM **Contelo 25** (equipo `SRV01`), DocXtractor 6.0 en `C:\DocXtractorII_6`, ELO Indexserver 25.00.010. Fecha de las pruebas: 30.11.2026.

Cada afirmación lleva su origen: **[probado]** ejecutado en esta VM, **[código]** leído en los scripts o configuración instalados, **[docs]** manual o curso de ELO / Insiders, **[community]** publicación de ELO Community.

## 1. Vista general

```mermaid
flowchart LR
  subgraph Entradas
    EX[Carpeta Exchange<br/>import.xml + trigger]
    IX[Repositorio ELO<br/>IX Importer]
    FL[ELO Flows<br/>script propio de Invoice]
    ML[Correo / carpeta<br/>Mailroom]
  end
  EX --> IMP
  IX --> IMP
  FL --> IMP
  ML --> IMP
  IMP[Importer] --> AN[Analyser<br/>OCR + extracción]
  AN --> VE{¿Todo seguro?}
  VE -- no --> VER[Verifier manual / AutoVerifier]
  VE -- sí --> LM[LearnModule]
  VER --> LM
  LM --> EXP[Exporter]
  EXP --> XML[export.xml]
  EXP --> ELO[Metadatos en ELO]
  AN <--> MDB[(Matching DB<br/>creditores, receptores, pedidos)]
  LM --> MDB
```

| Componente | Función |
|---|---|
| Activator | Servicio de Windows; necesario para arrancar el CoordinatorKernel [docs] |
| CoordinatorKernel | Controla los lotes (stacks) y los componentes; registra logs. **Sin él no se procesa nada** [docs] |
| Importer | Lee los lotes desde su canal de entrada [docs] |
| Analyser | Preprocesa la imagen, hace OCR, clasifica, extrae y valida [docs] |
| MatchingServer | Cruza los datos con la Matching DB [docs] |
| Verifier / AutoVerifier | Revisión de campos inseguros [docs] |
| LearnModule | Recoge ejemplos verificados y genera reglas [docs] |
| Exporter | Entrega el resultado al sistema destino [docs] |

## 2. Mandantes (subsystems) en esta instalación

| Mandante | Cómo recibe | Matching DB | Estado de las pruebas |
|---|---|---|---|
| `Invoice` | ELO Flows y, desde esta intervención, carpeta Exchange | `DocXtractor_Matching_DB` | Exchange **[probado]**; Flows **[código]** |
| `Invoice4Datev` | Repositorio ELO (IX Importer) | `DocXtractor_DB` | **[probado]** de punta a punta |
| `InvoiceClassic` | Repositorio ELO (IX Importer) | `DocXtractor_Matching_Classic_DB` | No probado |
| `Order` | Carpeta Exchange (de fábrica) | `DocXtractor_Order_DB` | Importación **[probado]** (5 s); es para pedidos |
| `Mailroom` | Correo y carpeta simple | `DocXtractor_Mailroom_DB` | No probado |

Además: `DocXtractor_Control_DB` (control de lotes) y `DocXtractor_Result_DB` (resultados, estadísticas y logs) [código][docs].

## 3. Canal A: carpeta Exchange (Standard XML Import)

Carpeta: `C:\DocXtractorII_6\<mandante>\Exchange` (clave `Import / ExchangeDirectory`) [código].

### Pasos

1. Crear la carpeta `Exchange\<StackID>\`.
2. Copiar dentro los archivos (PDF, TIFF, XML).
3. Escribir `Exchange\<StackID>\import.xml`.
4. **Al final**, crear el archivo vacío `Exchange\<StackID>.sf_import_start`. Es el **lanzador** (trigger).

```xml
<?xml version="1.0" encoding="UTF-8"?>
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="LAB_20261130_0" SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
```

| Atributo | Significado |
|---|---|
| `Category` | Categoría de entrada, según `Config\Categories.xml` |
| `Priority` | 1 (máxima) a 9 |
| `StackID` | Igual que el nombre de la carpeta y del trigger |
| `SubSystem` | Mandante |
| `DocID` | Páginas o archivos con el mismo `DocID` forman un documento |
| `LocationID` | Archivo relativo a la carpeta del lote |

**Lote de varias facturas:** o un lote por factura (recomendado para comparar), o varios `IMAGE` con distinto `DocID` en un lote.

### Estados del trigger [docs][probado]

```mermaid
stateDiagram-v2
  [*] --> sf_import_start
  sf_import_start --> sf_import_reading
  sf_import_reading --> sf_import_finished
  sf_import_reading --> sf_import_reading_error
  sf_import_finished --> sf_export_writing: tras verificación
  sf_export_writing --> sf_export_finished
  sf_export_writing --> sf_export_writing_error
```

### Resultado

- **`export.xml`**: lo escribe el Standard XML Export **después** de analizar y verificar. Si queda un campo inseguro, el lote espera en el Verifier. En las pruebas todavía **no se observó** un `export.xml`.
- **`lab_analysis_*.json`**: lo agrega este laboratorio en `Invoice` justo después del análisis. Tiene el mismo formato JSON que se envía a ELO Flows. **[probado]**: 63 campos, 43 con valor.

```json
{ "data": { "analyseresult": {
  "success": true, "subsystem": "Invoice", "documentClass": "Invoice/Default", "state": "ANALYSER",
  "fields": { "INV_AMOUNT": { "value": 774.69, "verified": true, "checkState": "OK",
              "geo": { "left": 2133, "top": 2268, "width": 99, "height": 31, "pageIndex": 0 } } },
  "tables": { "InvoiceItems": { "columns": ["..."], "rows": ["..."] } }
} } }
```

Prefijos de campos: `INV_` factura, `INVI_` posiciones, `VE_` emisor (creditor), `RE_` receptor, `TOP_` condiciones de pago.

## 4. Canal B: ELO Flows (mandante Invoice)

`Invoice` tiene scripts propios en `Invoice\Data\Custom\Databases` (`FlowsImporter.spl`, `FlowsExporter.spl`, `FlowsCommon.spl`) que reemplazan al importador y exportador estándar [código]. El Importer **pregunta** a ELO; ELO no le empuja nada.

URL base: `<IX sin /ix>/plugin/de.elo.ix.plugin.proxy/flows/api/v1/trigger/com.elo.flows/ELOBase/v2/GenericQuery?trigger=<FlowId>`

| Clave `[Flows]` | Valor por defecto | Uso |
|---|---|---|
| `FlowIdGetDocuments` | `DX_GET_DOCUMENTS` (aquí `DX_GET_INVOICE`) | Lista documentos pendientes |
| `FlowIdLoadDocument` | `DX_LOAD_DOCUMENT` | Devuelve el archivo en base64 |
| `FlowIdWriteInfos` | `DX_WRITE_INFO` | Escribe estado e ID de tarea |
| `FlowIdWriteMetaData` | `DX_FILL_INVOICE` | Entrega el resultado en JSON |
| `Category` | `Default` (aquí `Invoice`) | Categoría del lote |
| `SupportedDocFormats` | `pdf;tif;tiff` | Formatos |

```mermaid
sequenceDiagram
  participant DX as Importer / Exporter
  participant F as ELO Flows
  participant E as Repositorio ELO
  loop cada ciclo del Importer
    DX->>F: POST GenericQuery?trigger=DX_GET_INVOICE
    F->>E: busca documentos pendientes
    F-->>DX: singleFlowResult.data.data.documents.sords
  end
  DX->>F: LoadDocument { data: { guid } }
  F-->>DX: data.data.file (base64) + fileExtension
  DX->>F: WriteInfos DX_STATUS=IMPORTER
  DX->>F: WriteInfos DX_TASK_ID=StackID
  Note over DX: Analyser, Verifier, LearnModule
  DX->>F: WriteInfos DX_STATUS=ANALYSER / VERIFIER / LEARNMODULE / EXPORTER
  DX->>F: WriteMetaData (JSON analyseresult)
  DX->>F: WriteInfos DX_STATUS=DONE
```

El estado vive en el **aspecto** `DOCXTRACTOR` del documento, campos `DX_STATUS` y `DX_TASK_ID`. Valores: `IMPORTER`, `ANALYSER`, `VERIFIER`, `LEARNMODULE`, `EXPORTER`, `DONE`, `COORDINATOR`, `IMPORT_ERROR`, `EXPORTER_ERROR` [código]. El valor inicial que usa la función de prueba incluida es `START`.

El JSON de `WriteMetaData` incluye `archivId`, `archivDocId`, `taskId`, `documentClass`, `fields` (con `verified`, `geo`, `alteredBy`, `checkState`) y `tables`.

**No probado:** no se envió ningún documento por este canal. La definición interna de los flows en ELO tampoco se revisó; este contrato sale del lado DocXtractor.

## 5. Canal C: ELO for DATEV (Invoice4Datev, IX Importer)

El equivalente de Flows en ELO for DATEV es el **IX Importer**: DocXtractor busca directamente en el Indexserver [código][probado].

Búsqueda: máscara `Beleg`, campo `DX_STATUS` = `Start`, máximo 10 resultados.

```mermaid
sequenceDiagram
  participant A as Emisor (workflow o laboratorio)
  participant E as ELO Indexserver
  participant DX as Invoice4Datev
  A->>E: carpeta con máscara Beleg
  A->>E: documento hijo (Freie Eingabe) con PDF/TIFF
  A->>E: map ACCOUNTING_DATEV_DOCTYPE = INCOMING
  A->>E: DX_STATUS = Start
  DX->>E: ixFindSORD(Beleg, DX_STATUS, Start)
  DX->>E: descarga el documento hijo
  DX->>E: DX_STATUS = in DX Verarbeitung
  Note over DX: análisis y cruce con datos maestros
  DX->>E: metadatos ACCOUNTING_* y DX_STATUS = Done
```

Condiciones comprobadas:

- **Modo contenedor** (`ContainerMode=1`): el objeto encontrado es una carpeta; solo se importan hijos con máscaras de `ActiveDocuments` (`Freie Eingabe;Basic Entry`).
- El **valor de map** `ACCOUNTING_DATEV_DOCTYPE` debe ser `INCOMING` u `OUTGOING`. Si falta: `Assertion failed: invoiceType IN SET('INCOMING', 'OUTGOING')` en `DATEV.spl` y estado `Dokument kann nicht importiert werden`.
- `DX_STATUS` se pone **al final**.

Resultado de la prueba (20 s hasta `Done`):

| Metadato | Valor |
|---|---|
| `ACCOUNTING_NUMBER` | 732324 |
| `ACCOUNTING_DATE` | 20251208 |
| `ACCOUNTING_DUE_DATE` | 20251222 |
| `ACCOUNTING_DELIVERY_DATE` | 20251122 |
| `ACCOUNTING_NET_AMOUNT` | 651.00 |
| `ACCOUNTING_TOTAL_AMOUNT` | 774.69 |
| `ACCOUNTING_CURRENCY_CODE` | EUR |
| `DX_DOC_CLASS` | Accounting/Incoming |

Los importes y el número coinciden con el resultado de `Invoice` para la misma factura. No se completaron datos de creditor ni de empresa: dependen de los datos maestros de DATEV cargados en la Matching DB (hipótesis; no se verificó el contenido de la base).

En DATEV el resultado se escribe **tras el análisis** y la exportación posterior está desactivada (`ixOnExporterExportDocument() { }`) [código]. Para aprendizaje, una publicación de la comunidad describe los "Lerndateien" que genera `sol.datev.accounting.ix.functions.CreateLearningFile` y procesa el AutoVerifier [community].

### Pruebas con curl

```bash
# ELO_USER and ELO_PASSWORD come from your shell; never write them into scripts.
IX="http://<vm-ip>:9090/ix-Contelo/rest/IXServicePortIF"
curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/findFirstSords" \
  -d '{"findInfo":{"findByIndex":{"maskId":"Beleg"}},"max":5,"sordZ":{"bset":"72057594037927935"}}'

curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "$IX/checkoutSord" \
  -d '{"objId":"<id>","editInfoZ":{"bset":"0","sordZ":{"bset":"72057594037927935"}},"lockZ":{"bset":"0"}}'
```

Secuencia de envío: `createSord`, `checkinSord`, `createDoc`, `checkinDocBegin`, subir a la URL devuelta, `checkinDocEnd`, `checkinMap`, `checkoutSord`, `checkinSord`. La pestaña **ELO / DATEV** muestra cada petición con su `curl`.

> La subida al gestor documental debe enviar **los bytes del archivo** como cuerpo. Si se envía como `multipart`, ELO guarda el sobre HTTP como documento y DocXtractor falla con `File not supported`.

## 6. Textreader de ELO

El Textreader genera el **texto completo** de un documento archivado. No extrae campos de factura.

```mermaid
flowchart LR
  A[Archivo] --> B[Se archiva en ELO] --> C[ELO Textreader] --> D[fulltextContent .txt] --> E[Descarga]
```

La app archiva en `DocXtractor Lab/Textreader`, consulta `checkoutDoc` hasta que existe `fulltextContent` y lo descarga **[probado]** (PDF con texto). Un PDF digital ya trae texto; para evaluar OCR real hay que usar un escaneado.

La operación `processOcr` también existe y devuelve idiomas y dimensiones de página **[probado]**, pero el stream del resultado llegó vacío por REST, así que la app no la usa. Formato binario documentado: cabecera `EOCR` y, por carácter, texto, coordenadas y confianza [docs].

## 7. Aprendizaje, creditores y base de datos

### Cómo aprende [docs]

- El **LearnModule** actúa antes del export, sobre documentos **corregidos o verificados a mano**.
- Ejemplos en `SF_LEARN_SAMPLES`, reglas en `SF_LEARN_RULES` (Matching DB).
- Aprende posiciones de campos, contenidos, layout y umbrales de búsqueda.
- La configuración `LearnMode` permite: aprender y aplicar, solo aprender, solo aplicar, o nada.
- En `Invoice` la **clave de aprendizaje** es `VE_VENDOR_NO` de `SFI_VENDOR`: las reglas son por creditor.

```mermaid
flowchart LR
  ERP[ERP / DATEV / SAP] -->|MatchingDBImporter, ERP Datatransfer| V[(SFI_VENDOR)]
  V --> AN[Analyser]
  AN --> VER[Verificación]
  VER --> LM[LearnModule]
  LM --> S[(SF_LEARN_SAMPLES)] --> R[(SF_LEARN_RULES)] --> AN
```

### ¿Crea creditores nuevos?

**Aprender no es lo mismo que dar de alta un creditor.** Según las fuentes revisadas, los creditores de `SFI_VENDOR` llegan desde el sistema maestro (ERP, DATEV) mediante importación. Para proveedores desconocidos u ocasionales existe el tratamiento **CPD** (`CPD.spl`) [código]. En ELO Invoice hay además un flow (`DX_FILL_INVOICE_WITH_ERP`) relacionado con crear creditores nuevos [community]. No se encontró evidencia de que el DocXtractor inserte por sí solo creditores en la Matching DB.

### Tablas relevantes [código]

| Tabla | Contenido esperado |
|---|---|
| `SFI_VENDOR` (y `_INCOMING`, `_OUTGOING`) | Creditores |
| `SFI_RECIPIENT` (y variantes) | Receptores / sociedades |
| `SFI_BANK` | Bancos |
| `SFI_ORDER`, `SFI_ORDER_ITEM` | Pedidos y posiciones |
| `SFI_VAT_RATES`, `SFI_COUNTRY` | Tablas de referencia |
| `SFI_LEARNKEY`, `SFI_LEARN_TOP` | Claves y umbrales de aprendizaje |
| `SF_LEARN_SAMPLES`, `SF_LEARN_RULES` | Muestras y reglas |
| `sf_log` | Logs y cambios de estado (Result DB) |
| `sf_exported_docs` | Documentos exportados |

**Estado de la revisión:** revisado con SQL el 2026-12-01 (`SELECT`). Antes de la prueba de aprendizaje, las tablas de `Invoice` e `Invoice4Datev` estaban vacías; `InvoiceClassic` tenía 5 samples y 3 reglas, `Order` 20 y 13, `Mailroom` 8 y 8 **[probado]**.

```sql
SELECT TOP (50) * FROM DocXtractor_Matching_DB.dbo.SFI_VENDOR;
SELECT TOP (50) * FROM DocXtractor_Matching_DB.dbo.SF_LEARN_RULES;
SELECT TOP (50) stack_id, logtime, message FROM DocXtractor_Result_DB.dbo.sf_log WHERE logname = 'StackState' ORDER BY logtime DESC;
```

## 8. Carga de datos maestros por HTTP (ERP Datatransfer)

Servicio `shell2http` **[código]**; puerto 6060 para `Invoice` y 6061 para `Mailroom`. Sirve para **datos de cruce**, no para enviar facturas. Sin credenciales responde `401` **[probado]**.

| Método y ruta | Acción |
|---|---|
| `POST /insert`, `/insertDB` | Insertar datos |
| `POST /update` | Actualizar |
| `POST /delete`, `/deleteAll` | Borrar (**destructivo**) |
| `GET /status`, `/lastError` | Estado |

```bash
curl -u "$DX_ERP_USER:$DX_ERP_PASSWORD" "http://<vm-ip>:6060/status"
curl -u "$DX_ERP_USER:$DX_ERP_PASSWORD" -F "uplfile=@vendors.csv" "http://<vm-ip>:6060/insert"
```

El segundo ejemplo se deduce de la línea de comandos del servicio y no se ejecutó; el formato del archivo está en la documentación de ERP Datatransfer. **Aviso de seguridad:** la contraseña del servicio se ve en la lista de procesos de Windows. Conviene cambiarla y limitar el acceso al puerto.

## 9. Otros canales y cómo agregar un tipo nuevo

- **E-Mail Import** (`MailImport`) y **SimpleFileImporter**: activos en `Mailroom`. No probados.
- Si E-Mail Import y Standard XML Import conviven, cada Importer debe limitarse con `-SPLImport <modo>` [docs].

### Nueva clase de documento

1. Abrir **DocumentManager** en el mandante.
2. Crear la clase (copiando `Default` o `Base`), definir clasificación, campos, tablas, validaciones y clave de aprendizaje.
3. Marcar los campos a exportar.
4. Ajustar `Categories.xml` si hace falta una categoría de entrada.
5. Cambios solo en la rama **Custom**; los archivos de producto están firmados.
6. Reiniciar el CoordinatorKernel o "actualizar mandante" en el Coordinator.

### Nuevo canal de entrada

1. Activar el smartBlock (DocumentManager). Comprobar la licencia.
2. Configurar sus claves en el Configurator.
3. Revisar si algún script **Custom** reemplaza `OnImporterImportStack`: puede anular el canal (es lo que pasaba en `Invoice`).
4. Reiniciar y probar con un solo documento.

Un **mandante nuevo** necesita su propia carpeta Exchange, Matching DB, componentes y licencia [docs].

### Nueva pestaña en la app

Agregar la función en `public/app.js` (lista `TABS`) y su ruta en `server.mjs`. Si necesita ejecutar algo en el host, crear un script en `ps/actions/`.

## 10. Licencia

Carpeta: `C:\DocXtractorII_6\System\Config\License` [probado].

| Dato | Valor |
|---|---|
| Tipo | Demo SF6 |
| Expira | 30.03.2027 (UTC 22:00) |
| Páginas por día | **50** |
| Import & Export XML | Incluido |
| `E-Invoice Documents` | 0 |

La pestaña **License** lee la actual, valida un archivo nuevo (producto, firma presente, vencimiento), guarda copia en `C:\DocXtractorLab-backup` y reemplaza. La firma la verifica DocXtractor al arrancar. El reemplazo **no se ejecutó** en la VM. Error típico: `No license available for product 'SF6.0'. (COM19813)`.

## 11. Logs y diagnóstico

- Windows, registro **Application**, origen `smartFIX`.
- Archivos `.sfl` en `System\Log\<servidor>\`. Por defecto cada componente está en **`NoLog`**; se cambia a `DetailTS` en `System\Config\Components.cfg` y se reinicia [community][probado].
- El CoordinatorKernel también guarda logs en la Result DB [docs].
- Con `DetailTS` los archivos crecen rápido y pueden contener datos de las facturas. Volver a `NoLog` al terminar.

| Síntoma | Causa vista en esta VM |
|---|---|
| El trigger no se consume | Faltaba el smartBlock `StdXmlImport` **y** un script Custom reemplazaba el importador |
| `Dokument kann nicht importiert werden` + `File not supported` | Subida `multipart` guardada como documento |
| Mismo estado + `invoiceType IN SET(...)` | Falta el map `ACCOUNTING_DATEV_DOCTYPE` |
| CoordinatorKernel no arranca | Licencia no disponible |

## 12. Cambios hechos en la VM y cómo revertirlos

Copias de seguridad: `C:\DocXtractorLab-backup\20261130-110700`.

| Cambio | Archivo |
|---|---|
| smartBlocks `StdXmlImport`, `StdXmlExport` | `Invoice\Data\Custom\Databases\Blocks.xml` |
| Exchange primero, Flows si no hay nada | `FlowsImporter.spl` |
| Export estándar para lotes sin `$ArchivId` | `FlowsExporter.spl` |
| JSON de análisis para lotes de Exchange | `FlowsExporter.spl`, `Slotfunctions.spl` |
| No llamar a Flows sin `guid` | `FlowsCommon.spl` |
| Logging `DetailTS` en Importers/Exporters de Invoice e Invoice4Datev y en Analysers | `System\Config\Components.cfg` |

Revertir: restaurar `Invoice\CustomDatabases`, `Invoice\Blocks.xml` y `Components.cfg` desde el backup y reiniciar `smartFIX CoordinatorKernel`. El canal Flows se conserva en el código, pero **no se volvió a probar** después del cambio.

Datos de prueba creados: lotes `CLAUDETEST_*` y `CODEXTEST_*` en las carpetas Exchange, y en ELO la carpeta `DocXtractor Lab` (incluye intentos fallidos).

## 13. Usar la app

1. `cd docxtractor-lab` y `npm install`.
2. Crear un archivo `.env` (está ignorado por git) con las claves descritas en `README.md`.
3. `npm start` y abrir `http://127.0.0.1:5200`.
4. Ejecutarla con un usuario administrador de Hyper-V (PowerShell Direct).

| Pestaña | Para qué |
|---|---|
| Connection | Detectar instalaciones y ver servicios, componentes y mandantes |
| Exchange folder | Enviar facturas y ver carpeta, `import.xml`, trigger, espera y resultado |
| ELO / DATEV | Enviar por ELO y ver las peticiones con `curl` |
| Textreader | Texto completo |
| Watcher | Observar lo que envía otro sistema y capturar muestras |
| Compare | Comparar resultados |
| Database, License, Logs | Operación |
| Test invoices | Cinco facturas de referencia y generador, con esperado contra obtenido |
| Workflows | Descubrir máscaras, workflows, nodos y botones |

## 14. Workflows, máscaras y botones

Diagramas completos de los workflows principales: [workflows.es.md](workflows.es.md), también en **Documentation → Workflow diagrams** dentro de la app.

Lectura del repositorio de esta instalación **[probado]**: 117 máscaras, 346 plantillas de workflow, 85 botones definidos como `Action definition`. La pestaña **Workflows** repite el análisis y dibuja cada workflow con los nodos implicados resaltados.

### Máscaras con campos de DocXtractor

| Máscara | Campos | Uso |
|---|---|---|
| `Beleg` | `DX_STATUS`, `DX_DOC_CLASS`, `ACCOUNTING_DATACOLLECTION` | ELO for DATEV; es la que busca `Invoice4Datev` |
| `Receipt Document` | los mismos | ELO for DATEV (nombre en inglés; no configurada como `DocMask` del importador aquí) |
| `Eingangsrechnung` | `DX_STATUS`, `DX_DOC_CLASS`, `INVOICE_DATACOLLECTION` | ELO Invoice |
| `Incoming Invoice` | los mismos | ELO Invoice; es el `DocMask` configurado en `Invoice` |

Las cuatro permiten carpetas y documentos.

### ¿Hace falta una máscara concreta?

| Canal | Requisito |
|---|---|
| IX Importer (`Invoice4Datev`) | **Sí.** El objeto debe tener la máscara de `[IXImporter] DocMask` (`Beleg`) y `DX_STATUS=Start`. En modo contenedor, los hijos deben tener una máscara de `ActiveDocuments` (`Freie Eingabe`, `Basic Entry`) y además el map `ACCOUNTING_DATEV_DOCTYPE` |
| ELO Flows (`Invoice`) | La selección la hace el flow `DX_GET_INVOICE`; el estado va en el aspecto `DOCXTRACTOR`. Sus criterios internos no se revisaron |
| Carpeta Exchange | **No.** Solo cuentan `import.xml`, `Category` y `SubSystem` |
| Textreader | No requiere campos DX. Procesa el texto completo de documentos archivados |

El documento no necesita estar en una carpeta concreta para que el IX Importer lo encuentre: busca por máscara y estado en todo el repositorio visible para su usuario. La ubicación la fijan los workflows de la solución.

### Quién llama a quién

```mermaid
flowchart TD
  IB[sol.invoice.Base<br/>y BaseMitFlows] --> IA[sol.invoice.Base.Analysis]
  IA --> M{NewDxExportMode?}
  M --> S1[SET: DX_STATUS Start<br/>IX Importer]
  M --> S2[DocXtractor export<br/>sol.connector_dx.Export, subsystem Invoice<br/>carpeta Exchange]
  S1 --> W1[DocXtractor response<br/>espera INVOICE_DATACOLLECTION = DocXtractor]
  S2 --> W1
  DB[sol.datev.accounting.Base<br/>y BaseMitFlows] --> DA[sol.datev.accounting.Base.Analysis]
  DA --> C1[DocXtractor installed?<br/>enabled by documentType?]
  C1 --> E1[Extraer sociedad y socio en DATEV Connect]
  E1 --> S3[SET: DocXtractor status Start]
  S3 --> W2[DocXtractor response<br/>espera ACCOUNTING_DATACOLLECTION = DocXtractor]
  DB --> FC[sol.datev.accounting.Base.FormalCheck]
  FC --> L[LEARNFILE: Create Learnfile<br/>feedback de aprendizaje]
  L --> DONE[DX_STATUS = DONE]
```

El diagrama resume los nodos implicados; el orden completo está en la pestaña Workflows. En ELO for DATEV, el nodo `DocXtractor enabled by documentType` decide según `ACCOUNTING_TYPE` y las extensiones `pdf, jpg, jpeg, tif, tiff`; si no aplica, el estado queda `SKIPPED` [código].

**Contratos y otros documentos:** en las plantillas analizadas no se encontró ningún workflow de contratos u otro tipo que envíe a DocXtractor. Solo aparecen los de facturas (`sol.invoice`, `sol.datev.accounting`). El Textreader no necesita workflow.

### Botones que inician la entrada

- Los botones definidos como `Action definition` en la pestaña **DATEV** de la cinta son de administración (carpeta de empresa, bloqueo, configuración). **Ninguno detectado inicia directamente un workflow que envíe a DocXtractor** [probado].
- La entrada habitual es **"Beleg ablegen"** en ELO for DATEV [community] y **"Rechnung ablegen"** en ELO Invoice [community]: crean el contenedor con su máscara y arrancan el workflow base. Son scripts de cliente y el escáner no los detecta. No se verificó su código en esta instalación.
- ELO también permite asignar un workflow estándar a una máscara, para que arranque al archivar [docs]. No se verificó si las cuatro máscaras lo tienen asignado.

> Crear la carpeta con la máscara y `DX_STATUS=Start` (como hace esta app) activa el DocXtractor, pero **no arranca** el workflow de negocio de ELO.

## 15. Facturas de prueba y resultados

`samples/` contiene 5 facturas con su JSON esperado (`npm run samples` las regenera con fechas recientes). La app las genera siempre relativas al día actual. `npm run suite -- docxtractor textreader elo` repite la medición con la app en marcha.

Medición del 30.11.2026 **[probado]** (una ejecución por factura):

| Caso | DocXtractor `Invoice` | `Invoice4Datev` | Textreader |
|---|---|---|---|
| 1 creditor conocido, 19 % | 15/17 | 6/7 | 13/13 |
| 2 creditor desconocido, 7 % | 10/17 | 6/7 | 13/13 |
| 3 IVA mixto 19 % y 7 % | 9/20 | 6/7 | 14/14 |
| 4 doce posiciones | 10/17 | 6/7 | 13/13 |
| 5 nota de crédito | 10/17 | 5/7 | 13/13 |

Observaciones:

- **Fecha de entrega:** no se extrajo en ningún caso (`0000` en `Invoice`, vacío en DATEV). Puede depender del diseño de estas facturas de prueba.
- **Creditor desconocido (2, 3, 4):** los campos `VE_*` quedan vacíos. Los datos del emisor parecen salir del cruce con datos maestros.
- **Creditor conocido (1):** el IBAN devuelto es el del registro conocido, **no el impreso** en la factura. Importante para controles antifraude.
- **IVA mixto (3):** en `Invoice` solo se leyó la parte del 19 % (neto 318.80, total 379.37 en lugar de 452.72). En DATEV coincidieron neto y total.
- **Nota de crédito (5):** no se marcó `INV_CREDIT_NOTE` y se asignó **un creditor existente equivocado**. Es un falso positivo que hay que revisar siempre.
- **Textreader 100 %:** estos PDF tienen capa de texto, así que **no mide la calidad del OCR**. Para eso hay que probar con escaneados.
- DocXtractor no aprende de estas ejecuciones, porque ninguna se verificó ni pasó por el LearnModule.

## 16. Facturas electrónicas XML y ZUGFeRD

La app genera cada factura en tres formatos: PDF, XML (Cross Industry Invoice, sintaxis de XRechnung CII) y PDF híbrido al estilo ZUGFeRD. La pestaña **Viewer** abre PDF, XML CII o UBL, y el XML embebido. No se validaron contra el esquema oficial ni Schematron, y no se declara conformidad PDF/A-3.

Pruebas del 30.11.2026 con una factura por formato **[probado]**:

| Formato | DocXtractor `Invoice` (Exchange) | Textreader |
|---|---|---|
| PDF | 15/17 | 13/13 en la medición anterior |
| ZUGFeRD | Importa y extrae el XML, pero clasifica `Invoice/Reject_eInvoice`: 0/17 | Sin resultado (no concluyente) |
| XML puro | Error de importación `COM17811`: formato desconocido | Sin resultado (no concluyente) |

- No se determinó por qué rechaza el ZUGFeRD. Hipótesis sin verificar: la licencia declara `E-Invoice Documents = 0`, o las facturas de prueba no superan las comprobaciones de conformidad.
- El XML puro no se acepta como imagen en el Standard XML Import de este mandante. Otras entradas (correo, Flows) no se probaron con XML.
- **¿El Textreader soporta XRechnung XML? No se puede afirmar.** En ese momento tampoco producía texto para un **PDF de control** que antes tardaba 4 s, y no se recuperó tras reiniciar `ELO-Textreader-1`. Hay que repetir la prueba cuando el texto completo vuelva a procesarse.

## 17. ¿Bloquea DocXtractor facturas de empresas que no conoce?

**No las rechaza, pero no completan solas** **[probado]**.

Prueba con emisor **y** destinatario desconocidos: `success=true`, `invalid=false`, clase `Invoice/Default`. Número, fecha e importes extraídos y verificados. Emisor y receptor (`VE_*`, `RE_*`, números de creditor y receptor) quedaron **vacíos y sin verificar**. 60 segundos después no había export.

- Se entiende que el lote espera verificación manual o datos maestros [docs]; no se comprobó en el Coordinator.
- Con emisor desconocido, `Invoice4Datev` llegó a `Done` con número e importes, sin datos de creditor.
- Riesgo observado: en la nota de crédito asignó **otro creditor existente**.

## 18. ¿DocXtractor aprende, y cómo?

**Guarda datos aprendidos cuando un documento se verifica [probado]. No se observó después una extracción mejor.**

### El mecanismo en ELO for DATEV [código]

1. Tras la revisión formal, el workflow de ELO `sol.datev.accounting.Base.FormalCheck` crea un learn file a partir de los metadatos del documento (plantilla `sol.datev.accounting/Configuration/Templates/LearnFile`).
2. El archivo `<GUID del documento de ELO>.xml` va a `Invoice4Datev\AutoVerifier`.
3. El componente `AutoverifierInvoiceDatev` (`AutoVerifier.spl`) simula el Verifier: busca el lote por el GUID, escribe cada valor en su campo (usando la posición, si viene), marca todos los campos como verificados y envía el lote a exportación.
4. El `LearnModule` actualiza entonces `SF_LEARN_SAMPLES` y `SF_LEARN_RULES`.

Si el archivo no se puede usar, se renombra con un sufijo como `_invalid`, `_no_stack_available` o `_cannot_be_processed`. Los lotes que siguen en `Verifier` más de `MaxAgeImageStack` días se rechazan solos.

### Experimento [probado]

| Paso | Resultado |
|---|---|
| Antes | `DocXtractor_DB`: 0 samples, 0 reglas; todos los lotes de prueba esperando en `Verifier` |
| Primer learn file | Consumido en unos 5 s; el lote salió de la Control DB; 3 samples y 2 reglas, claves `<empresa>_<creditor>` y `$Default` |
| Segundo, mismo creditor | Mismo número de filas, contenido actualizado |
| Otra factura de ese creditor | Sin cambios: creditor vacío, número de factura cortado |
| Segundo creditor: se enseñó `ELO Academy GmbH` | Se guardó la clave nueva; la factura siguiente siguió asignada a `ELO Akademie GmbH`, otro creditor con la misma calle |
| Pestaña Learning: olvidar y restaurar | Contenido (SHA-256) y fechas idénticos a los originales |

**No verificado:** por qué no cambió la extracción, el `LearnMode` efectivo (0 apagado, 1 aprende y aplica, 2 solo aprende, 3 solo aplica) y el aprendizaje en `Invoice`, que no tiene carpeta AutoVerifier. Que los registros duplicados del creditor (81600 y 8160000) expliquen el primer caso es solo una hipótesis.

Repítelo con la pestaña **Learning** de la app.

## 19. Simulador

Para probar sin VM ni licencia. En la pestaña **Simulator** se elige "Use the simulator as target" y todas las pestañas de envío pasan a usarlo. Aparte, `npm run simulator` vigila las carpetas Exchange y expone el Indexserver simulado en `http://127.0.0.1:5300/ix-sim`.

- Protocolo de carpeta: mismos triggers, `import.xml` y JSON de resultado.
- ELO: solo las operaciones REST que usa esta app, no el Indexserver completo ni `processOcr`, ni ELO Flows.
- No simula verificación, aprendizaje, `export.xml` ni OCR de imágenes.
- Valida el formato: informa claves que faltan o sobran en **lo que devolvió el proveedor** y en el resultado final (63 campos y 3 tablas tomados de un resultado real).
- Los contratos usan un esquema **propio del simulador** (`CON_*`).

| Proveedor | Notas | Estado |
|---|---|---|
| `rules` | XML CII y ZUGFeRD, sin IA | **[probado]**: 5/5 por formato |
| Anthropic | API Messages, admite PDF | solo con respuestas simuladas |
| OpenAI | Chat Completions, admite PDF | solo con respuestas simuladas |
| Ollama | local, recibe texto | solo con respuestas simuladas |

Configuración en `.env`: `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. **Con un LLM externo el documento completo sale de tu red.**

## 20. Incidente durante las pruebas y corrección

Al habilitar la carpeta Exchange en `Invoice`, un ZUGFeRD dejó el Importer y los Analysers **en bucle de reinicios** durante buena parte de una hora.

- Causa: `checkCoordinatorStacks` (script Flows) daba por hecho `$ArchivId`, que los lotes de carpeta no tienen. Además, una línea existente fallaba con la clase `Reject_eInvoice`, sin campo `VE_NAME`.
- Corrección: tres guardas en `FlowsImporter.spl` y `Slotfunctions.spl`.
- En el primer intento un archivo UTF-8 se escribió mal codificado y `Invoice` no inició durante unos minutos; se restauró y se reaplicó conservando la codificación.
- Estado final: Analysers estables; el Importer se reinicia **si ELO Flows no responde en 10 s** (comportamiento del script Flows).
- Los `.spl` están en **UTF-8 con BOM**: respetarlo al editar.
- Backup previo: `Invoice\before-loopfix-155237` dentro de `C:\DocXtractorLab-backup\20261130-110700`.
