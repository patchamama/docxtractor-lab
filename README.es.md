# DocXtractor Lab

[English](README.md) | **Español** | [Deutsch](README.de.md)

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

Banco de pruebas local para **ELO DocXtractor 6** y el **ELO Textreader**. Envía facturas por los mismos canales que usa el sistema real, muestra cada paso y compara el resultado con lo que la factura dice de verdad.

> **Úsalo solo contra sistemas de prueba.** La app puede escribir en una VM y en un repositorio ELO, y puede reemplazar la licencia del producto.

## Contenido

- [Qué hace](#qué-hace)
- [Arquitectura](#arquitectura)
- [Inicio rápido](#inicio-rápido)
- [La app, pestaña por pestaña](#la-app-pestaña-por-pestaña)
- [Flujos](#flujos)
- [Tipos de facturas](#tipos-de-facturas)
- [Simulador](#simulador)
- [Resultados medidos](#resultados-medidos)
- [Configuración](#configuración)
- [Comandos](#comandos)
- [Seguridad](#seguridad)
- [Limitaciones y lo que falta](#limitaciones-y-lo-que-falta)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Más documentación](#más-documentación)

## Qué hace

| Área | Funciones |
|---|---|
| Enviar | Carpeta Exchange (Standard XML Import), repositorio ELO (IX Importer, ELO for DATEV), ELO Textreader |
| Observar | Flujo gráfico, estados del trigger, `import.xml`, observador de Exchange con captura de muestras |
| Comparar | Campos y tablas extraídos, cinco facturas de referencia con valores esperados, comparación entre ejecuciones |
| Generar | Facturas PDF, XML CII y estilo ZUGFeRD con fechas recientes |
| Entender | Descubrimiento de workflows, máscaras y botones; documentación en tres idiomas |
| Operar | Servicios y componentes, logs resaltados, revisión de licencia, explorador SQL de solo lectura |
| Simular | Sustituto de DocXtractor y Textreader con extracción por reglas o LLM |

## Arquitectura

```mermaid
flowchart LR
  subgraph PC["Tu equipo"]
    UI["Interfaz web<br/>JS sin framework"] -->|"HTTP en 127.0.0.1"| API["Servidor Node.js"]
    API --> PS["Puente PowerShell<br/>acciones en lista blanca"]
    API --> SIM["Simulador integrado"]
  end
  subgraph VM["Host de DocXtractor: VM Hyper-V o equipo local"]
    EX["Carpetas Exchange"]
    DX["Servicios DocXtractor"]
    SQL[("SQL Server")]
    ELO["ELO Indexserver"]
    TR["ELO Textreader"]
  end
  PS -->|"PowerShell Direct"| EX
  PS -->|"estado, logs, licencia"| DX
  PS -->|"solo SELECT"| SQL
  API -->|"REST, basic auth"| ELO
  EX --> DX
  DX <--> ELO
  DX <--> SQL
  ELO --> TR
  SIM -.->|"mismos protocolos"| API
```

Sin framework web ni paso de compilación. La única dependencia en ejecución es Mermaid, para los diagramas.

## Inicio rápido

### Requisitos

- Windows y Node.js 22.5 o superior.
- Para una VM: un usuario de Windows **administrador de Hyper-V** y una cuenta dentro de la VM.
- Para las pestañas de ELO y Textreader: acceso a la API REST del Indexserver.
- Para la pestaña Database: un login SQL con permiso de lectura.

La app se probó contra una sola VM con DocXtractor 6.0 y ELO Indexserver 25. El código admite un DocXtractor **local**, pero **no se probó**.

### Instalar y ejecutar

1. `npm install`
2. Crea un archivo `.env` en la carpeta del proyecto (git lo ignora). `npm start` falla si no existe.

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

3. `npm start` y abre `http://127.0.0.1:5200`.

**¿No tienes un DocXtractor?** Arranca con un `.env` vacío, abre la pestaña **Simulator** y elige *Use the simulator as target*.

- **Hasta que elijas el simulador, el destino es el equipo local.** Sin un DocXtractor local, la cabecera y la pestaña Connection muestran un error como "no se encuentra la ruta `C:\DocXtractorII_6`" (en el idioma de tu Windows). Es lo esperado.
- **Las pestañas Workflows, License y Database no funcionan con el simulador**, porque no implementa esas partes. La pestaña Logs solo muestra errores del simulador.

### Preparar un mandante de DocXtractor

El canal Exchange solo funciona si el mandante lo tiene:

- smartBlocks `StdXmlImport` y `StdXmlExport` activos, y licencia con `Import&Export: XML`;
- ningún script de la rama **Custom** reemplaza `OnImporterImportStack`;
- log del componente en `DetailTS` en `System\Config\Components.cfg` si quieres ver logs (con `NoLog`, el valor habitual, no se escribe nada).

El resultado inmediato `lab_analysis_*.json` necesita un pequeño script propio en el mandante. **La app no lo instala.** Sin él, los resultados llegan solo por `export.xml` (tras verificar) o por ELO. Ver la sección 12 de la [documentación completa](docs/docxtractor.es.md).

> **Atención:** si el mandante también usa ELO Flows, revisa los scripts que dan por hecho que todo lote tiene `$ArchivId`. En nuestras pruebas esto causó un bucle de reinicios del Importer hasta que se protegió (sección 20).

## La app, pestaña por pestaña

La interfaz está en inglés. La cabecera muestra siempre el destino elegido y si `CoordinatorKernel` está en ejecución.

| Pestaña | Qué haces | Qué ves | ¿Escribe? |
|---|---|---|---|
| **Connection** | *Detect installations* (equipo local y VMs encendidas) y elegir destino | Servicios, componentes, mandantes con canal de entrada, smartBlocks y scripts propios | No |
| **Exchange folder** | Elegir uno o varios archivos, mandante, categoría, prioridad, un lote por archivo o uno solo; *Review trigger and import.xml*; *Send* | Cada ruta escrita, `import.xml`, el trigger, flujo en vivo con tiempo de espera, campos, tablas, JSON o XML | Sí: carpeta Exchange |
| **ELO / DATEV** | Enviar PDF o TIFF por ELO; elegir máscaras y `INCOMING` u `OUTGOING` | Flujo según `DX_STATUS`, metadatos devueltos, cada petición como `curl`, objetos con esa máscara | Sí: objetos en ELO |
| **Textreader** | Elegir archivos y *Extract text* | Texto completo, tiempo de espera, descarga | Sí: archiva en ELO |
| **Test invoices** | Elegir formato y motores, ejecutar uno o los cinco casos, usar el generador | Esperado contra obtenido campo por campo, con puntaje y resumen | Sí, según el motor |
| **Viewer** | Abrir un PDF o XML | Páginas PDF, resumen y líneas desde XML CII o UBL, XML embebido en ZUGFeRD | No: queda en el navegador |
| **Simulator** | Elegir proveedor, cambiar de destino, probar una extracción, ver el prompt | Campos hallados, claves que faltan o sobran, JSON de resultado | Solo local; un proveedor LLM recibe el documento |
| **Workflows** | *Scan the repository* | Máscaras con campos de DocXtractor, workflows con nodos resaltados y diagramas, quién los llama, botones | No |
| **Watcher** | *Start watching* mientras otro sistema envía | Lotes nuevos o modificados, archivos, `import.xml`; *Capture as local sample* | Copia local en `runtime/` |
| **Compare** | Abrir tras varias ejecuciones | Los últimos cinco resultados en paralelo, con diferencias resaltadas. Se pierde al recargar | No |
| **Database** | Conectar y elegir base y tabla | Bases con indicador de acceso, número de filas, hasta 100 filas; secretos ocultos | No: solo `SELECT` |
| **License** | Leer la licencia, revisar un archivo nuevo, reemplazarla, reiniciar | Tipo, vencimiento, días restantes, límites, funciones | Sí: exige escribir `INSTALL` o confirmar |
| **Logs** | Elegir un log y filtrar | Líneas resaltadas, eventos de Windows, nivel de log por componente; credenciales ocultas | No |
| **Documentation** | Cambiar entre inglés, español y alemán | Documentación renderizada con diagramas | No |

## Flujos

### Canal A: carpeta Exchange

```mermaid
sequenceDiagram
  participant App as DocXtractor Lab
  participant Dir as Carpeta Exchange
  participant Imp as Importer
  participant Ana as Analyser
  App->>Dir: crea la carpeta del lote y copia los archivos
  App->>Dir: escribe import.xml
  App->>Dir: crea StackID.sf_import_start (trigger vacío, al final)
  Imp->>Dir: renombra a sf_import_reading
  Imp->>Dir: renombra a sf_import_finished
  Imp->>Ana: entrega el lote
  Ana-->>Dir: resultado del análisis
  App->>Dir: consulta hasta que haya resultado o error
  Note over Ana,Dir: export.xml se escribe solo tras la verificación
```

```xml
<STACK Category="Invoice" LocationType="File" Priority="5" StackID="LAB_..." SubSystem="Invoice">
  <IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"/>
</STACK>
```

Estados del trigger:

```mermaid
stateDiagram-v2
  [*] --> sf_import_start
  sf_import_start --> sf_import_reading
  sf_import_reading --> sf_import_finished
  sf_import_reading --> sf_import_reading_error
  sf_import_finished --> sf_export_writing: tras verificar
  sf_export_writing --> sf_export_finished
  sf_export_writing --> sf_export_writing_error
```

### Canal B: repositorio ELO (IX Importer, ELO for DATEV)

```mermaid
sequenceDiagram
  participant App as DocXtractor Lab
  participant IX as ELO Indexserver
  participant DX as Invoice4Datev
  App->>IX: crea el contenedor con la máscara "Beleg"
  App->>IX: añade el documento hijo (PDF o TIFF) subiendo los bytes
  App->>IX: map ACCOUNTING_DATEV_DOCTYPE = INCOMING
  App->>IX: pone DX_STATUS = Start
  DX->>IX: busca la máscara "Beleg" con DX_STATUS = Start
  DX->>IX: descarga el hijo, estado "in DX Verarbeitung"
  DX->>IX: escribe metadatos ACCOUNTING_*, DX_STATUS = Done
  App->>IX: consulta los metadatos
```

Dos trampas halladas al probar: el cuerpo de la subida deben ser los bytes del archivo (un cuerpo `multipart` se guarda como documento), y sin el valor de map la importación falla con `invoiceType IN SET('INCOMING', 'OUTGOING')`.

Crear estos objetos activa DocXtractor, pero **no** arranca el workflow de negocio de ELO.

### Canal C: Textreader

```mermaid
flowchart LR
  A["Archivo"] --> B["Archivar en ELO<br/>DocXtractor Lab / Textreader"]
  B --> C["ELO Textreader"]
  C --> D["fulltextContent"]
  D --> E["Descargar texto"]
  E --> F["Comparar cadenas esperadas"]
```

El Textreader devuelve **solo texto**, no campos de factura.

### ELO Flows (documentado, la app no lo ejecuta)

En el sistema analizado, el mandante `Invoice` toma trabajo de ELO Flows: el Importer **consulta** un flow, carga el documento, escribe `DX_STATUS` en el aspecto `DOCXTRACTOR`, y el Exporter envía un JSON. El contrato se obtuvo del lado de DocXtractor; no se envió ningún documento por ahí. Ver la sección 4 de la [documentación completa](docs/docxtractor.es.md).

### Cómo llegan los workflows de ELO a DocXtractor

```mermaid
flowchart TD
  IB["sol.invoice.Base"] --> IA["sol.invoice.Base.Analysis"]
  IA --> M{"NewDxExportMode?"}
  M --> S1["DX_STATUS = Start<br/>IX Importer"]
  M --> S2["sol.connector_dx.Export<br/>carpeta Exchange"]
  S1 --> R1["espera INVOICE_DATACOLLECTION = DocXtractor"]
  S2 --> R1
  DB["sol.datev.accounting.Base"] --> DA["Base.Analysis"]
  DA --> C{"¿DocXtractor instalado<br/>y activo para este tipo?"}
  C -->|sí| S3["DX_STATUS = Start"]
  C -->|no| SK["DX_STATUS = SKIPPED"]
  S3 --> R2["espera ACCOUNTING_DATACOLLECTION = DocXtractor"]
  DB --> FC["Base.FormalCheck"]
  FC --> L["crea archivo de aprendizaje"] --> DONE["DX_STATUS = DONE"]
```

Es el resumen de una instalación. Usa la pestaña **Workflows** para ver la tuya.

## Tipos de facturas

Todos los datos son **ficticios**. Las fechas son relativas al día de generación. Los IBAN tienen dígitos de control válidos.

### Los cinco casos de referencia

| Caso | Contenido | Qué comprueba |
|---|---|---|
| 1 | Creditor de demostración conocido, IVA 19 %, 3 líneas | Base con datos maestros |
| 2 | Creditor desconocido, IVA 7 % | Qué se lee sin datos maestros |
| 3 | IVA mixto 19 % y 7 % | Separación de dos tasas |
| 4 | Doce líneas, total de cuatro cifras | Tablas y separador de miles |
| 5 | Nota de crédito | Que se reconozca como tal |

"Conocido" se refiere a los datos maestros de demostración del sistema analizado. En otro sistema, el caso 1 dará resultados distintos.

### Formatos

| Formato | Archivo | Notas |
|---|---|---|
| `pdf` | PDF con capa de texto | **No mide la calidad del OCR** |
| `xml` | UN/CEFACT Cross Industry Invoice (sintaxis XRechnung CII) | Sin validar contra XSD ni Schematron |
| `zugferd` | PDF con `factur-x.xml` embebido | Estilo ZUGFeRD; no se declara conformidad PDF/A-3 |

### Opciones del generador

Creditor, IVA (19, 7, 0 o mixto), de 1 a 20 líneas, antigüedad en días (0 a 60), semilla (reproducible), número de factura, nota de crédito y formato.

### Cómo se comparan los resultados

Las fechas se comparan por sus dígitos, los importes como números (`1.234,56` equivale a `1234.56`), los identificadores sin espacios y los nombres sin distinguir mayúsculas ni espaciado. Cada campo queda como `match`, `mismatch` o `missing`. En el Textreader, cada cadena esperada debe aparecer en el texto. Cada motor tiene **su propia lista de campos**, así que los puntajes no se pueden comparar directamente entre motores.

## Simulador

Un sustituto que habla el protocolo de la carpeta Exchange y la parte de la API REST del Indexserver que usa la app, y responde en el formato de DocXtractor (63 campos y 3 tablas tomados de un resultado real).

```mermaid
flowchart LR
  IN["PDF o XML"] --> P{"Proveedor"}
  P -->|rules| R["Leer XML CII<br/>o XML embebido"]
  P -->|LLM| L["Prompt con esquema y ejemplo"]
  R --> V["Validar la salida del proveedor"]
  L --> V
  V --> E["Construir la respuesta completa de DocXtractor"]
  E --> O["JSON y reporte de claves faltantes"]
```

| Proveedor | Lee | Estado |
|---|---|---|
| `rules` | XML CII y ZUGFeRD (sin IA) | Probado |
| `anthropic` | PDF o XML | Solo con respuestas simuladas |
| `openai` | PDF o XML | Solo con respuestas simuladas |
| `ollama` | Texto o XML (local) | Solo con respuestas simuladas |

Con un LLM se pueden extraer contratos con un esquema **propio del simulador** (`CON_*`). El simulador no imita la verificación, el aprendizaje, `export.xml`, el OCR de imágenes, ELO Flows ni `processOcr`.

> Con un proveedor LLM externo, **el documento completo sale de tu red**.

## Resultados medidos

Una ejecución por factura el 30.11.2026, en un solo sistema. Es una foto, no un benchmark.

| Caso (PDF) | DocXtractor `Invoice` | `Invoice4Datev` | Textreader |
|---|---|---|---|
| 1 | 15/17 | 6/7 | 13/13 |
| 2 | 10/17 | 6/7 | 13/13 |
| 3 | 9/20 | 6/7 | 14/14 |
| 4 | 10/17 | 6/7 | 13/13 |
| 5 | 10/17 | 5/7 | 13/13 |

Conviene saber:

- Las facturas de empresas desconocidas **no se rechazan**, pero emisor y destinatario quedan vacíos y sin verificar.
- Con el creditor conocido, el IBAN devuelto **no era el impreso**. Importa para controles antifraude.
- La nota de crédito se asignó a **otro creditor existente**.
- Una prueba ZUGFeRD quedó como `Invoice/Reject_eInvoice` (causa sin determinar). Una prueba con XML puro falló con `COM17811`.
- Los resultados del Textreader con XML y ZUGFeRD **no son concluyentes**: en ese momento el texto completo había dejado de procesarse para todos los formatos.

## Configuración

| Variable | Valor por defecto | Uso |
|---|---|---|
| `LAB_PORT` | `5200` | Puerto de la app |
| `VM_NAME`, `VM_USER`, `VM_PASSWORD` | vacío | VM de Hyper-V; nombre vacío significa local |
| `DX_ROOT` | `C:\DocXtractorII_6` | Carpeta de DocXtractor |
| `ELO_IX_URL`, `ELO_USER`, `ELO_PASSWORD` | vacío | Acceso al Indexserver |
| `ELO_TEST_PARENT_ID` | `1` | Carpeta padre de las pruebas |
| `DB_SERVER`, `DB_USER`, `DB_PASSWORD` | `SRV01`, vacío, vacío | SQL Server |
| `LLM_PROVIDER` | `rules` | `rules`, `anthropic`, `openai`, `ollama` |
| `LLM_MODEL`, `LLM_BASE_URL` | según proveedor | `openai` y `ollama` exigen un modelo |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | vacío | Claves de los LLM |
| `SIM_PORT`, `SIM_ROOT`, `SIM_DOCUMENT_TYPE` | `5300`, `runtime/simulator`, `invoice` | Simulador independiente |
| `LAB_URL`, `FORMAT` | app local, `pdf` | Para `npm run suite` |

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Arranca la app web |
| `npm test` | Tests unitarios; no necesitan VM ni ELO |
| `npm run samples` | Escribe las cinco facturas y su JSON esperado en `samples/` |
| `npm run suite -- docxtractor textreader elo` | Mide contra la app **en marcha** y los motores reales |
| `npm run simulator` | Simulador independiente en `http://127.0.0.1:5300/ix-sim`. No carga `.env`: define las variables en la consola |

## Seguridad

- El servidor escucha en `127.0.0.1` y rechaza `Host`, `Origin` y peticiones de otros sitios. **No tiene inicio de sesión.**
- Las contraseñas del `.env` no se envían al navegador. La contraseña de base de datos guardada solo se usa con el servidor y usuario configurados.
- Las acciones de PowerShell están en lista blanca y reciben los argumentos como datos.
- Reemplazar la licencia y reiniciar el servicio exigen confirmación y quedan ligados al equipo que revisaste. La licencia anterior se respalda.
- El ocultamiento de secretos en logs y base de datos es de **mejor esfuerzo**. Trata los logs como sensibles.
- Una revisión de seguridad independiente cubrió la primera versión y sus seis hallazgos importantes se corrigieron. **No cubrió el simulador, la extracción con LLM ni el visor.**

## Limitaciones y lo que falta

| Prioridad | Falta |
|---|---|
| Alta | Paso de verificación: corregir y confirmar campos, y observar `export.xml` (nunca se observó) |
| Alta | Demostrar el aprendizaje: requiere verificar y leer las bases de DocXtractor |
| Alta | Facturas escaneadas de prueba (imagen, ruido, rotación) para medir el OCR real |
| Alta | Revisión de seguridad del simulador, la extracción con LLM y el visor |
| Media | Pestañas para ELO Flows, ERP Datatransfer (HTTP), importación por correo y por archivo simple; `InvoiceClassic` y `Mailroom` sin probar |
| Media | Resaltar sobre la página los campos extraídos usando sus coordenadas |
| Media | Historial persistente, exportación CSV o JSON, tendencias; correspondencia entre `INV_*` y `ACCOUNTING_*` |
| Media | Limpieza de lotes y objetos de prueba; contador de páginas licenciadas (la demo permite 50 al día) |
| Media | Validación real de los proveedores Anthropic, OpenAI y Ollama |
| Media | Validación XSD y Schematron, generación UBL, ZUGFeRD conforme a PDF/A-3 |
| Baja | Instalar o comprobar desde la app el script de resultados; cambiar niveles de log |
| Baja | Detectar botones definidos con scripts de cliente |
| Baja | Probar el destino local; interfaz en español y alemán |
| Baja | Tests de la interfaz, integración continua, `.env.example`, archivo de licencia |

## Estructura del proyecto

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

## Más documentación

Análisis detallado, con la fuente de cada afirmación: [English](docs/docxtractor.en.md) · [Español](docs/docxtractor.es.md) · [Deutsch](docs/docxtractor.de.md).

ELO y DocXtractor son productos de sus respectivos propietarios. Esta es una herramienta de pruebas independiente, no un producto oficial de ELO ni de Insiders.
