---
status: migrated
fecha: 2026-11-24
actualizada: 2026-11-27
fuente: commit b52b470 (origin/dev, con los PR #256 y #257), ingeniería inversa de production-board-v2; contraste con las respuestas del laboratorio del 2026-11-27 (aún sin fusionar)
modulo: 08-dentistas (Clientes, clínicas y dentistas)
---

# Especificación migrada: Clientes, clínicas y dentistas

**Completada 2026-11-27: lectura completa y contraste con 11-27 (entregas del laboratorio, ERP-CARGA-LABORATORIO, BAR-11).** Las fuentes del 2026-11-27 aún no están en dev; se citan como `origin/<rama>:<ruta>:<línea>` con la marca «fuente aún no en dev». Se leyeron completos la API (`dentistas.js`, las dos importaciones, `crm.js`, `xlsx-seguro.js`), las migraciones del módulo, los 19 archivos web, las pruebas de API y de navegador, y la parte de Captura y portal que toca al directorio.

Convención de citas: todas las rutas son relativas a `production-board-v2/`. `dentistas.js:N` sin carpeta es `apps/api/src/modulos/dentistas.js`; `clientes-importacion.js`, `dentistas-importacion.js` y `captura-*.js` sin carpeta son de `apps/api/src/modulos/`; `crm.js` sin carpeta es `apps/api/src/dominio/crm.js`; `comun.js` es `apps/api/src/comun.js`. El resto lleva su ruta completa (en especial `apps/api/src/ajustes/dentistas.js`, que no es el de `modulos/`). Las citas se verificaron una por una contra b52b470; esta spec describe lo que el código hace hoy y no resuelve las diferencias con las decisiones (ver §9). Lo que no se pudo determinar está en «Dudas» (§10) y lo que no existe en dev en «Límites de lectura» (§12). No se ejecutó ninguna prueba.

## 1. Resumen

El módulo es el directorio comercial del laboratorio: **clientes** (clínicas o cuentas independientes de un dentista), sus **dentistas**, los contactos, el portal de la clínica, las notas internas y alertas, los archivos, el historial y las estadísticas; el estado de cuenta tiene lectura en la API, pero desde el rediseño del 2026-12-04 (`docs/specs/SPEC-DENTISTAS.md` D-D2) su pantalla vive en Finanzas. También carga clínicas y dentistas desde Excel. La pantalla se llama «Dentistas» (`apps/web/src/lib/orderConfig.js:250`, requiere `dentistas.leer`) y se monta en `apps/web/src/pages/DashboardPage.jsx:456` (carga diferida en `:41`).

El servidor es un solo archivo de rutas (`dentistas.js`, 1107 líneas, 14 lecturas y 13 comandos), dos módulos de importación y un dominio de reglas (`crm.js`). La regla de transición de estado y la unicidad del vínculo dentista-cliente se repiten en la base. No existe un módulo de rutas `crm.js`: el dominio es el archivo de `dominio/`.

## 2. Actores

- Recepción y Administración del laboratorio: dan de alta y editan (`dentistas.gestionar`).
- Quien registra notas y alertas internas (`dentistas.notas`).
- Quien ve importes: `ordenes.economia` o `finanzas.leer` (`dentistas.js:27-28`).
- Solo lectura del directorio (`dentistas.leer`).
- Administrador de la clínica y dentista del portal: no operan este módulo; sí ven la vista previa de lo que verán (`/clientes/:id/portal`). Sus cuentas de usuario se gestionan en Captura (§8).
- Rol técnico del laboratorio sin permisos de dentistas: recibe 403 (`apps/api/test-erp/dentistas.test.js:47`).

## 3. Escenarios de usuario

Cada uno cita la prueba de la que se derivó.

- **E1** Dado un usuario sin sesión o sin `dentistas.leer`, cuando consulta una lectura, entonces recibe 401 o 403; con permiso, un id mal formado da 400 y uno inexistente 404 (`apps/api/test-erp/dentistas.test.js:39`). El orden de rechazo de `readRoute` y `commandRoute` es 401, 403, 400, 404 (`comun.js:42-92`).
- **E2** Dado un usuario sin permiso económico, cuando abre el estado de cuenta, entonces recibe 403 y las fichas no traen importes; con permiso, los importes cuadran con las cuentas por cobrar (`dentistas.test.js:62`).
- **E3** Dado recepción, cuando da de alta una clínica con código o nombre ya usados, entonces recibe 409 `CODIGO_DUPLICADO` o `NOMBRE_DUPLICADO`, también al renombrar (`dentistas.test.js:154,159,167`).
- **E4** Dado un estado inicial no permitido por la configuración, cuando se crea la clínica, entonces 422 `ESTADO_INICIAL_NO_PERMITIDO` (`dentistas.test.js:138`).
- **E5** Dado un límite de crédito con tres decimales, cuando se guarda, entonces se rechaza sin redondear (H-22) (`dentistas.test.js:197`).
- **E6** Dos ediciones con la misma `expected_revision`: la segunda recibe 409 `REVISION_CAMBIO` (`dentistas.test.js:229`; también sucursal y políticas, `apps/api/test-erp/captura-clientes-errores-controlados.test.js:18,32,45,55`).
- **E7** Cambio de estado: prospecto a suspendido fuera de la configuración da 409 `TRANSICION_INVALIDA`; el mismo estado da `SIN_CAMBIO`; la base repite la regla (`dentistas.test.js:243,248,251,260`). Sin configuración vigente, `requireSettings` da 409 `CONFIGURACION_PENDIENTE` (`comun.js:180-182`; `dentistas.js:117`); no hay prueba de esto para `clientes.transiciones` (la aserción de `dentistas.test.js:581` es de `archivos.politica`). Desde D3, `npm run instalar` carga los valores de fábrica, así que en una instalación nueva ese 409 ya no aparece.
- **E8** El contacto responsable financiero no se puede desactivar (409 `CONTACTO_RESPONSABLE`, `dentistas.test.js:286`); la vista previa del portal aplica la visibilidad configurada (`dentistas.test.js:266`).
- **E9** R-30: al mover el único vínculo activo de un dentista, sus órdenes históricas se conservan; vincularlo a una cuenta independiente ocupada da 409 `CUENTA_INDEPENDIENTE_OCUPADA` (`dentistas.test.js:320,353`).
- **E10** Un doctor con dos clínicas activas se rechaza con 409 y no deja ni doctor ni vínculos (CA-018) (`dentistas.test.js:657`).
- **E11** Con independientes apagados, dar de alta un doctor sin clínica da 422 `OPCION_NO_DISPONIBLE` (`dentistas.test.js:424,429`); con ellos, nace con cuenta propia y repetirlo da `CUENTA_EXISTENTE` (`dentistas.test.js:373`).
- **E12** La cuenta propia no tiene marca de técnico: el servidor rechaza con 400 el campo `tecnico`, la columna `is_technician` no existe y la ficha no lo devuelve (D2). La aserción es `dentistas.test.js:667` (comentario en 665-666); el rango 665-678 agrupa también la ficha.
- **E13** Notas: solo con `dentistas.notas`; una alerta se resuelve una vez (`ALERTA_RESUELTA`) y una nota que no es alerta no se resuelve (`NO_ES_ALERTA`) (`dentistas.test.js:441,464,466`).
- **E14** Archivos: subida, listado, descarga reautorizada y retiro (`dentistas.test.js:477,505`). El límite global es de 70 MiB; el menor que fije la política por tipo se prueba en `dentistas.test.js:533` y con `archivos.politica` sin configurar en `:581` (409 `CONFIGURACION_PENDIENTE`). La aserción de `:593` es el 413 global de `/inventario/consumos`, no de este módulo.
- **E15** Importación de dentistas (ARR-06): sin permiso 403, sin sesión 401; la plantilla es .xlsx válido; los renglones EJEMPLO se ignoran; un renglón con varias clínicas, clínica inexistente, repetidos, especialidad o canal inválidos dan error y la carga no aplica nada; un .xlsm o fórmula da 422 `ARCHIVO_RECHAZADO` (`apps/api/test-erp/dentistas-importacion-arr06.test.js:56-187`).
- **E16** Importación de clientes: carga todo o nada; repetirla no duplica y la misma clave devuelve el mismo recibo; el archivo rechazado no se guarda, solo su motivo, tamaño y nombre (`apps/api/test-erp/captura-s5-importar-clientes.test.js:48,66,93,122`).
- **E17** Los vencidos «por decidir» salen de los vencidos de Dentistas y el portal los muestra «en revisión»; sin permiso económico no salen del servidor (`apps/api/test-erp/vencidos-dentistas.test.js:109,176`). Marcar «Se cobra» reinserta la orden en vencidos (`vencidos-dentistas.test.js:109`).
- **E18** El historial y las listas CRM no cuentan borradores sin enviar ni órdenes canceladas (CA-002) (`apps/api/test-erp/captura-crm-filtros.test.js:16,78`).
- **E19** Los cargos del mes (con la cancelada) y las notas del mes aparecen en el portal y el estado de cuenta; sin «Estado de cuenta» o sin economía no salen (AUD-56) (`apps/api/test-erp/dentistas-portal-cuenta.test.js:108,164`). «Tipos de trabajo» excluye canceladas (AUD-39) (`apps/api/test-erp/dentistas-portal-tipos.test.js:31`).
- **E20** Una operación rechazada queda guardada y se repite igual con la misma `Idempotency-Key`; la misma clave con otro cuerpo da 409 `OPERACION_REUTILIZADA`; un error no controlado hace ROLLBACK y responde 503 (`apps/api/src/commands.js`, `attemptCommand`; `comun.js:72-92`). Si falta la cabecera `Idempotency-Key` o no es uuid, `parse(uuid, …)` lanza 400 `DATOS_INVALIDOS` (`apps/api/src/comun.js:80`; `apps/api/src/contracts.js:109-112`), después de `preautorizar` (401/403, `comun.js:64-71`) y de validar parámetros y cuerpo en la misma línea (un cuerpo inválido se informa antes que la clave).
- **E21** Alta de clínica con un dentista inexistente da 422 `DENTISTA_INEXISTENTE` y con uno inactivo 409 `DENTISTA_INACTIVO` (`dentistas.js:866-867`); sin prueba (§tasks).
- **E22** Una importación con una fila mala rechaza todo el archivo (422 `CARGA_INVALIDA`, «N fila(s) con errores (primeros 5 números de línea...); no se cargó ninguna») y deja la auditoría `importacion_rechazada` si el archivo fue rechazado por el filtro (`clientes-importacion.js:182-184`; `dentistas-importacion.js:215-217`).
- **E23** Dado un dentista con una clínica activa, cuando se intenta darle otra clínica activa, entonces 409 `DENTISTA_CON_CLIENTE_ACTIVO` (restricción `capture_dentist_one_active_customer`, `dominio/crm.js:112-131`; DP30).
- **E24** Dado el diálogo de vínculo, el servidor y la base impiden el segundo cliente activo; la prueba de navegador cubre que encender la cuenta propia quita la clínica y elegir la clínica apaga la cuenta propia (`tests/dentistas-recorrido.browser.mjs:228,243,526`). Duda: no se comprobó un aviso de pantalla propio de DP30 en esa prueba.
- **E25** Dado el portal abierto desde la ficha, cuando se cierra, entonces el portal no se tumba, y al reabrirlo carga datos frescos (`tests/dentistas-permisos-portal.e2e.mjs:80-82,93`).
- **E26** Dado un usuario de Finanzas, la pantalla no ofrece «Nueva clínica» y el alta, la nota y el estado dan 403 (`tests/dentistas-recorrido.browser.mjs:356,366-370`); la ventana Resumen solo muestra el saldo con permiso de economía (antes el panel lateral, retirado por SPEC-DENTISTAS D-D3) y «Ver en Órdenes» abre Órdenes con el UUID de la clínica (`:537-539`).

## 4. Requisitos funcionales

| Id | Requisito | Evidencia |
|---|---|---|
| DEN-FR-001 | Las lecturas exigen `dentistas.leer`; los comandos de alta y edición, `dentistas.gestionar`; notas, `dentistas.notas`. | `dentistas.js:24-26` |
| DEN-FR-002 | Los importes y las condiciones comerciales solo se ven con `ordenes.economia` o `finanzas.leer`. | `dentistas.js:27-28,683,718` |
| DEN-FR-003 | Buscar dentistas por texto en el servidor (selector con búsqueda); ids hasta 50, límite 50 por defecto 20; texto hasta 100 caracteres. | `dentistas.js:30,193-197` |
| DEN-FR-004 | Entregar catálogos de pantalla: estados, transiciones, independientes, matriz, listas de precios y sedes. | `dentistas.js:215-229` |
| DEN-FR-005 | Resumen del módulo con conteos y alertas; las listas del resumen traen 5 y 20 renglones como máximo. | `dentistas.js:234-295` |
| DEN-FR-006 | Listar y ver clientes con filtros y cursor; límite 100 y 60 por defecto. | `dentistas.js:296,330` |
| DEN-FR-007 | Vista previa del portal de una clínica; si el cliente no es clínica, 409 `NO_ES_CLINICA`; hasta 500 renglones por lista y alerta de vencimiento a 7 días. | `dentistas.js:376,384,405,447` |
| DEN-FR-008 | Listar y ver doctores, filtrando por especialidad, clasificación, cliente, independientes o sin vínculo. | `dentistas.js:466-513` |
| DEN-FR-009 | Historial (límite 100, 50 por defecto) y estadísticas (periodos 30d, 90d, anio, 12m, todo) derivados de órdenes reales, con cursores ligados a sus filtros: un cursor de otro filtro da 400 `CURSOR_INCOMPATIBLE`. | `dentistas.js:570,595`; `comun.js:152-165` |
| DEN-FR-010 | Estado de cuenta general y por cliente, con estado de cargo pagado, por decidir, vencido o pendiente. | `dentistas.js:683,718` |
| DEN-FR-011 | Notas CRM: listar con filtros; registrar (hasta 4000 caracteres); la alerta exige severidad y notifica `dentistas.alerta` si no es «info». | `dentistas.js:747,769,782-785` |
| DEN-FR-012 | Resolver una alerta una sola vez; las notas no se editan ni borran (trigger). | `dentistas.js:790-797`; `apps/api/migrations/021_clientes.sql:158-167` |
| DEN-FR-013 | Listar archivos de clientes y dentistas, con filtro de categoría (`^[a-z0-9][a-z0-9_.-]{0,39}$`) e `incluir_retirados` 0 o 1; sin economía oculta los de visibilidad comercial. | `dentistas.js:808,819` |
| DEN-FR-014 | Alta de clínica: siempre `clinic`; estado inicial según configuración; código y nombre únicos con candado por laboratorio. | `dentistas.js:850,861,843-848` |
| DEN-FR-015 | Editar clínica con `expected_revision`; 409 `REVISION_CAMBIO` si cambió. | `dentistas.js:890` |
| DEN-FR-016 | Las condiciones (lista de precios, días de crédito 0 a 365, límite con 2 decimales) solo con economía; sin `condiciones` en el cuerpo no cambian lista de precios ni crédito. | `dentistas.js:836-841,906-907` |
| DEN-FR-017 | Validar que sede, zona y lista de precios existan y estén activas; si no, 422 `DATOS_INVALIDOS`. | `dentistas.js:108-114` |
| DEN-FR-018 | Cambiar estado comercial según `clientes.transiciones` (motivo hasta 500 caracteres); notifica `cliente.estado` con severidad advertencia si pasa a suspendido o inactivo; la base repite la regla. | `dentistas.js:919,926-927,934-935`; `apps/api/migrations/030_crm.sql:37-50` |
| DEN-FR-019 | Contactos: máximo 20 al crear y 50 activos (409 `LIMITE_CONTACTOS`); el responsable financiero no se desactiva. | `dentistas.js:852,940,946,953,963-966` |
| DEN-FR-020 | Configurar los permisos de visibilidad del portal de la clínica (hasta 4 canales y 5 visibilidades). | `dentistas.js:976` |
| DEN-FR-021 | Vincular o desvincular un dentista de un cliente; un dentista tiene un solo cliente activo (DP30); el vínculo a una cuenta independiente ocupada da 409 `CUENTA_INDEPENDIENTE_OCUPADA`; el audit del vínculo solo se escribe si cambió. | `dentistas.js:1001,1009,1011,1014-1016`; `apps/api/migrations/104_captura_actores.sql:54-63` |
| DEN-FR-022 | Alta de doctor con clínicas (máximo una activa, hasta 50 clínicas por dentista, `dentistas.js:1029`) o con cuenta independiente si la configuración lo permite. | `dentistas.js:1027,1029,124-137` |
| DEN-FR-023 | Editar doctor y sus preferencias con revisión optimista; técnicas hasta 20 de 200 caracteres. | `dentistas.js:1051,1071`; `dominio/crm.js:34` |
| DEN-FR-024 | Dar cuenta independiente a un doctor existente y activo; si ya la tiene, 409 `CUENTA_EXISTENTE`. | `dentistas.js:1090,1095,1098` |
| DEN-FR-025 | La cuenta independiente no distingue al técnico: es un dentista más; `cuentaIndependiente` es `strictObject` sin `tecnico` (D2). | `dentistas.js:132,1025`; `apps/api/migrations/232_retiro_cliente_tecnico.sql` |
| DEN-FR-026 | El tipo de cliente (`independent_dentist`, `clinic` o `laboratorio`) no cambia una vez creado; la orden no cambia de cliente. | `apps/api/migrations/002_order_customers.sql:50-58` |
| DEN-FR-027 | Un cliente repetido se detecta por código y nombre sin acentos, igual en alta, edición e importación. | `dominio/crm.js:41-52`; `dentistas.js:843-848` |
| DEN-FR-028 | Importar clínicas desde Excel: plantilla, validación sin efectos y carga todo o nada, con candado por laboratorio. | `clientes-importacion.js:137,144,173-205,180` |
| DEN-FR-029 | Importar dentistas desde Excel (hoja «Dentistas»): una sola clínica por renglón; sin clínica, cuenta independiente en estado «activo». | `dentistas-importacion.js:40,142-143,170,177,206-242,226-235` |
| DEN-FR-030 | Todo archivo se pasa por el filtro seguro antes de leerse: macros, .xls y fórmulas dan 422 `ARCHIVO_RECHAZADO`; el archivo no se guarda. | `clientes-importacion.js:60-73`; `dentistas-importacion.js:58-71` |
| DEN-FR-031 | Máximo de renglones por archivo = `LIMITES.filas - 1` (2000); cuerpo de hasta 7 500 000 bytes. | `clientes-importacion.js:38,100,144`; `dentistas-importacion.js:34,104,177` |
| DEN-FR-032 | Las transiciones y los estados iniciales viven en configuración versionada; el código no trae valores por defecto (sin ella, 409 `CONFIGURACION_PENDIENTE`), pero `npm run instalar` carga los valores iniciales CAP-04 (`clientes.estados`, `clientes.transiciones`, `finanzas.credito`) en su revisión 1, editables en Configuración (D3). | `apps/api/src/ajustes/dentistas.js:10`; `apps/api/src/ajustes-fabrica.js:11-27`; `apps/api/src/instalar.js:89-98` |
| DEN-FR-033 | Los independientes se rigen por `clientes.independientes.permitir_independientes`. | `apps/api/src/ajustes/base.js:33`; `dentistas.js:125-126`; `apps/api/src/customer-access.js:133` |
| DEN-FR-034 | **Actualizado por `docs/specs/SPEC-DENTISTAS.md` (2026-12-04, D-D1 a D-D3).** Desde el menú «Dentistas» la barra muestra Clínicas (inicial), Doctores («Directorio \| Preferencias») e Historial, y «Más» con Estadísticas, Notas internas y Archivos; el Resumen es una ventana y no hay panel lateral. Estado de cuenta salió del módulo (vive en Finanzas › Estados de cuenta). Todas se abren a quien tiene `dentistas.leer`. | `apps/web/src/components/dentistas/DentistasPage.jsx`; `apps/web/src/lib/navegacion.js` |
| DEN-FR-035 | La clave interna de estado `inactivo` se conserva y la pantalla la muestra «Baja» (D4). La clasificación A/B/C del doctor (campo `segmento` en la web, `CLASIFICACIONES` en el servidor) se queda y no es el segmento de cliente retirado. | `apps/web/src/components/dentistas/catalogos.js:24,31-37`; `apps/web/src/components/dentistas/FichaClinica.jsx:63-67`; `dentistas.js:229` |
| DEN-FR-036 | Todo comando exige `Idempotency-Key`; un rechazo de negocio se guarda como operación `rejected` y se repite igual; el recibo se reduce a una proyección cerrada. | `comun.js:72-96`; `apps/api/src/commands.js` |
| DEN-FR-037 | Los errores de la base se traducen: `NO_AUTORIZADO` 403, `DATOS_INVALIDOS` 422, `TIPO_INMUTABLE` 409, `CLIENTE_INEXISTENTE` y `DENTISTA_INEXISTENTE` 404, `TRANSICION_INVALIDA` y `CONFIGURACION_PENDIENTE` 409; los índices únicos dan `CODIGO_DUPLICADO` y `DENTISTA_CON_CLIENTE_ACTIVO`. | `dominio/crm.js:112-131` |
| DEN-FR-038 | Límites de campos: nombre de clínica 1-200, contacto 1-160 (`dominio/crm.js:30`), nota 4000, motivo de estado 500, búsqueda 100, técnicas 20 de 200, canales 4, visibilidad 5, clínicas por dentista 50. | `dentistas.js:29-30,772,836-841,855,921,978`; `dominio/crm.js:30,34` |
| DEN-FR-039 | Cada alta, edición, cambio y resolución deja auditoría: `cliente_creado`, `cliente_editado`, `estado_cambiado`, `contacto_agregado`, `contacto_editado`, `contacto_desactivado`, `portal_configurado`, `vinculo_activado`, `vinculo_desactivado`, `dentista_creado`, `dentista_editado`, `preferencias_guardadas`, `cuenta_independiente_creada`, `alerta_registrada`, `nota_registrada`, `alerta_resuelta`. | `dentistas.js:769-1107` |
| DEN-FR-040 | El primer contacto con `es_facturacion` queda como contacto de facturación; `responsable` lo sobrescribe; sin perfil, la revisión es '0' y editar inserta el perfil. | `dentistas.js:875-879,909-912` |
| DEN-FR-041 | Las dos importaciones no son iguales. Clientes: 13 columnas, claves en minúscula (`whatsapp`, `activo`), encabezado solo en el renglón 1, sin renglones de ejemplo. Dentistas: 7 columnas, texto visible («WhatsApp», «Implantología»), encabezado en el renglón 1 o 2, ignora renglones cuyo nombre plegado empieza por «ejemplo». | `clientes-importacion.js:21-36,84-134`; `dentistas-importacion.js:19-32,81-167` |
| DEN-FR-042 | La plantilla solo trae el encabezado (con `*` en las obligatorias) y una hoja «Instrucciones»; nunca renglones EJEMPLO generados. | `clientes-importacion.js:45-57`; `dentistas-importacion.js:42-55` |
| DEN-FR-043 | Cada importación toma un candado por laboratorio y comando (`importarClientes:<lab>`, `importarDentistas:<lab>`) y deja la auditoría `importacion_clientes` o `importacion_dentistas` con archivo, filas, creados y referencia. | `clientes-importacion.js:180,201-203`; `dentistas-importacion.js:213,239-241` |
| DEN-FR-044 | Cada archivo rechazado (422 `ARCHIVO_RECHAZADO`) se audita como `importacion_rechazada` con `{motivo, bytes, archivo}` (nombre saneado a ASCII y cortado a 80); en la validación se audita en una transacción aparte; el contenido nunca se guarda. | `clientes-importacion.js:80-81,161-168,176-178`; `dentistas-importacion.js:77-78` |
| DEN-FR-045 | Un 413 en estas rutas sale como `SOLICITUD_DEMASIADO_GRANDE` (no `ARCHIVO_DEMASIADO_GRANDE`); el tope normal de cuerpo es 256 KiB y estas rutas lo suben a 7 500 000. | `apps/api/src/app.js:74,169`; `clientes-importacion.js:144`; `dentistas-importacion.js:177` |
| DEN-FR-046 | El filtro seguro limita el archivo a 5 MiB, 200 entradas, 50 MiB descomprimido, razón 100, 2001 filas, 30 columnas y 10 000 caracteres por celda, y rechaza con motivo: `MACROS`, `FORMATO_NO_ADMITIDO`, `RUTA_PELIGROSA`, `ZIP_*`, `XML_INVALIDO`, `XXE`, `NO_ES_LIBRO`, `FORMULA` (cualquier `<f>` en cualquier hoja), `FORMULA_EN_TEXTO` (texto que empieza con `= + - @` o tabulador, salvo número o teléfono), `TIPO_CELDA`, `HOJA_GRANDE`, `CELDA_GRANDE`. | `apps/api/src/dominio/xlsx-seguro.js:15-18,246,218-221` |
| DEN-FR-047 | Reglas de fila de clientes: el estado inicial debe estar en `clientes.transiciones.estados_iniciales`; la zona existe en `tech_catalog_items`; teléfono o correo de contacto sin nombre es error; código y nombre repetidos (contra la base y dentro del archivo) son error. | `clientes-importacion.js:111,119-129` |
| DEN-FR-048 | Reglas de fila de dentistas: clínica por nombre plegado (`;` o `,` con varias es error; sin coincidencia o con más de una, error); sin clínica es independiente y exige `permitir_independientes` y que «activo» sea estado inicial; duplicados por código exacto y nombre plegado. | `dentistas-importacion.js:110-113,132-143,151-161` |
| DEN-FR-049 | Alta rápida desde Captura reutiliza `POST /dentistas/doctores` con `canal` y `segmento` en null y devuelve `{customer_id, dentist_id, operation_id, revision}`. | `dentistas.js:1027`; `apps/web/src/components/captura/AltaRapidaDentista.jsx:42` |
| DEN-FR-050 | Pantalla: alta de clínica en 8 pasos; **vista previa del portal con tres vistas (Inicio, Órdenes, Estado de cuenta) y «Qué ve la clínica» (SPEC-DENTISTAS RD-30, 2026-12-04)**, con «vista no disponible» para lo que la clínica no tiene habilitado o la sesión no puede ver; fichas en una columna con secciones plegables (RD-20, RD-21); subida de archivos con tipos admitidos y visibilidad comercial (la huella SHA-256 se guarda, no se muestra); selector de dentista con búsqueda en servidor. | `apps/web/src/components/dentistas/AltaClinica.jsx:17-26`; `apps/web/src/components/dentistas/PortalClinica.jsx` |

## 5. Entidades de datos

Detalle de columnas en `plan.md`. Entidades: `customers`, `customer_profiles`, `customer_contacts`, `customer_portal_settings`, `customer_dentists`, `dentists`, `dentist_profiles`, `crm_notes`, `price_lists`, `price_list_items`, `customer_branches`, `customer_portal_policy_versions`, `customer_price_visibility_versions`, y las tablas del ciclo de usuarios de portal (migración 173). Ya no existen `customer_segments`, `customer_segment_scopes`, `customer_profiles.segment_id`, `dentist_profiles.discount_pct` (231, D1) ni `customer_profiles.is_technician` (232, D2). Migraciones: 002, 021, 030, 104, 108, 173, 212, 213, 221, 222, 231, 232; la 223 queda superada por la 231 y la 224 por la 232; la 064 trata de `users.display_name`, no de clientes.

## 6. Permisos

| Privilegio | Alcance |
|---|---|
| `dentistas.leer` | Todas las lecturas; abrir el módulo en el menú. |
| `dentistas.gestionar` | Alta y edición de clientes, doctores, contactos, vínculos, portal; las importaciones. |
| `dentistas.notas` | Registrar notas y resolver alertas. |
| `ordenes.economia` o `finanzas.leer` | Importes, estado de cuenta, condiciones comerciales y archivos de visibilidad comercial. |
| `configuracion.usuarios` | Usuarios del portal desde Captura (§8); no es de este módulo. |

## 7. Criterios de éxito (de aserciones de prueba)

- CE-01 Sin sesión 401, sin privilegio 403 en cada lectura y comando (`dentistas.test.js:47-50,130,271,325,362`).
- CE-02 Las cifras de estado de cuenta coinciden con CxC (`dentistas.test.js:62`).
- CE-03 Repetir un comando con la misma clave no duplica (`dentistas.test.js:123`; `captura-s5-importar-clientes.test.js:122`).
- CE-04 Una carga con una fila mala no crea nada: caso de dentistas con renglón malo (`dentistas-importacion-arr06.test.js:124`), caso de dentistas con archivo rechazado (`:187`) y caso de clientes (`captura-s5-importar-clientes.test.js:93`).
- CE-05 La notas y las alertas no se alteran (`dentistas.test.js:441`).
- CE-06 El archivo malicioso no deja rastro salvo su motivo (`captura-s5-importar-clientes.test.js:66`).
- CE-07 Navegador: recorridos A–F (`tests/dentistas-recorrido.browser.mjs`), que cubren Preferencias, Historial, Estadísticas, Archivos y Notas; permisos del portal (`tests/dentistas-permisos-portal.e2e.mjs`), vencidos (`tests/erp-vencidos-dentistas.e2e.mjs`), importar clientes (`tests/erp-captura-s5-importar-clientes.e2e.mjs`). No los ejecuté. No cubre el navegador: el retiro de archivos (la subida sí, recorrido A, línea 149), periodos de Estadísticas distintos de «Todo» y filtros de Historial salvo cliente más Entregada.

## 8. Límite con Captura y portal

Este módulo es dueño del directorio. Captura de orden lo consume: elige clínica, dentista y sucursal (SPEC de Captura, `docs/specs/SPEC-CAPTURA-ORDEN.md:254`, DP20 y DP30), da de alta rápida a un dentista y fija precios por dentista y el portal de usuarios. Esas rutas viven fuera de `dentistas.js` y solo se describen como frontera:

- `captura-usuarios-portal.js`: `/opciones` (22), `/dentistas` (28), listado (38), `/:id/estado` (50), solicitudes POST (61) y GET (76); permiso `configuracion.usuarios`; solo `clinic_admin` solicita (64-67); la baja es terminal y la automodificación da 403.
- Alta de usuarios: `POST /configuracion/invitaciones` (`apps/api/src/modulos/configuracion.js`); invitación de 72 h, de un solo uso. Los grants son fijos por rol: `clinic_admin` e `independent_dentist` con economía; `clinic_dentist` y `clinic_staff` sin ella; una cuenta de portal nunca recibe roles internos.
- La casilla «Mis dentistas ven los precios» (`captura-precios-dentistas.js:24,31`) va apagada de fábrica.
- `captura-clientes.js`: sucursales (65-78), políticas (70-89), urgencia (106-111), `POST /captura/clientes/:id/dentistas/sucursal` (126) y alcance (135). `captura-ordenes.js:77` lista `GET /captura/dentistas`.
- Las pruebas `tests/captura-*dentista*` y `_selector-dentista.mjs` cubren el selector y el alta rápida del lado de Captura. «Un dentista trabaja con un solo laboratorio (DP30)»: `docs/specs/SPEC-CAPTURA-ORDEN.md:300`.

Brechas de esa frontera (no existen en dev): el aviso de dentista parecido es solo `window.confirm` en la pantalla; no hay ruta para aprobar o rechazar las solicitudes del `clinic_admin`; no hay API para que el dentista edite su ficha; no hay cédula ni licencia (CA-033, CA-030).

## 9. Diferencias con decisiones

### 9.1 Resueltas por el PR #256 (D1–D4)

Ya no son pendientes; se dejan citadas solo para trazar el cambio.

1. **Segmentos (C1).** Resuelta por D1: la migración 231 borra `customer_segments`, `customer_segment_scopes` y `customer_profiles.segment_id`; la cotización ya no los lee (`apps/api/src/dominio/captura-cotizacion-registro.js:57`). Los contratos de privilegios `021_clientes.js` y `108_captura_precios.js` aún los nombran, pero `privilegios/231_retiro_segmentos_descuento_dentista.js` los retira.
2. **Descuento del dentista (C5).** Resuelta por D1: se borra `dentist_profiles.discount_pct` y los campos de descuento de `order_quotes` y `order_quote_works` (231). No se tocan el 10 % por pago anticipado, `order_admin.discount_pct` ni el de las repeticiones.
3. **Cliente técnico (C6, COB-03, R-252).** Resuelta por D2: migración 232 y la API rechaza `tecnico` (400). El personal técnico del laboratorio no cambia.
4. **CAP-04, bloqueos por estado y valores iniciales.** Resuelta por D3: `ajustes-fabrica.js` y `instalar.js` cargan `clientes.estados` (suspendido e inactivo con `bloquea_aprobacion: true`), `clientes.transiciones` y `finanzas.credito` (`bloquear_con_vencido: false`: el adeudo solo avisa). El bloqueo lo aplica Captura en `apps/api/src/dominio/captura-revision.js:141-146`.
5. **«Inactivo» en pantalla.** Resuelta por D4: se muestra «Baja» (`catalogos.js:24`, `FichaClinica.jsx:63-67`); la clave interna no cambia.

### 9.2 D5 a D7 del PR #257 (no tocan directamente este módulo)

Anotadas en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:449-451`.

1. **D5.** Una cotización con precio de origen `segmento` o `segmento_excepcion` lo descarta y avisa con `PRECIO_SEGMENTO_RETIRADO` (`captura-cotizacion-registro.js`, `captura-cotizacion.js`). Complementa la retirada de segmentos (§9.1).
2. **D6.** CAP-07: Dirección cambia la política de nómina y AUD-23 deja de aplicar a Dirección (`roles-propuestos.js`).
3. **D7.** El director 2 también administra usuarios; `configuracion.usuarios` se concede directo a personas. Afecta a quién puede dar de alta usuarios del portal (§8).

### 9.3 Contraste con las respuestas del laboratorio del 2026-11-27 (fuente aún no en dev)

Fuentes: `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` (PR sin fusionar) y, en la misma rama, `production-board-v2/docs/ERP-CARGA-LABORATORIO.md`. Todas son «fuente aún no en dev»; ninguna decisión de David las ha resuelto, así que este módulo no cambia por ellas.

| Tema | Lo que dice 11-27 | Lo que hace el código en dev | Estado |
|---|---|---|---|
| Migración de dentistas (ARR-06) | Se hará día a día, ingresando doctores por ruta (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:34`). Choque C-2 (`:123`). | Hay alta uno por uno y dos importaciones por tandas (`dentistas.js:1027`; `dentistas-importacion.js:206`). ERP-CARGA lo confirma como «Sí» (`origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:27`). | Sin choque con el código; la salida S, C o L espera a David. |
| Datos fiscales (ARR-08) | Llegó un Excel de ASPEL con datos fiscales (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:35`). | Los clientes solo tienen `legal_name`; no hay dónde guardar RFC ni régimen. ERP-CARGA propone `customer_fiscal_profiles` (`origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:42`). | Hueco; sin tabla en dev. |
| Crédito (COB-02, COB-06) | Lista de 8 clientes con crédito de 15 a 30 días (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:73`); duda de si incluye a los 2 de pago semanal (`:110`). Choque C-6 (`:127`). | `credit_days` admite 0 a 365 por cliente (`dentistas.js:836-841`); no hay grupo «pago semanal» en este módulo. | El código ya admite el dato; falta saber si son 8 o 10. |
| Odontólogo o laboratorio (COB-03) | Quieren distinguir odontólogos de laboratorios de maquila; hay odontólogos con fresadora que solo piden diseño (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74`). Choque C-5 (`:126`). | `customers.kind` admite `independent_dentist`, `clinic` y `laboratorio` (migración 237, CX-09); D1 y D2 retiraron segmentos y marca de técnico, y «laboratorio» es solo una etiqueta (David, 2026-11-30): lo captura el laboratorio, sin portal ni avisos de independientes, sin lista de precios ni segmento propios, y cuenta aparte («Laboratorios») en los indicadores, no sumado a independientes. ERP-CARGA lo da por «En parte» y menciona `is_technician` y `customer_segments` (`origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:43`); esa fila está obsoleta frente a dev. | Resuelta. **Decidida 2026-11-28: CX-09, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); aplicada en la rama fix/contradicciones-cx-07-09; alcance (solo etiqueta, sin portal ni avisos, conteo aparte) en la fila del 2026-11-30.** |
| COB-03.b (segmentar odontólogos y laboratorios) | Quieren segmentar a los clientes entre odontólogos y laboratorios (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74`). Choque C-5 (`:126`). | `customers.kind` admite `independent_dentist`, `clinic` y `laboratorio` (`apps/api/migrations/237_cliente_tipo_laboratorio.sql`); las migraciones 231 y 232 retiraron segmentos y marca de técnico (comentarios de las migraciones 231 y 232, David, 2026-11-27). | Resuelta. **Decidida 2026-11-28: CX-09, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); aplicada en la rama fix/contradicciones-cx-07-09.** |
| Lista propia del cliente (C6) | Depende de C-5 (`origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:44`). | `price_list_id` en las condiciones del cliente, solo con economía (`dentistas.js:870,906`). | Sin choque con el código. |
| Accesos por puesto (ACC-01) | Quién entra hoy al sistema (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`). Choque C-7 (`:128`). | Los permisos de este módulo son los de §6; no hay roles «administrativa jr» ni «gerencia». | Fuera de este módulo. |
| Saldos en blanco (ARR-01, ARR-02) | «Se iniciará en blanco» (C-1, `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:122`). | Este módulo no carga saldos; el estado de cuenta nace de las órdenes. | Sin efecto aquí. |
| IVA en la lista (C-8) | La lista se pide «con IVA» (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:129`). | El módulo no calcula impuestos. | Fuera de este módulo. |
| BAR-11 (botón de dudas del dentista) | Solo menciona el botón de dudas del dentista (`origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:26-27,36`). | No hay botón de dudas del dentista en este módulo. | Fuera de este módulo. |

