# DocXtractor Lab

**Probalo en línea (sin instalar, sin backend):** <https://patchamama.github.io/docxtractor-lab/> — la página habla directo con tu ELO Indexserver. Qué corre ahí y qué necesita el backend local: [Build estático en GitHub Pages](#build-estático-en-github-pages).

[English](README.md) | **Español** | [Deutsch](README.de.md)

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
- [Preguntas frecuentes](#preguntas-frecuentes)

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

![Flujo animado de los cinco escenarios](docs/img/flows.es.svg)

La animación recorre cinco escenarios en bucle (45 s). En cada uno cambian el camino, las cajas que participan y el texto. La genera `node scripts/make-animation.mjs`.

| # | Quién lo inicia | Motor | Resultado |
| --- | --- | --- | --- |
| 1 | Script o aplicación por IX REST | Textreader | Texto plano |
| 2 | Archivos en la carpeta Exchange | DocXtractor | XML de exportación / JSON de análisis |
| 3 | Nodo de exportación del workflow | DocXtractor (Invoice) | Campos de vuelta en ELO |
| 4 | Nodo de workflow, botón o subida por IX con `DX_STATUS = Start` | DocXtractor (Invoice4Datev) | Metadatos en ELO |
| 5 | Workflow de revisión formal | LearnModule de DocXtractor | Filas en las tablas de aprendizaje |

Los escenarios 3 y 4 resumen los workflows de ELO; en [Flujos](#flujos) se indica qué se probó.

### Componentes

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
  PS -->|"SELECT; pestaña Learning: una clave"| SQL
  API -->|"REST, basic auth"| ELO
  EX --> DX
  DX <--> ELO
  DX <--> SQL
  ELO --> TR
  SIM -.->|"mismos protocolos"| API
```

Sin framework web ni paso de compilación. La única dependencia en ejecución es Mermaid, para los diagramas.

## Inicio rápido

### Arranque con un clic

| Sistema | Cómo |
| --- | --- |
| Windows | doble clic en `start.bat` |
| Linux, macOS | `sh start.sh` |

El script usa el Node.js instalado si es 22.5 o superior. Si no, descarga un Node.js portable en `.tools/` (con verificación SHA-256, sin instalar nada en el sistema). Después instala en esta carpeta los paquetes que falten, arranca el servidor y abre el navegador por defecto. Aquí el archivo `.env` es opcional. La primera ejecución puede necesitar internet; el servidor se detiene con Ctrl+C.

Solo la parte de Node.js es portable: Hyper-V y un DocXtractor local siguen necesitando Windows. La descarga en Linux y macOS **no se probó**.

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

## Build estático en GitHub Pages

Cada push a `main` publica el frontend en <https://patchamama.github.io/docxtractor-lab/> (`.github/workflows/pages.yml`). La misma salida se arma en local con `npm run build:static`, que escribe `_site/` (ignorado por git).

Ese build **no tiene backend ni disco**. La página corre en el navegador y habla directo con el ELO Indexserver que cargues en la tarjeta *Direct connection*; la URL, el usuario y la contraseña quedan en ese navegador (localStorage) y se envían solo a ese Indexserver, con los mismos `POST /rest/IXServicePortIF/<operación>` que hace el servidor.

| Funciona sin backend | Necesita backend |
|---|---|
| Textreader: enviar un archivo o una factura de ejemplo (se archiva en ELO y se espera el texto completo y el preview) | Previews y lecturas de archivos del disco del servidor, logs, licencias, learning, tours y documentación |
| Textreader: OCR con posición de caracteres y la lista de idiomas de OCR | El simulador, el SQL Server, los reinicios, el encendido de VM y el motor ABBYY: procesos y estado locales |
| ELO / DATEV: enviar un PDF o TIFF por el IX importer, listar objetos por máscara y leer un objeto por id | El canal de carpeta de intercambio y el tour guiado |
| Workflows: el escaneo de solo lectura del repositorio (formularios, plantillas de workflow, botones de ribbon) | El Watcher: vigila una carpeta de la máquina local |
| Documentation: la guía y los diagramas de workflow, que viajan como markdown con el build | La exportación a Word/HTML/Markdown y las facturas de referencia pintadas |
| Exchange folder: la request Standard XML Import (stack id, nombres de archivo, `import.xml`) armada en la página | Escribir ese stack en la carpeta de intercambio, vigilarlo y leer sus logs |
| Database: abre el cliente SQL web que configures (CloudBeaver, Adminer, ...) | Leer las tablas acá: un navegador no tiene sockets TCP y ni SQL Server ni PostgreSQL hablan HTTP |
|  | Las cinco facturas de referencia pintadas (`/api/ocr/samples`) y la exportación a Word/HTML/Markdown |

Todo lo demás lo dice donde estarían sus controles: *Not available in this build: it requires a backend or disk access (motivo)*.

Dos condiciones para las llamadas directas: el navegador tiene que llegar al Indexserver y el Indexserver tiene que permitir este origen (CORS). Un laboratorio detrás de la red del servidor, o sin CORS, rechaza la llamada y la página muestra qué respondió el Indexserver.

### La versión del encabezado

Se deriva de git, nunca se escribe a mano: el tag más cercano nombra el release, los commits que le siguen agregan `+N` y el id del commit va en el tooltip (`git describe --tags --always`). Tageá el release antes del push que despliega y el encabezado muestra la versión limpia; no hay que editar ningún archivo y no se puede quedar vieja. `npm run build:static` escribe el mismo registro en `version.json`.

### Endpoints que llama el build estático

La tarjeta *Direct connection* lista cada endpoint que usa la página, con su URL, para qué sirve y su estado:

| Endpoint | URL | Cómo se detecta |
|---|---|---|
| ELO Indexserver (REST) | se escribe ahí: `http://host:9090/ix-Repository` | `processOcr {queryLanguages:{}}` |
| Textreader | a través del Indexserver | la misma llamada: es el Indexserver el que maneja al Textreader |
| Document manager (subida) | la URL que devuelve `checkinDocBegin` | derivada de la URL del Indexserver |
| Streams (texto, preview, posiciones) | las URL que devuelven `checkoutDoc` y `processOcr` | derivadas de la URL del Indexserver |

**Check endpoints** informa cuatro estados: *not configured*, *no answer* (red o CORS, con el mensaje del navegador), *the Indexserver answers, this one failed* (la operación de OCR o los permisos, con el mensaje del Indexserver) y *answers* (con la latencia y la cantidad de idiomas de OCR). El encabezado de la página muestra los mismos dos veredictos en corto.

Solo se puede escribir la URL del Indexserver, porque es el único endpoint al que habla esta página: el Textreader no tiene una API HTTP usable propia (ver el FAQ) y las otras dos URL las entrega el Indexserver para cada trabajo.

## La app, pestaña por pestaña

La interfaz está en inglés. La cabecera muestra siempre el destino elegido y si `CoordinatorKernel` está en ejecución.

| Pestaña | Qué haces | Qué ves | ¿Escribe? |
|---|---|---|---|
| **Connection** | Un asistente de tres pasos: 1 máquina (este equipo o una VM de Hyper-V, con usuario y contraseña, y botones para encender o apagar VMs), 2 la carpeta de DocXtractor (se busca por su archivo de programa en todas las unidades, o se elige en una ventana de carpetas), 3 el Indexserver de ELO para el Textreader y los workflows. El paso 4 lista las aplicaciones web encontradas (WebClient de ELO, AdminConsole, Automation Services, Flows, ERP Datatransfer de DocXtractor) con un enlace que abre cada una en una pestaña nueva Los clientes web de DocXtractor que sirve IIS (por ejemplo el Verifier en `/smartFIX/Clients/Verifier/#/TaskSelection`) también reciben un enlace. | La máquina, su DocXtractor y su ELO, y el estado de cada aplicación web | **Sí:** puede encender o apagar una VM (pide confirmación) |
| **Exchange folder** | Elegir uno o varios archivos, mandante, categoría, prioridad, un lote por archivo o uno solo; *Review trigger and import.xml*; *Send*; *Open the Exchange folder* | Cada ruta escrita, `import.xml`, el trigger, flujo en vivo con un spinner y el tiempo de espera, los archivos del lote (cada uno se abre en una ventana con resaltado, con un botón para su carpeta), las líneas de log del lote coloreadas, campos, tablas, JSON o XML | Sí: carpeta Exchange; abrir una carpeta de una VM conecta con su recurso compartido con la cuenta guardada |
| **ELO / DATEV** | Enviar PDF o TIFF por ELO; elegir máscaras y `INCOMING` u `OUTGOING` | Flujo según `DX_STATUS`, metadatos devueltos, cada petición como `curl`, objetos con esa máscara | Sí: objetos en ELO |
| **Textreader** | Elegir archivos y *Extract text*; *Restart the Textreader* o *Restart the Indexserver* | Texto completo, tiempo de espera, descarga | Sí: archiva en ELO; reiniciar interrumpe el servicio (pide confirmación) |
| **Test invoices** | Elegir formato y motores, ejecutar uno o los cinco casos, usar el generador | Esperado contra obtenido campo por campo, con puntaje y resumen | Sí, según el motor |
| **Viewer** | Abrir un PDF o XML | Páginas PDF, resumen y líneas desde XML CII o UBL, XML embebido en ZUGFeRD | No: queda en el navegador |
| **Simulator** | Elegir proveedor, cambiar de destino, probar una extracción, ver el prompt | Campos hallados, claves que faltan o sobran, JSON de resultado | Solo local; un proveedor LLM recibe el documento |
| **Workflows** | *Scan the repository* | Máscaras con campos de DocXtractor, workflows con nodos resaltados y diagramas, quién los llama, botones | No |
| **Watcher** | *Start watching* mientras otro sistema envía | Lotes nuevos o modificados, archivos, `import.xml`; *Capture as local sample* | Copia local en `runtime/` |
| **Compare** | Abrir tras varias ejecuciones | Los últimos cinco resultados en paralelo, con diferencias resaltadas. Se pierde al recargar | No |
| **Learning** | Ver las tablas de aprendizaje, olvidar una clave (antes se guarda un respaldo), enviar una factura y enseñar los valores correctos con un learn file | Lo leído, y las filas aprendidas antes y después, con el SQL para comprobarlas | **Sí:** borra o restaura una clave y escribe un learn file (`Invoice4Datev`) |
| **Guided tour** | Pulsar *Run the tour* | Un informe paso a paso con una captura del WebClient de ELO por cada cambio: la tarea, el diagrama del workflow con el nodo activo, el feed de la factura y los metadatos que escribió DocXtractor | **Sí:** archiva una factura, inicia sobre ella el workflow de ELO for DATEV y escribe `DX_STATUS` (requiere Edge o Chrome) |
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

**Diagramas completos** de los workflows principales, con las opciones de cada tarea de persona y los botones de la pestaña DATEV: [docs/workflows.es.md](docs/workflows.es.md).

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

**Credenciales del LLM.** En la pestaña **Simulator** elige el proveedor e introduce el modelo, la URL base (vacía = la del proveedor; `https`, o `http` en este equipo) y la clave API. **Test connection** envía una petición corta sin ningún documento y no guarda; **Save** conserva los ajustes. La clave permanece en la memoria del servidor hasta que se detiene: nunca se escribe en disco ni se devuelve al navegador, y una clave guardada solo se reutiliza con el mismo proveedor y la misma URL base.

Una clave rechazada, una dirección inaccesible o una respuesta inservible (sin JSON o sin ninguno de los campos pedidos) se muestra como error; las entradas del simulador en la pestaña Logs indican el motivo de las importaciones fallidas. Cada resultado dice si lo produjeron las reglas o el LLM, también en el valor `alteredBy` de cada campo (`Simulator (rules)` o `Simulator (LLM <proveedor> <modelo>)`).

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

### Datos de acceso locales

Las cuentas de cada máquina pueden guardarse en `runtime/connection-hints.json`. **Git ignora toda la carpeta `runtime/`**, así que las contraseñas nunca se publican. El archivo es una lista; cada entrada vale para las máquinas cuyo nombre contiene `match` (sin distinguir mayúsculas). Hay un ejemplo en [docs/connection-hints.example.json](docs/connection-hints.example.json).

| Entrada | Para qué se usa |
|---|---|
| `windows` (o `user`/`password`) | Entrar a una VM por PowerShell Direct: se ofrece como "usar la cuenta sugerida" |
| `sql` | Servidor, login y contraseña por defecto de las pestañas **Database** y **Learning**, si `.env` no define ninguno |
| `elo` | URL del Indexserver, usuario y contraseña que se ofrecen en el paso 3 |
| `postgres`, `adminConsole`, `webClient`, `setup` | Solo se guardan como referencia: la app no los usa |

El navegador nunca recibe una contraseña de este archivo: la aplica el servidor. **Al abrir la página, la app mira este equipo y cada VM encendida con cuenta conocida. Si solo una máquina tiene DocXtractor se elige con su carpeta, y si solo una tiene el Textreader con ELO se conecta.** Las máquinas sin cuenta conocida se listan para que escribas una.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Arranca la app web |
| `npm test` | Tests unitarios; no necesitan VM ni ELO |
| `npm run samples` | Escribe las cinco facturas y su JSON esperado en `samples/` |
| `npm run suite -- docxtractor textreader elo` | Mide contra la app **en marcha** y los motores reales |
| `npm run simulator` | Simulador independiente en `http://127.0.0.1:5300/ix-sim`. No carga `.env`: define las variables en la consola |
| `npm run build:static` | Arma `_site/`, el build estático que se publica en GitHub Pages (sin backend ni datos) |

## Seguridad

- El servidor escucha en `127.0.0.1` y rechaza `Host`, `Origin` y peticiones de otros sitios. **No tiene inicio de sesión.**
- Las contraseñas del `.env` no se envían al navegador. La contraseña de base de datos guardada solo se usa con el servidor y usuario configurados.
- Las acciones de PowerShell están en lista blanca y reciben los argumentos como datos.
- Reemplazar la licencia y reiniciar el servicio exigen confirmación y quedan ligados al equipo que revisaste. La licencia anterior se respalda.
- El ocultamiento de secretos en logs y base de datos es de **mejor esfuerzo**. Trata los logs como sensibles.
- La pestaña **Learning** es la única que cambia la base de datos. Borra una clave solo después de guardarla en `runtime/learn-backups/`, rechaza `$Default`, liga cada borrado o learn file al equipo del que se leyeron los datos y permite restaurar el respaldo. Úsala en un sistema de pruebas.
- Una revisión de seguridad independiente cubrió la primera versión y sus seis hallazgos importantes se corrigieron. **No cubrió el simulador, la extracción con LLM ni el visor.**

## Limitaciones y lo que falta

| Prioridad | Falta |
|---|---|
| Alta | Paso de verificación: corregir y confirmar campos, y observar `export.xml` (nunca se observó) |
| Alta | Demostrar que el aprendizaje **mejora** una extracción: las filas se crean, pero todavía no se observó un resultado mejor |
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

## Preguntas frecuentes

Basadas en una sola instalación (DocXtractor 6.0, ELO Indexserver 25). Cada respuesta indica su fuente: **probado** (lo ejecutamos), **código** (leído en scripts o configuración instalados), **manual** o **comunidad** (no verificado por nosotros).

### DocXtractor y Textreader

**¿En qué se diferencian DocXtractor y el Textreader?**

| | DocXtractor | ELO Textreader |
|---|---|---|
| Objetivo | Entender el documento: clasificar y extraer campos | Generar el texto completo para la búsqueda |
| Resultado | Campos, tablas, posición, estado de verificación | Texto plano |
| Se activa | Solo cuando un documento llega a uno de sus canales de entrada | Cuando ELO procesa un documento para texto completo (probado con PDF) |
| Datos maestros | Cruza creditores, receptores y pedidos | Ninguno |
| Paso humano | Verifier para campos dudosos | Ninguno |
| Licencia | Propia; la demo usada limita las páginas por día | Parte de la instalación de ELO |

En el sistema analizado, los logs del Textreader muestran el motor ABBYY FineReader y la licencia de DocXtractor incluye OCR OmniPage (**probado**, **código**). Son dos caminos de OCR distintos.

**¿El Textreader sabe qué es un número de factura?** No. Devuelve texto. La lógica de campos tendrías que ponerla tú.

**¿DocXtractor usa el texto del Textreader?** No encontramos nada que lo indique. En las pruebas por Exchange, DocXtractor hizo su propio análisis del archivo (**probado**).

**¿Cuál debo usar?**

```mermaid
flowchart TD
  A{"¿Qué necesitas?"} --> B["Solo el texto de un documento"] --> C["Textreader"]
  A --> D["Campos de factura"] --> E{"¿Dónde está el documento?"}
  E --> F["Ya está en ELO"] --> G["IX Importer: máscara + DX_STATUS<br/>o ELO Flows"]
  E --> H["Un archivo fuera de ELO"] --> I["Carpeta Exchange:<br/>import.xml + trigger"]
```

### Iniciar el proceso desde ELO

**¿Cómo se puede iniciar desde ELO?**

| Forma | Cómo funciona | Fuente |
|---|---|---|
| Entrada de la cinta, "Beleg ablegen" (ELO for DATEV) o "Rechnung ablegen" (ELO Invoice) | Crea el contenedor con su máscara y arranca el workflow base. Son scripts de cliente | comunidad |
| Nodo de workflow que pone `DX_STATUS = Start` | Después el IX Importer toma el objeto | código |
| Nodo de workflow con la regla directa `sol.connector_dx.Export` | ELO escribe carpeta del lote, `import.xml` y trigger en Exchange | código, [comunidad](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(198540A4-52AF-5244-90F2-E16D31065F7F)>) |
| ELO Flows | El Importer de DocXtractor pide a un flow los documentos pendientes | código |
| Workflow estándar asignado a una máscara | Arranca al archivar un documento con esa máscara | manual; no comprobado en nuestro sistema |
| Botón propio con script de cliente | Escribe los archivos de Exchange desde el cliente | comunidad |

**¿Hay un botón definido en el repositorio que envíe a DocXtractor?** Entre los guardados como `Action definition` no encontramos ninguno que lo haga. La pestaña **Workflows** no detecta botones definidos con scripts de cliente (**probado**).

**Si creo la carpeta y pongo `DX_STATUS = Start` yo mismo, ¿corre todo el proceso de ELO?** No. DocXtractor lo procesa, pero el workflow de negocio de ELO no arranca (**probado** por API; la app no inició ningún workflow).

**Mi workflow se queda en "DocXtractor response". ¿Por qué?** Ese nodo espera a que `*_DATACOLLECTION` valga `DocXtractor` (**código**). Revisa en este orden: si `CoordinatorKernel` está en ejecución, si el Importer tomó el documento, si está esperando en el Verifier y si falló la exportación.

**¿Qué workflows envían contratos u otros documentos a DocXtractor?** En las 346 plantillas analizadas, solo las soluciones de facturas hacían referencia a DocXtractor (**probado**).

### Formas de llamarlos

**¿Hay una API REST para enviar una factura a DocXtractor y recibir la respuesta?** No encontramos ninguna en la instalación analizada. La entrada funciona por canales. Según el material del curso de ELO, DocXtractor as a Service usa HTTPS; no lo examinamos.

| Forma | Destino | Qué envías | Qué recibes | Estado aquí |
|---|---|---|---|---|
| Archivos en disco | DocXtractor | Carpeta, `import.xml`, trigger | `export.xml` tras verificar | Entrada probada; `export.xml` no observado |
| REST del Indexserver | DocXtractor mediante IX Importer | Objetos y `DX_STATUS` | Metadatos en ELO | Probado (Invoice4Datev) |
| ELO Flows | DocXtractor | Un documento que el flow selecciona | JSON enviado a un flow | Solo código |
| Correo o carpeta vigilada | DocXtractor (`Mailroom`) | Correo o archivo | Según la exportación | No probado |
| HTTP en puertos 6060 / 6061 | ERP Datatransfer | **Datos maestros, no facturas** | Estado | Solo probada la respuesta 401 |
| Archivar en ELO y leer el texto completo | Textreader | Un documento | Texto | Probado con PDF |
| `processOcr` (Indexserver) | OCR de ELO | Imagen o ID de objeto | Stream de resultado | Aceptó la llamada; el stream nos llegó vacío por REST |

**¿Cómo envío una factura escribiendo archivos?**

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

El mandante debe tener activo el Standard XML Import. Sin él, el trigger simplemente nunca se consume (**probado**).

**¿Cómo consulto ELO con curl?**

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

Enviar por ELO requiere varias llamadas: crear el contenedor, subir el documento (**bytes crudos**, no `multipart`), poner el valor de map y después `DX_STATUS`. La pestaña **ELO / DATEV** muestra cada llamada como `curl`.

**¿Por qué no se consume mi archivo trigger?** Causas típicas: falta el smartBlock; un script Custom reemplaza el importador; la licencia no incluye importación XML; el componente no está en ejecución. Pon el log del componente en `DetailTS` para ver qué hace.

**La importación terminó, ¿por qué no hay archivo de resultado?** `export.xml` se escribe solo después del análisis **y** de la verificación. Un lote con campos dudosos queda esperando.

**¿Puedo enviar facturas XML o ZUGFeRD?** En nuestro sistema, un XML puro por Exchange falló con `COM17811` y una prueba ZUGFeRD quedó como `Invoice/Reject_eInvoice` (**probado**, una ejecución cada una). Con otra configuración puede ser distinto.

**¿Cómo se cuentan las páginas de licencia?** La licencia demo usada limita las páginas por día. Para ELO for DATEV (Accounting 1.4), una [publicación de la comunidad](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(9E3C1539-CDCD-DA7D-3D5B-B8FC73104365)>) explica que cuenta cada página en la que el Analyser puede buscar, no solo aquellas donde encuentra datos.

### Aprendizaje

**¿DocXtractor aprende de facturas nuevas?** Guarda datos aprendidos cuando un documento se verifica. En nuestra prueba, las tablas de aprendizaje de `Invoice4Datev` pasaron de vacías a tener filas (**probado**). **No** se observó una extracción mejor en la factura siguiente.

**¿Qué hace que aprenda?** Según el manual, el LearnModule usa documentos **corregidos o verificados** antes de exportar. Enviar una factura y leer el resultado no le enseña nada.

```text
send -> analyse -> verify or correct -> LearnModule -> samples -> rules -> next analysis
```

**¿Dónde queda lo aprendido?** En `SF_LEARN_SAMPLES` y `SF_LEARN_RULES` de la base de cada mandante, por ejemplo `DocXtractor_DB` para `Invoice4Datev` y `DocXtractor_Matching_DB` para `Invoice` (**probado**). La pestaña **Learning** muestra ambas tablas.

En ELO for DATEV hay además un paso por archivos: tras la revisión formal, ELO crea un archivo de aprendizaje para DocXtractor (**código**). Una [publicación de la comunidad](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(90C776CF-C839-7197-7929-9BF195271BB9)>) sobre DocXtractor 6 SP03 indica que esos archivos se escriben en la carpeta `AutoVerifier` del mandante; la ruta depende de la instalación (**comunidad**). Esos archivos son la **entrada** del proceso, no las reglas aprendidas. En el sistema analizado, `Invoice4Datev\AutoVerifier` existía y estaba vacía (**probado**), lo que no demuestra que nunca se haya aprendido nada.

**¿Es por creditor?** En `Invoice4Datev` las claves observadas son `<número de empresa>_<número de creditor>`, más `$Default`, que es compartida (**probado**). Para `Invoice` el manual indica el número de creditor `VE_VENDOR_NO`.

**¿Se puede desactivar?** La opción `LearnMode` tiene cuatro valores: 0 apagado, 1 aprende y aplica, 2 solo aprende, 3 solo aplica (**código**).

**¿DocXtractor crea creditores nuevos solo?** No encontramos evidencia de ello. Los creditores llegan como datos maestros importados del sistema principal; para los desconocidos u ocasionales existe el tratamiento CPD (**código**, **manual**). Aprender no es lo mismo que dar de alta un creditor.

**¿Qué pasa con un creditor o destinatario desconocido?** La factura no se rechaza. En nuestra prueba se leyeron número e importes, emisor y destinatario quedaron vacíos y sin verificar, y a los 60 segundos no se había exportado nada (**probado**).

**¿Puedo confiar en los datos del creditor devueltos?** Revísalos. Vimos un IBAN distinto del impreso y una nota de crédito asignada a otro creditor existente (**probado**).

**¿Cómo demuestro que aprendió?** Abre la pestaña **Learning**: muestra lo aprendido, olvida si quieres la clave del creditor de prueba, envía una factura, enseña los valores correctos y compara. Las filas nuevas o modificadas demuestran que el dato se **guardó**. Para ver si el resultado mejora, envía otra factura del mismo creditor y compara los campos.

**¿Se puede enseñar sin el Verifier?** En `Invoice4Datev`, sí: el AutoVerifier toma de `Invoice4Datev\AutoVerifier` un archivo `<GUID del documento de ELO>.xml`, aplica sus valores, marca el documento como verificado y lo hace avanzar. El nuestro se consumió en unos 5 segundos y el lote salió del estado `Verifier` (**probado**, **código**). El mandante `Invoice` no tiene esa carpeta.

**¿Por qué no mejoró la factura siguiente?** No lo sabemos con certeza. Probamos con dos creditores. Con uno que está dos veces en los datos maestros, el creditor siguió vacío y el número de factura siguió cortado. Con otro, DocXtractor siguió eligiendo un creditor distinto con la misma calle, aunque le habíamos enseñado el correcto. Esto sugiere que la identificación del creditor depende de los datos maestros y que el aprendizaje no la cambió. No pudimos leer el `LearnMode` efectivo.

**¿Qué pasa si nadie verifica?** El lote espera en estado `Verifier`, aunque ELO ya muestre `DX_STATUS = Done` (**probado**). En DATEV, el AutoVerifier rechaza los lotes con más de `MaxAgeImageStack` días (2 en la instalación analizada) y los exporta como `Invoice/Reject` (**código**).

**¿Puedo ver una factura recorrer el workflow de ELO, con capturas?** Sí, con la pestaña **Guided tour** o con `node --env-file=.env scripts/guided-tour.mjs`. Archiva una factura sin `DX_STATUS = Start`, inicia `sol.datev.accounting.Base` por la API del Indexserver y lo sigue. Por cada cambio guarda el estado leído de la API y una captura del WebClient hecha con Playwright. El informe queda en `runtime/tours/<hora>/report.html` (**probado**).

**¿Qué mostró el recorrido en nuestro sistema de pruebas?** El workflow ejecuta solo sus nodos automáticos y llega al subworkflow `Automatic Analysis`, donde el nodo "Extract invoice data" espera a los ELO Automation Services. La tarea es primero de *ELO Service* y, tras unos 25 segundos, del usuario con el que trabaja ELOas. Después **no avanza**. El feed de la factura muestra un error de ELO Service: `Cannot read property "roles" from undefined (sol.datev.accounting.ix.functions.changeuser.js)`. Reenviamos el nodo nosotros en una instancia de demostración y el nodo siguiente dio el mismo error. Esto apunta a un **problema de configuración de la solución DATEV en ese repositorio**, no a DocXtractor. No cambiamos esa configuración (**probado**; la causa es una inferencia).

**¿Por qué entonces el recorrido escribe `DX_STATUS` por su cuenta?** Porque el workflow nunca llega a su propio nodo "SET: DocXtractor status Start". El recorrido escribe el mismo valor y lo indica en el informe. DocXtractor respondió en unos 10 segundos y el WebClient muestra el resultado en la pestaña Form.

**¿Dónde veo el nodo activo en el WebClient?** Abre **Tasks**, selecciona la tarea y luego **Task → Show workflow**. Los nodos terminados tienen borde verde y el activo un reloj. Una tarea de otro usuario, por ejemplo *ELO Service*, no aparece en tu lista. La URL `#/task/<workflow>/<nodo>/` abre una tarea directamente (**probado**).

**¿Puedo abrir la carpeta de los archivos de Exchange si DocXtractor está en una VM?** Sí. La pestaña **Exchange folder** tiene *Open the Exchange folder* y, en cada lote, *Open the stack folder*; la ventana de un archivo tiene *Open the containing folder*. Para una VM, la app se conecta a su recurso compartido administrativo (`\\<dirección>\C$`) con la cuenta guardada para esa VM y lo abre en el Explorador de este equipo. La conexión dura hasta que cierres la sesión de Windows. Hace falta haber mirado dentro de la VM en la pestaña **Connection** (**probado**).

**Todos los archivos del tab Textreader terminan en "no full text". ¿Qué hago?** El Textreader recibe sus documentos del Indexserver de ELO, así que hay que mirar los dos. En la VM de pruebas el Textreader y iSearch estaban sanos, el log de informes del Textreader (`tr2-report.log`) no mostraba ningún trabajo desde el día anterior, y el hilo de envío del Indexserver (`ft-send-1`) estaba vivo pero inactivo tras errores de conexión a PostgreSQL. **Reiniciar el servicio del Indexserver (`ELO-SRV01-1`) lo destrabó**: el texto volvió en 70 s. El tab tiene *Restart the Textreader* y *Restart the Indexserver*. El Indexserver tarda unos tres minutos en responder de nuevo y mientras tanto contesta "403 Access Denied" (**probado**; la causa del bloqueo es una inferencia).

**¿Qué devuelve el Textreader y cómo se integra en ELO?** El Indexserver entrega cada documento archivado al Textreader de ELO como un trabajo por conversión, visible en `tr2-report.log`:

| Trabajo | Salida | Para qué sirve |
|---|---|---|
| **FT** (texto completo) | `text/plain; charset=utf-8` | El `fulltextContent` del documento y el índice de iSearch. Es lo que descarga el tab Textreader: texto plano, sin campos ni maquetación. |
| **OCR** (imágenes, PDF escaneados) | `application/ocr-charpos` | Texto con la posición de cada carácter (se muestra en la tarjeta *OCR with character positions* del tab Textreader). |
| **PV** (vista previa) | `application/pdf` | La vista previa de los clientes de ELO. |

Probado en la VM de pruebas: un PDF dio su texto en 38-70 s, y un PNG dio 297 caracteres de texto (85 s) y una vista previa en PDF (98 s) con la cola ocupada. El Indexserver ofrece además `processOcr`, que ejecuta el OCR directamente sobre los datos de una imagen. Con el formato de salida 4 devuelve un PDF con capa de texto (**probado**). Las posiciones de carácter llegan con el **formato de salida 7**: el flujo es un XML en UTF-16 con un `<ch idx=0 c=E org=E l=63 t=67, r=85 b=96 />` por carácter (carácter reconocido, carácter original, caja en píxeles de la imagen, origen arriba a la izquierda), y se puede leer una sola vez, en `/ix-Contelo/rest/getstream?...` (**probado**: 285 caracteres de un PNG de 1240 x 900). Los formatos 0-3, 5 y 8 devolvieron un flujo vacío, así que no sirven. La tarjeta *OCR with character positions* envía una imagen (PNG o JPEG) y dibuja una caja por palabra o por carácter encima. También se puede subir un PDF: la página elegida se convierte en imagen en el navegador (pdf.js, unos 1240 px de ancho) y esa imagen es la que lee el OCR y sobre la que se dibujan las cajas (**probado** con el PDF de la factura de ejemplo). La tarjeta también pinta las cinco facturas de ejemplo como imágenes PNG, para probar sin un archivo propio. Si `processOcr` responde `Unknown ticket`, reiniciá el Indexserver (el servicio OCR conservaba una sesión que el Indexserver ya no conocía; **probado**, causa inferida).

**¿Cómo se envía un archivo al Textreader y cómo vuelve la respuesta? ¿Puede devolver Word, PDF enriquecido o HTML?** Por la **API REST del Indexserver** (`POST {IX}/rest/IXServicePortIF/<operación>`, autenticación Basic); el lab nunca llama al Textreader directamente. *Vía A, archivar* (botón *Extract text*): `createDoc` y `checkinDocBegin` devuelven una URL de subida, se envían ahí los bytes, `checkinDocEnd` archiva el documento y el Indexserver encola los trabajos de conversión para el Textreader (asíncrono: no vuelve nada de inmediato). Después el lab consulta `checkoutDoc` cada 4 s hasta que `docs[0].fulltextContent` tiene URL y descarga el texto; para imágenes, `docs[0].preview` trae además un PDF con capa de texto (un PDF de origen no recibe vista previa). *Vía B, directa* (tarjeta *OCR with character positions*): `processOcr` es síncrono y responde con una URL de flujo de un solo uso bajo `/rest/getstream` (formato 7: posiciones de carácter en XML; formato 4: PDF con capa de texto). **Word, Word enriquecido y HTML no se devuelven**: en sus logs el Textreader solo produjo `text/plain`, `application/pdf` y `application/ocr-charpos` (a partir de PDF, PNG, HTML y XML). Su configuración nombra el puerto HTTP `8100`, pero en la VM de pruebas nada escucha ahí: el Textreader escucha en el 9060 (HTTP; todas las rutas probadas dieron 404, así que **no se encontró una API utilizable**), 9061, 50666 y 50667 (**probado**). Su ABBYY FineReader Engine 12.5 corre como procesos hijos del Textreader con un archivo de licencia OEM de ELO que ELO escribe en una carpeta temporal en cada arranque; esos datos de licencia están dentro del jar de ELO, así que un pequeño programa Java (`scripts/abbyy/Convert.java`) puede arrancar el mismo motor con ellos. **Probado en la VM de pruebas** (con tu autorización para usar la licencia de ELO allí): convirtió una factura PDF de una página a DOCX (una tabla de 18 filas), HTML, RTF, XLSX, ODT y TXT, con 17 s de reconocimiento, y su texto fue más exacto que el del lab («Zoll» en vez de «Zoil»). Lo instalado es solo el *FineReader Engine*: no hay ninguna ventana de FineReader que abrir (no hay `FineReader.exe` ni nada en los programas instalados), y la licencia es una licencia OEM del *Engine*, no del producto de escritorio. El botón propio del lab funciona en cualquier sitio y no necesita licencia: el Word, el HTML y el Markdown los **construye el lab** a partir de las cajas de palabras: el botón *Convert to Word, HTML and Markdown* de la tarjeta *OCR with character positions* aplica OCR a cada página de un PDF (hasta 30) y reconstruye títulos, párrafos y tablas según la maquetación, así que el resultado es una buena reconstrucción, no salida de ABBYY (**probado**: una factura de 12 líneas salió como tabla Markdown, y el propio Textreader leyó el `.docx` generado). La misma explicación está en el tab Textreader.

**¿Puedo enviar archivos Word o de texto y se devuelve la vista previa? ¿Cómo es una consulta con curl?** Sí: el tab Textreader acepta PDF, imágenes, Word (`.docx`), Excel (`.xlsx`), `.txt`, `.xml` y `.html`. Cuando el Textreader ha hecho el **PDF de vista previa** que muestran los clientes de ELO, el tab tiene un botón *Show the preview* que lo abre en una ventana. **Probado en la VM de pruebas**: un archivo Word recibe un PDF de vista previa (35 KB) unos segundos después del texto; un PDF y un `.txt` **no reciben ninguno** (ELO los muestra tal cual). Todos los comandos siguientes se ejecutaron contra la VM de pruebas (necesitan `jq`):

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

Cada comando se ejecutó contra ELO; el tab Textreader muestra el mismo bloque.

**Conversión directa con ABBYY FineReader (Word, HTML, RTF, Excel, ODT, texto).** El tab Textreader tiene una tarjeta *Direct conversion with ABBYY FineReader*: elegís un PDF o una imagen, el idioma y los formatos, y el lab arranca el **ABBYY FineReader Engine que ELO instaló para su Textreader, en la máquina elegida en la pestaña Connection**. Un pequeño programa Java (`scripts/abbyy/Convert.java`), enviado por la acción `ps/actions/abbyy-convert.ps1`, arranca el motor en su sitio con la propia clase de licencia de ELO, convierte, devuelve los archivos y borra sus carpetas temporales. **El motor y la licencia no forman parte de este repositorio** (son software de terceros y una licencia OEM de ELO, y el repositorio está publicado): se leen donde ELO los instaló (`C:\ELO\...`). Necesita una máquina con ELO y su Textreader instalados (no el simulador). **Probado** en la VM de pruebas: una factura de una página dio DOCX, HTML, RTF y TXT en unos 60 s (40 s de ellos cargando el motor), y una factura de 12 líneas un DOCX con una tabla de 18 filas. Es el resultado real de ABBYY, más fiel que la reconstrucción propia del lab (*Convert to Word, HTML and Markdown*), que funciona en cualquier máquina y no necesita licencia.

La tarjeta del tab Textreader ofrece los mismos motores y formatos que `/finereader.html`: la copia local en `vendor-abbyy` (elegida primero si existe) o el motor de la máquina con ELO, y también Markdown. **Probado** con la copia local: un PDF en inglés de tres páginas (23 s, todas las páginas, una línea divisoria entre páginas en el Markdown) y un PDF alemán escaneado sin capa de texto (8 s).

**¿A qué subsistemas puedo enviar en la pestaña Exchange folder?** La lista se lee de la máquina elegida. Un subsistema sin el smartBlock `StdXmlImport` aparece pero no se puede elegir, porque su importador nunca lee la carpeta Exchange. Si la máquina no responde, solo se ofrecen `Invoice` y `Order`: esos dos están probados; los demás **no se han probado**.

**Probarlo por separado: `start_finereader.bat` / `start_finereader.sh`.** Arrancan el lab (a través de `start.bat` / `start.sh`) y abren `/finereader.html`: subís PDF o imágenes, elegís el motor, marcás Word, HTML y Markdown (y RTF, Excel, ODT, texto) y descargás los resultados, con vista previa del Markdown y del HTML. El motor es **una copia local** en la carpeta `vendor-abbyy` o **una máquina con ELO** (botón *Check this machine*). `vendor-abbyy` está ignorada por git y no debe subirse nunca: se crea con `powershell -ExecutionPolicy Bypass -File scripts\abbyy\copy-engine.ps1 [-VmName 'Contelo 25']` (unos 2 GB: el motor, los jar del OCR worker de ELO con los datos de licencia y el Java de ELO, copiados de una máquina con ELO). **Probado** con la copia en el PC que ejecuta el lab: de 12 a 30 s por PDF, sin ninguna VM en marcha. El Markdown no es un formato de ABBYY: se escribe desde su export XML (líneas y tablas; **probado**: una factura de 12 líneas salió como tabla Markdown; una tabla que empieza con datos recibe una fila de cabecera vacía, y las filas con celdas combinadas pasan a líneas de texto). La copia local y Hyper-V necesitan Windows; `start_finereader.sh` también arranca la página en otros sistemas, pero entonces solo se puede usar una máquina alcanzable desde allí (**no probado** en Linux ni macOS).

### ELO for DATEV

**¿Cómo se conecta DocXtractor con ELO for DATEV?** Mediante el **IX Importer**: el mandante `Invoice4Datev` busca en el Indexserver la máscara `Beleg` con `DX_STATUS = Start` (**probado**).

**¿Qué necesita el documento?**

1. Un **contenedor** (carpeta) con la máscara `Beleg`.
2. Dentro, el PDF o TIFF con una máscara incluida en `ActiveDocuments` (`Freie Eingabe` o `Basic Entry`).
3. El valor de map `ACCOUNTING_DATEV_DOCTYPE` = `INCOMING` u `OUTGOING`.
4. `DX_STATUS = Start`, puesto **al final**.

Estos valores vienen de la configuración de un sistema. Comprueba los tuyos.

**¿Qué significan los estados?**

| `DX_STATUS` | Significado |
|---|---|
| `Start` | Esperando al Importer |
| `wird importiert` | Importación iniciada (valor configurado por defecto; no lo observamos) |
| `in DX Verarbeitung` | DocXtractor tiene el documento |
| `Done` | DocXtractor escribió sus metadatos |
| `Dokument kann nicht importiert werden` | Falló la importación; revisa el log del Importer |
| `SKIPPED` | El workflow decidió no usar DocXtractor |

**¿Qué hace el workflow antes de enviar?** El workflow de análisis comprueba que DocXtractor aplique según el tipo de documento y la extensión, extrae sociedad y socio comercial mediante DATEV Connect y pone `DX_STATUS = Start` (**código**).

**¿Qué datos devuelve?** Metadatos como `ACCOUNTING_NUMBER`, `ACCOUNTING_DATE`, `ACCOUNTING_NET_AMOUNT`, `ACCOUNTING_TOTAL_AMOUNT`, `ACCOUNTING_CURRENCY_CODE` y `DX_DOC_CLASS` (**probado**). Por este canal no devuelve la posición de cada campo.

**¿Por qué el creditor queda vacío en DATEV?** En las primeras pruebas, los creditores de prueba no existían en `DocXtractor_DB` (**probado** con SQL). Con creditores de sus datos maestros sí se completó un creditor, aunque no siempre el correcto.

**¿Cómo funciona el aprendizaje con DATEV?** El workflow `FormalCheck` crea un archivo de aprendizaje y pone `DX_STATUS = DONE` (**código**). Una [publicación de la comunidad](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(3F5DB89E-10AB-EB9B-946A-CB49EE1F0D53)>) describe un caso en que `Done` se escribía antes de la revisión formal y afectaba a esos archivos.

**¿Se pueden importar facturas automáticamente, sin el botón?** El IX Importer necesita la estructura de contenedor descrita. Una [discusión de la comunidad](<https://community.elo.com/community/plugin/de.elo.ix.plugin.proxy/wf/apps/app/sol.knowledge.apps.KnowledgeBoard/#/post/(67A13398-2317-1C8E-EA36-E010823EF2D7)>) trata cómo hacerlo con una regla automática: la regla tiene que reproducir lo que pone el botón.

---

ELO y DocXtractor son productos de sus respectivos propietarios. Esta es una herramienta de pruebas independiente, no un producto oficial de ELO ni de Insiders.