Además, `origin/dev:docs/PREGUNTAS-LABORATORIO.md` trae filas COB-06 (54), ARR-08 (64), COB-01 y COB-03 (67) y COB-02 (68): son las dudas de §9.3 y no se repiten aquí.

### 9.4 Siguen abiertas

1. **Descuento manual por línea.** C5 incluye «También el descuento manual por línea (DP6)»; marcado [I] en la decisión. D1 no lo menciona. La cotización conserva columnas `line_discount_*` (`captura-cotizacion-registro.js:271`). Fuera de este módulo; no verifiqué si la captura aún lo ofrece.
2. **Encabezado del UML.** `docs/uml/08-dentistas.md:3` declara «Estado del código: origin/dev 65353c0»; el cuerpo ya está al día con 231 y 232.
3. **Estado del independiente.** ARR-06 (§2 del documento) dice del independiente «mismo nombre, en estado "activo"»; la importación lo fija (`dentistas-importacion.js:40`) y el alta manual toma el estado del cuerpo (`dentistas.js:132`). Ver pregunta 1 de §11.

## 10. Dudas

1. Las rutas de `dentistas.js` se citan por la línea de apertura; los cuerpos largos se citan por rango y no línea por línea.
2. La réplica de `crearCuentaIndependiente` en la importación (`dentistas-importacion.js:226-235`) frente al alta (`dentistas.js:124-137`) no tiene prueba de paridad.
3. El texto V-314 está duplicado en `dentistas.js:9` y `dentistas-importacion.js:39`.
4. Las rutas repiten `name` (`guardarCliente` en dos rutas, `guardarDentista` en cuatro, `guardarContactoCliente` en dos). Las funciones `crm_*` validan el comando reservado; no verifiqué si esto tiene consecuencias.
5. Resuelta: sin `Idempotency-Key` válida el comando responde 400 `DATOS_INVALIDOS` (`comun.js:80`; `contracts.js:109-112`), tras 401/403 y tras validar parámetros y cuerpo.
6. Resuelta por lectura del código: el 413 sale del analizador del cuerpo, antes de entrar en la ruta (comentario en `apps/api/src/app.js:157-158`; manejador en `app.js:155-169`); `preautorizar` corre dentro de la ruta (`comun.js:79`), así que un cuerpo mayor que el `bodyLimit` (256 KiB, o 7 500 000 en las rutas de importación, `dentistas-importacion.js:177,207`) da 413 `SOLICITUD_DEMASIADO_GRANDE` sin comprobar sesión ni permiso. No lo ejecuté.
7. Leídas completas las migraciones 169 (`cancelarTrabajoCaptura`, cancelación de un trabajo con UP: solo Captura y producción) y 174 (alta directa: `capture_preparations`, `capture_prepared_files`, `capture_prepared_file_contents`, `capture_prepared_links` y guardas de pruebas de orden, con FK a `customer_dentists`): ninguna crea ni cambia tablas de Dentistas. Siguen sin determinar las semillas del módulo y las columnas exactas de cada SELECT de las lecturas.
8. `credit_days` sirve de plazo del cargo (`apps/api/src/dominio/ordenes.js:139-141`, con `dias_credito_default` de respaldo) y `bloquear_con_vencido` bloquea en Captura (`captura-revision.js:145-146`); `credit_limit` se compara con el saldo en Finanzas (`apps/api/src/modulos/finanzas.js:276,285`). No verifiqué si algo bloquea por exceder el límite.
9. No ejecuté ninguna prueba; los criterios vienen de leer las aserciones. El recorrido A de `tests/dentistas-recorrido.browser.mjs` (líneas 1-204) se leyó completo: alta de clínica en 8 pasos (con doctor asociado buscado en servidor, ARR-06), cambio de estado con motivo auditado, nota, subida de un PDF «Contrato» (línea 149) y persistencia tras recargar, y edición de permisos del portal con «Sin permiso para esta vista» en Estado de cuenta para quien no tiene economía; cada paso se confirma contra la base.
10. «Soportar 2000 dentistas» (ARR-06): no encontré una prueba de volumen en las del alcance.

## 11. Preguntas propuestas al laboratorio

Solo propuesta dentro de esta spec; no se agregaron a `docs/PREGUNTAS-LABORATORIO.md`. Cada una cambiaría un ajuste o código.

1. ¿El estado inicial de un independiente importado puede ser distinto de «activo»? (Hoy está fijo.)
2. De los 8 clientes con crédito de 15 a 30 días, ¿alguno es de los 2 que pagan cada semana? (COB-06; decide si se cargan como `credit_days` por cliente.)
3. ¿Cómo se distingue a un odontólogo de un laboratorio de maquila sin segmentos ni marca de técnico (C-5)? Si hace falta un tipo, es decisión de David porque contradice D1 y D2.
4. ¿Dónde se guardan los datos fiscales del Excel de ASPEL (ARR-08) y cuáles columnas trae? Sin esa respuesta no se crea `customer_fiscal_profiles`.
5. ¿La cédula o licencia del dentista (CA-033, CA-030) se captura en este módulo o en el portal?

## 12. Límites de lectura

Solo lo que no existe en dev:

- `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md` ya está en dev (PR #253). No existen en dev `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` ni `ERP-CARGA-LABORATORIO.md`: solo están en la rama `origin/docs/entregas-laboratorio-1127`.
- No existe la tabla `customer_fiscal_profiles`. El tipo de cliente «laboratorio» existe desde la migración 237 como etiqueta, sin portal (fila 2026-11-30 de `docs/DECISIONES-DISCREPANCIAS-SPEC.md`).
- No existe una ruta para aprobar o rechazar las solicitudes de usuario del `clinic_admin`, ni una API para que el dentista edite su ficha, ni cédula o licencia, ni validación en servidor del aviso de dentista parecido.
- No existe una prueba de volumen de 2000 dentistas.

Nunca se abrió `_privado/` ni `ops/incidents/dumps`. Nada se ejecutó.
