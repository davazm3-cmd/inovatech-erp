---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 09-equipos (Equipos: maquinaria, mantenimiento y activos del laboratorio)
---

# Especificación migrada: Equipos (maquinaria y mantenimiento)

Completada 2026-11-27: lectura completa y contraste con 11-27.

Rutas relativas a `production-board-v2/` (`API` = `apps/api/src`, `WEB` = `apps/web/src`, `MIG` = `apps/api/migrations`). Todas las rutas HTTP llevan el prefijo literal `/api/v1/equipos`. Las citas `ruta:línea` se verificaron contra `origin/dev` (b52b470) con un script que lee cada línea citada. Las citas con la marca «fuente aún no en dev» apuntan a ramas sin fusionar y se escriben `origin/<rama>:<ruta>:<línea>`. Esta spec describe lo que el código hace hoy; no es una decisión del laboratorio. Prefijo de requisitos: EQU-FR-NNN.

## 1. Resumen

**Qué es «Equipos».** Es el módulo de la **maquinaria y los activos del laboratorio** (fresadoras, escáneres, impresoras 3D, hornos, sinterizadores, compresores, arenadoras, pulidoras; tipos de ejemplo en `API/semillas/060_equipos.js:10-11`). **No** es un módulo de equipos de personas, áreas, puestos ni turnos: el personal aparece solo como vínculo (responsable, operador, quien reporta, asignado a una orden) hacia `staff_members` (`MIG/027_equipos.sql:27`, `:184`, `:205`). Por eso las decisiones sobre puestos, personal y turnos casi no le tocan (§9).

Cubre: catálogo con ficha técnica y baja lógica; planes de mantenimiento preventivo con periodicidad; órdenes de mantenimiento (preventivas y correctivas) con checklist y cierre con evidencia; fallas e incidencias; refacciones y costos como líneas que no se editan; registro de uso (horas y ciclos); bloqueos productivos de la estación del equipo; historial que no se edita; alertas derivadas con avisos; vida útil y estimación **operativa** de reposición; vista financiera de costos reales.

El servidor es un solo archivo (`API/modulos/equipos.js`, 1039 líneas, 13 lecturas y 19 comandos) más dos ámbitos de configuración (`API/ajustes/equipos.js`) y la migración `027_equipos.sql`. La web vive en `WEB/components/equipos/` (15 archivos, 3 203 líneas; 9 pestañas, `EquiposPage.jsx:19-29`). Además hay dos vistas que reutilizan el mismo proveedor de datos y los diálogos: la pestaña «Equipos y mantenimiento» de Inventarios (`WEB/components/inventarios/EquiposMantenimiento.jsx:14,25-27`) y el resumen del panel lateral (`WEB/components/layout/summaries/EquiposSummary.jsx:26,32`).

Rasgos de diseño que el resto de la spec da por sabidos:

- El **estado operativo no se guarda**: se deriva en SQL (fragmento `ESTADO`, `API/modulos/equipos.js:69-74`; EQU-FR-009).
- Las tablas de eventos, uso, líneas de costo y avisos **no admiten UPDATE ni DELETE** (disparador `immutable_record`). Un costo se corrige con una línea de anulación de importe negativo.
- Edición con revisión optimista (`expected_revision`, 409 `REVISION_CAMBIO`) y comandos con `Idempotency-Key` y acuse.
- Un laboratorio por instalación; todas las consultas filtran por `laboratory_id` y las claves son compuestas.
- Sin versión vigente de un ámbito `equipos.*`, los comandos que lo necesitan dan 409 `CONFIGURACION_PENDIENTE` y las lecturas devuelven `configuracion_pendiente: true` (EQU-FR-040, 046).

## 2. Actores

- Quien consulta Equipos: `equipos.leer` (`API/modulos/equipos.js:16`).
- Quien opera: `equipos.gestionar` (altas, planes, órdenes, fallas, uso, bloqueos) (`equipos.js:17`).
- Quien configura los ámbitos `equipos.*`: `equipos.configurar` o `configuracion.gestionar` (`API/ajustes/equipos.js:6-7`).
- Finanzas: `finanzas.leer` o `finanzas.activos` ven los importes (`verEconomia` es una condición «o», `equipos.js:18,20`); `finanzas.activos` puede además registrar y anular costos sin `equipos.gestionar` (`equipos.js:907`, `:924`).
- Producción y órdenes: quien tiene `produccion.leer` u `ordenes.leer` ve el detalle de las UP afectadas por un bloqueo (`equipos.js:19`, `:21`).
- Compras: `inventario.comprar` para «Solicitar repuesto» (`WEB/components/equipos/SolicitarRepuestoDialog.jsx`).
- Personal del laboratorio por puesto (técnico de mantenimiento, responsable del equipo, operador): no son actores del sistema por sí mismos; se registran como referencia a `staff_members` activos.
- Rol sin permisos de Equipos: las lecturas dan 403 (la prueba usa recepción, `apps/api/test-erp/equipos.test.js:51-53`) y el técnico recibe 403 al invocar `alertas/avisos` (`:328`).

## 3. Escenarios de usuario

Cada uno cita la prueba de la que se derivó, leída completa el 2026-11-27.

- **E1** Dado un usuario sin permiso de Equipos (recepción en la prueba), cuando consulta el catálogo, las alertas, el historial, los bloqueos o los catálogos, entonces 403; la economía solo se ve con permiso de Finanzas; id mal formado da 400 y uno inexistente 404 (`equipos.test.js:51`, `:52`).
- **E2** Dado quien gestiona, cuando da de alta un equipo, entonces el alta es idempotente, valida sus campos, un código repetido da 409 `CODIGO_DUPLICADO`, se edita con revisión, esconde los importes sin permiso económico y admite baja lógica (`equipos.test.js:79`, `:99`).
- **E3** Dado un plan preventivo, cuando se abre una orden, entonces solo puede haber una abierta por plan; al cerrarla con evidencia se recalcula el próximo servicio; una transición inválida da 409 (`equipos.test.js:143`, `:151`, `:172`, `:184`).
- **E4** Dado Finanzas, cuando valora una orden, entonces la anulación de un costo es un contramovimiento único, anular una anulación o dos veces se rechaza y los importes exigen permiso económico (`equipos.test.js:206`, `:220-221`).
- **E5** Dada una falla de severidad alta con `bloquear_en_falla_critica` activo, cuando se registra, entonces se crea un bloqueo de la estación del equipo, se cuentan las UP afectadas desde la base, se avisa, un bloqueo solapado da 409 `BLOQUEO_VIGENTE` y el bloqueo se libera al cerrar la orden; el técnico sin permiso recibe 403 (`equipos.test.js:231`, `:237`, `:250`, `:274`).
- **E6** Dado un registro de uso manual, cuando cruza el umbral del plan, entonces se avisa en la misma operación; un ajuste exige motivo; el uso derivado de producción se lee aparte (`equipos.test.js:287`).
- **E7** Dadas las alertas, entonces «vencido» y «próximo» son derivados y cada aviso sale una sola vez con audiencia `equipos.leer` (`equipos.test.js:319`).
- **E8** Dada la vida útil, entonces es una estimación operativa y el financiero suma costos reales (`equipos.test.js:354`).
- **E9** Dado el historial, entonces no se edita, se filtra y su cursor queda ligado a la consulta (`equipos.test.js:387`).
- **E10** Dado el resumen del panel lateral, entonces sus cifras coinciden con el catálogo, las alertas y la base; sin Equipos recibe 403 (`equipos.test.js:405`).
- **E11** Dados los ámbitos `equipos.*`, entonces se leen con `equipos.leer`, se escriben con configurar y se validan con su esquema (`equipos.test.js:428`).
- **E12** Dado un plan, cuando se reprograma, entonces exige plan activo (409 `PLAN_INACTIVO`), una fecha no anterior a hoy (422) y un cambio real (422 `SIN_CAMBIOS`) (`equipos.js:743-745`; **sin prueba**, H-1).
- **E13** Dado un equipo con órdenes abiertas o bloqueos sin liberar, cuando se intenta darlo de baja, entonces 409 `EQUIPO_CON_PENDIENTES` (`equipos.js:641`; `equipos.test.js:131`). Un equipo retirado rechaza órdenes, usos y bloqueos nuevos con 409 `EQUIPO_RETIRADO` (`equipos.test.js:137`).
- **E14** Dado un equipo en servicio, cuando se intenta reactivarlo, entonces 409 `EQUIPO_EN_SERVICIO` (`equipos.js:658`; **sin prueba**, H-1).
- **E15** Dada una orden cancelada, cuando se intenta registrar un costo, entonces 409 `ORDEN_CANCELADA` (`equipos.js:916`; **sin prueba**, H-1).
- **E16** Dado un ámbito `equipos.mantenimiento` sin versión vigente, cuando se registra una falla o se cierra una orden, entonces 409 `CONFIGURACION_PENDIENTE` (`equipos.js:795`, `:864`; **sin prueba**, H-1).

## 4. Requisitos funcionales

### Catálogo y ficha

- **EQU-FR-001** El sistema da de alta equipos con código único por laboratorio (`^[A-Z0-9][A-Z0-9-]{1,39}$`, en mayúsculas), nombre (1 a 160) y tipo del catálogo técnico `tipos_equipo` (`MIG/027_equipos.sql:23-26`; `equipos.js:34`, `:43`, `:141-142`). Un código repetido da 409 `CODIGO_DUPLICADO` (restricción `equipment_code_unique`, `MIG/027_equipos.sql:47`).
- **EQU-FR-002** La ficha guarda sede, estación, responsable, ubicación, marca, modelo, serie, proveedor, fechas de compra, instalación y fin de garantía, costo de adquisición, vida útil en años (1 a 50) y notas (`MIG/027_equipos.sql:27-45`). La instalación no puede ser anterior a la compra (`MIG/027_equipos.sql:45`).
- **EQU-FR-003** El tipo, la sede, la estación y el responsable se validan como existentes y activos solo cuando cambian; un elemento desactivado después no invalida al equipo que ya lo usa (`equipos.js:135-150`). El personal inexistente o inactivo da 422 `DATOS_INVALIDOS`.
- **EQU-FR-004** La edición es un reemplazo completo del cuerpo con `expected_revision`; un cuerpo incompleto se rechaza (`cuerpo_incompleto`) y una revisión vieja da 409 `REVISION_CAMBIO` (`equipos.js:55-58`, `:125`; `equipos.test.js:113`).
- **EQU-FR-005** El catálogo y el detalle ocultan `acquisition_cost` y demás importes a quien no tiene `finanzas.leer` o `finanzas.activos`; escribirlos sin ese permiso da 403 `NO_AUTORIZADO` (`equipos.js:101`, `:151`, `:283`, `:579`).
- **EQU-FR-006** La baja es lógica y exige motivo (1 a 500). Se rechaza con 409 `EQUIPO_CON_PENDIENTES` si hay órdenes abiertas o en proceso o bloqueos vigentes; la reactivación exige que el equipo esté retirado (409 `EQUIPO_EN_SERVICIO` en caso contrario) (`equipos.js:641`, `:658`; `MIG/027_equipos.sql:43-46`).
- **EQU-FR-007** Un equipo retirado no admite nuevas órdenes, usos ni bloqueos: `enServicio` responde 409 `EQUIPO_RETIRADO` (`equipos.js:128`; usada en `:768`, `:794`, `:964`, `:987`; la transición de la orden tiene su propio chequeo en `:826`).
- **EQU-FR-008** Toda alta, edición, baja y reactivación deja un evento en el historial y un registro de auditoría del módulo `equipos` (`equipos.js:590-670`).

### Estado operativo

- **EQU-FR-009** El estado de un equipo se deriva, no se guarda, con esta precedencia: retirado; bloqueado (hay un bloqueo vigente); fallando (hay una orden correctiva con origen `falla`, abierta o en proceso; una **incidencia no cuenta**); en mantenimiento (hay una orden en proceso; una orden solo «abierta» no cuenta); disponible (`equipos.js:67-74`).
- **EQU-FR-010** Un bloqueo es «vigente» si no está liberado, ya empezó y no ha vencido; «programado» si empieza en el futuro; «vencido» si su fin pasó sin liberarse; «liberado» si se liberó. `/bloqueos` filtra por esos cuatro estados y limita a 300 (`equipos.js:450`, `:455-456`, `:465`).

### Planes y órdenes de mantenimiento

- **EQU-FR-011** Un plan preventivo tiene nombre único por equipo (409 `PLAN_DUPLICADO`), periodicidad (días, semanas o meses; valor 1 a 1000), umbral opcional de horas o ciclos, checklist de hasta 40 elementos y fecha del último servicio, que no puede ser futura (422) (`equipos.js:693`; `MIG/027_equipos.sql:60-76`; `equipos.test.js:151`).
- **EQU-FR-012** El próximo servicio de un plan se calcula con su periodicidad a partir del último servicio (`SIGUIENTE`, `equipos.js:76-77`); la reprogramación manual exige plan activo (409 `PLAN_INACTIVO`), una fecha no anterior a hoy (422) y un cambio real (422 `SIN_CAMBIOS`) (`equipos.js:738-745`). Editar un plan usa `planBloqueado`: 404, 409 `REVISION_CAMBIO` y 409 `EQUIPO_RETIRADO` (`equipos.js:713`, `:723`).
- **EQU-FR-013** Una orden de mantenimiento es preventiva o correctiva; el plan solo aplica a las preventivas. Hay a lo sumo una orden abierta por plan (índice único `equipment_work_orders_one_open_per_plan`, `MIG/027_equipos.sql:122`). Su folio es `OTM-NNNN` (`MIG/027_equipos.sql:85`).
- **EQU-FR-014** Estados de la orden: abierta, en proceso, cerrada o cancelada. Se puede pasar de abierta a en proceso, y de abierta o en proceso a cerrada o cancelada; cualquier otra transición da 409 `TRANSICION_INVALIDA` (`equipos.js:820-825`, `:838-843`, `:854-863`).
- **EQU-FR-015** Registrar una falla o una incidencia crea una orden correctiva con severidad (alta, media o baja) y origen `falla` o `incidencia`, y avisa con la clase `equipos.falla` (`equipos.js:787-805`; `API/avisos-catalogo.js:78`). Exige la configuración `equipos.mantenimiento`; sin ella, 409 `CONFIGURACION_PENDIENTE` (`equipos.js:795`).
- **EQU-FR-016** Si `bloquear_en_falla_critica` está activo y la severidad es alta con origen `falla`, la falla crea además un bloqueo de la estación del equipo; si otro bloqueo sin liberar ya cubre el periodo, no lo duplica ni rechaza la falla (`equipos.js:806-812`). Quien registra puede pedir el bloqueo a mano con `bloquear` (`equipos.js:808`).
- **EQU-FR-017** Cerrar una orden exige resolución (hasta 4000 caracteres) y `expected_revision`, valida que los resultados del checklist pertenezcan a la orden y no se repitan (422 `DATOS_INVALIDOS`) y, si `exigir_evidencia_cierre` está activo, exige al menos un archivo adjunto vigente de `equipo_ot` (422 `EVIDENCIA_REQUERIDA`) (`equipos.js:854-870`; `equipos.test.js:172`). Sin la configuración `equipos.mantenimiento`, 409 `CONFIGURACION_PENDIENTE` (`equipos.js:864`).
- **EQU-FR-018** Cerrar una orden preventiva de un plan registra la fecha del servicio, recalcula el próximo con la periodicidad del plan y deja un evento de mantenimiento; una correctiva deja «reparación» u «orden cerrada» según su origen (`equipos.js:873-885`).
- **EQU-FR-019** Al cerrar, `liberar_bloqueos` libera los bloqueos ligados a esa orden con nota automática y un evento por cada uno (`equipos.js:886-896`; `equipos.test.js:267`).
- **EQU-FR-020** Cancelar una orden no admite evidencia nueva (el archivo `equipo_ot` excluye las canceladas, `equipos.js:117-119`) ni costos nuevos (409 `ORDEN_CANCELADA`, `equipos.js:916`).
- **EQU-FR-021** Las lecturas `/ordenes` filtran por estado (abiertas, cerradas, todas) y límite; `/planes` lista planes con su próximo servicio (`equipos.js:319`, `:340`).

### Refacciones y costos

- **EQU-FR-022** Una línea de costo es refacción, mano de obra (`mano_obra`), servicio externo u otro; las que no son refacción exigen importe; el importe admite hasta 12 dígitos y 2 decimales (`equipos.js:30`, `:38-40`; `MIG/027_equipos.sql:144`). La web ofrece los cuatro conceptos en el selector (`WEB/components/equipos/meta.js:102-107`, `dialogos.jsx:649`).
- **EQU-FR-023** Las líneas se registran con la orden (cierre) o aparte, con `equipos.gestionar` o `finanzas.activos`; poner importe exige permiso económico (`equipos.js:151`, `:854-860`, `:907`).
- **EQU-FR-024** Una línea no se edita ni se borra; se anula con una línea de importe negativo ligada a la original (`reverses_line_id`) en `POST /ordenes/:id/costos/:lineId/anulacion`. Anular dos veces, o anular una anulación, se rechaza (409 `LINEA_ANULADA`, `LINEA_DE_ANULACION`) (`equipos.js:924-939`; `MIG/027_equipos.sql:153-159`; `equipos.test.js:220-221`).

### Uso real

- **EQU-FR-025** El registro de uso guarda fecha, horas, ciclos, operador y nota; debe traer horas o ciclos; un «registro» no admite valores negativos y un «ajuste» sí pero exige motivo; la fecha no puede ser futura (422) (`equipos.js:952-966`; `equipos.test.js:287`).
- **EQU-FR-026** Si hay configuración vigente, registrar un uso evalúa las alertas de uso de ese equipo y emite los avisos pendientes en la misma transacción; el acuse informa cuántos (`equipos.js:967-980`).
- **EQU-FR-027** La lectura de uso combina el uso registrado a mano (acumulado y 30 días) con las salidas de producción de la estación del equipo (`production_unit_events` de tipo `salida`) y el último técnico (`equipos.js:408-436`). Esas salidas se atribuyen a la estación, no a una máquina concreta. `/uso/registros` lista los registros por equipo (`equipos.js:428`; sin prueba, H-1).

### Bloqueos

- **EQU-FR-028** Un bloqueo manual exige motivo (hasta 1000), puede traer inicio, fin, quien lo reporta y una orden abierta del mismo equipo. El inicio no puede ser retroactivo más de un día y el fin debe ser posterior al inicio y futuro (422). Un solape con otro bloqueo sin liberar da 409 `BLOQUEO_VIGENTE` (`equipos.js:171-176`, `:981-992`). Folio `BLQ-NNN`.
- **EQU-FR-029** Al crear un bloqueo, el sistema copia la estación del equipo, cuenta las UP en `en_flujo` o `lista` en esa estación, deja evento y avisa con la clase `equipos.bloqueo` (crítica si ya está activo, advertencia si es programado) (`equipos.js:168-189`).
- **EQU-FR-030** El bloqueo **impide la entrada de UP a su estación cuando la estación está configurada como «Detiene»** (ajuste por estación sin valor de fábrica; «Solo avisa» o sin elegir no detiene y Equipos lo avisa; DV-1201-02) (DEC-4 construida, PRO-FR-014 de `specs/14-produccion/spec.md`; antes era solo informativo, `docs/ERP-DECISIONES-PENDIENTES.md:332-336`). El detalle de las UP afectadas exige `produccion.leer` u `ordenes.leer` (`equipos.js:19-21`, `:466-478`). **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.**
- **EQU-FR-031** Liberar un bloqueo exige nota y `expected_revision`; uno ya liberado da 409 `BLOQUEO_LIBERADO` (`equipos.js:1002-1010`; `equipos.test.js:274`).

### Alertas y avisos

- **EQU-FR-032** Las alertas se derivan, no se guardan: de calendario (vencido; próximo si el recordatorio está activo y faltan hasta `dias_recordatorio`), de uso (umbral alcanzado o aviso al `umbral_uso_aviso_pct`), fallas abiertas y bloqueos vigentes. Se ordenan por nivel y fecha (`equipos.js:107-108`, `:193-247`).
- **EQU-FR-033** Solo las de calendario y uso emiten avisos (las fallas y bloqueos avisan al registrarse); cada clave de alerta avisa **una sola vez** (tabla `equipment_alert_notices`, bloqueo consultivo `hashtext('equipos.alertas')`). Cambiar la fecha o el servicio genera una clave nueva (`equipos.js:248-268`; `MIG/027_equipos.sql:260`).
- **EQU-FR-034** El comando `alertas/avisos` evalúa y emite los avisos pendientes; la web lo invoca al abrir Alertas (quien gestiona) y el planificador lo ejecuta como tarea `equipos.alertas` a nombre de la cuenta del sistema, con bitácora de origen (`equipos.js:1024-1039`). La tarea nace **apagada** si no hay ajuste del planificador: el interruptor de una tarea sin ajuste es `false`, salvo las tres de la revisión anterior a la 078, entre ellas `equipos.alertas`, que quedan encendidas cuando el ajuste guardado no trae interruptores (`API/planificador.js:53-57`).
- **EQU-FR-035** Las clases de aviso del módulo son `equipos.falla`, `equipos.bloqueo`, `equipos.mantenimiento_vencido`, `equipos.mantenimiento_proximo` y `equipos.uso_umbral`, todas con audiencia `equipos.leer` (`API/avisos-catalogo.js:78-82`).

### Vida útil y financiero

- **EQU-FR-036** Se puede evaluar el desgaste de un equipo (bajo, moderado o alto) con nota; guarda quién y cuándo, y fecha y nota de reposición objetivo (`equipos.js:671`; `MIG/027_equipos.sql:36-38`, `:46`).
- **EQU-FR-037** La lectura de vida útil calcula años de uso desde compra o instalación, años restantes y porcentaje consumido, y recomienda «continuar», «evaluar» o «reponer». Recomienda «reponer» si el equipo está dado de baja o superó su vida; «evaluar» si superó `umbral_evaluar_pct` o tiene desgaste alto (con `evaluar_con_desgaste_alto`) (`equipos.js:493-535`).
- **EQU-FR-038** Con `estimacion_reposicion` activo, calcula consumo estimado, remanente y reserva mensual con una **línea recta** sobre el costo de adquisición. Es una estimación **operativa, no contable ni fiscal**; la depreciación contable la gobierna Finanzas (`equipos.js:493-535`; `API/ajustes/equipos.js:22-29`).
- **EQU-FR-039** `/financiero` exige `finanzas.leer` o `finanzas.activos` y además `equipos.leer`; suma costos reales por equipo (periodo de 1 a 60 meses, por defecto 12; preventivo, correctivo e histórico), cuenta líneas sin costo y totaliza el parque activo (`equipos.js:544-578`).
- **EQU-FR-040** Sin configuración de vida útil, la lectura responde con `configuracion_pendiente: true` y avisa que faltan datos; no inventa valores (`equipos.js:536-543`).

### Historial, resumen, archivos y configuración

- **EQU-FR-041** El historial es la bitácora que no se edita del equipo: 17 tipos de evento, filtro por equipo y tipo, texto libre y cursor ligado a la consulta (`equipos.js:129`, `:374-407`; `MIG/027_equipos.sql:236`). Folio `HIS-NNNN`.
- **EQU-FR-042** `/resumen` devuelve cifras derivadas (por estado, alertas, bloqueos, órdenes) (`equipos.js:290-318`); la web las pinta en la ventana «Resumen» de Equipos (`ResumenEquipos.jsx`; antes el panel lateral `EquiposSummary.jsx`, retirado por D-E1 de `docs/specs/SPEC-EQUIPOS.md`, David 2026-12-03) y en la pestaña de Inventarios (EQU-FR-047).
- **EQU-FR-043** Se adjuntan archivos de evidencia al equipo y a la orden (`equipo`, `equipo_ot`); subir y retirar exigen `equipos.gestionar`, leer exige `equipos.leer`; a una orden cancelada no se le adjunta (`equipos.js:114-119`).
- **EQU-FR-044** Dos ámbitos de configuración versionada: `equipos.mantenimiento` (recordatorio, días, umbral de uso, evidencia al cierre, bloqueo en falla crítica) y `equipos.vida_util` (vida por defecto, umbral de evaluación, desgaste alto, estimación de reposición). Ningún valor de negocio vive en el código; las semillas cargan valores de **ejemplo** (`API/ajustes/equipos.js:10-29`; `API/semillas/060_equipos.js:79-81`).
- **EQU-FR-045** Cada comando exige `Idempotency-Key`; repetir la misma clave devuelve el mismo acuse (`receiptFrom`, `equipos.js:590-1039`).
- **EQU-FR-046** Sin versión vigente de un ámbito, las lecturas responden `configuracion_pendiente: true` y los comandos que lo requieren (falla y cierre, `equipos.js:795`, `:864`) responden 409 `CONFIGURACION_PENDIENTE` (`API/ajustes/equipos.js:3-5`).
- **EQU-FR-047** La pestaña «Equipos y mantenimiento» de Inventarios reutiliza el mismo proveedor y los diálogos de falla, orden y motivo, y ofrece «Solicitar repuesto» (`WEB/components/inventarios/EquiposMantenimiento.jsx:14-18,25-27`).
- **EQU-FR-048** Las pantallas que piden datos que solo da el laboratorio avisan con un recuadro que nada viene precargado (requisito de David; ver la guía de módulos). En Equipos aplica a las dos configuraciones y a los importes de ejemplo de la semilla.

## 5. Entidades de datos

Ocho tablas creadas en `MIG/027_equipos.sql`: `equipment` (`:21`), `equipment_maintenance_plans` (`:60`), `equipment_work_orders` (`:82`), `equipment_work_order_lines` (`:142`), `equipment_usage_records` (`:178`), `equipment_blocks` (`:199`), `equipment_events` (`:236`) y `equipment_alert_notices` (`:260`), con guardas de revisión en equipos, órdenes, líneas y bloqueos y bitácoras que no se editan. Detalle en `plan.md` §3.

## 6. Permisos

| Privilegio | Qué permite |
|---|---|
| `equipos.leer` | Todas las lecturas salvo `/financiero` (que también lo exige junto con economía); destino de los avisos |
| `equipos.gestionar` | Todos los comandos; subir y retirar archivos |
| `equipos.configurar` | Escribir los ámbitos `equipos.*` (con `configuracion.gestionar`) |
| `finanzas.leer` o `finanzas.activos` | Ver importes; `/financiero` además exige `equipos.leer` |
| `finanzas.activos` | Registrar y anular costos sin `equipos.gestionar` |
| `produccion.leer` u `ordenes.leer` | Ver las UP afectadas por un bloqueo |
| `inventario.comprar` | «Solicitar repuesto» hacia Inventarios |

Los privilegios nacen en `MIG/020_administracion_accesos.sql:24` y su contrato de ejecución en `API/privilegios/027_equipos.js` (SELECT/INSERT en `:6-8`, UPDATE por columnas en `:10-17`).

## 7. Criterios de éxito (de aserciones de prueba)

- **CE-1** Sin permiso, 403; sin importes para quien no los puede ver (`equipos.test.js:51`).
- **CE-2** Una orden abierta por plan; al cerrar con evidencia el próximo servicio se recalcula (`equipos.test.js:143`).
- **CE-3** La anulación de un costo es un contramovimiento único (`equipos.test.js:206`).
- **CE-4** Una falla alta con la opción activa bloquea la estación, cuenta las UP desde la base, avisa y el bloqueo se libera al cerrar (`equipos.test.js:231`).
- **CE-5** Cada aviso de calendario o uso sale una sola vez (`equipos.test.js:319`).
- **CE-6** El historial no se edita y su cursor queda ligado a la consulta (`equipos.test.js:387`).

## 8. Límite con otros módulos

- **Producción:** el bloqueo cuenta UP de la estación pero no las detiene; el uso derivado lee `production_unit_events` (`equipos.js:408`). La estación «Producción» agrupa cuatro equipos en la semilla (`API/semillas/060_equipos.js:15-21`).
- **Inventarios:** «Solicitar repuesto» crea una solicitud de compra en Inventarios con el equipo en el motivo y exige `inventario.comprar`; la pestaña «Equipos y mantenimiento» de Inventarios consume la API de Equipos (EQU-FR-047).
- **Finanzas:** los importes y `/financiero` dependen de sus privilegios; la depreciación contable no es de este módulo.
- **Inteligencia:** lee Equipos como indicador informativo (`equipos.disponibilidad`, `fuera_de_operacion`, `fallas_abiertas`, `mantenimientos_vencidos`, `bloqueos_vigentes`, `API/dominio/inteligencia-kpis.js:147-154`).
- **Avisos y planificador:** las cinco clases de aviso y la tarea `equipos.alertas`.
- **Configuración, archivos y auditoría:** ámbitos versionados, archivos ligados a `equipo` y `equipo_ot`, y auditoría del módulo `equipos`.

## 9. Diferencias con decisiones

Fuentes revisadas: `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`, `...-20261123.md`, `docs/PREGUNTAS-LABORATORIO.md`, `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` y, aún sin fusionar, las respuestas del 2026-11-27 (§9.1). No hay en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` ninguna fila sobre Equipos. Esta sección solo anota; no resuelve.

| # | Decisión | Qué hace el código | Salida |
|---|---|---|---|
| D-1 | N6 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:329`): «No hay mantenimiento de equipos con externos, todo es con el distribuidor o fabricante». El mantenimiento se registra con el distribuidor o fabricante; no hay otro servicio externo. | La línea de costo conserva el concepto `servicio_externo` (`equipos.js:38`, `MIG/027_equipos.sql:144`) y la web lo ofrece (`WEB/components/equipos/meta.js:105`). La ficha tiene `supplier` libre (`MIG/027_equipos.sql:32`). No hay un campo «distribuidor o fabricante» del mantenimiento. El mapa del 11-09 ya lo anotó como `[inf]` (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:253`). | Posible choque de nombre, no de regla: el concepto sirve para la visita del distribuidor. Va como Duda 3. No se cambia nada; sin resolver; se presenta a David con las tres salidas de AGENTS.md (trazabilidad N6, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:329`). Sin entrada en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`. **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| D-2 | DEC-4 sigue abierta (`ERP-DECISIONES-PENDIENTES.md:108`, `:320-379`): qué hace un equipo bloqueado. | El bloqueo es solo informativo (EQU-FR-030). Las opciones A a D están en la ficha; ninguna elegida. | Coincide con la opción A («hoy»). No se construye bloqueo duro hasta que David decida. **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.** |
| D-3 | N9 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:332`): turnos con 1 hora de comida; el turno por técnico. | Equipos no usa turnos; el uso se registra por fecha, no por turno, y el operador es una referencia a un solo `staff_members`. | Sin choque. |
| D-4 | INV-19 («fallas de equipo» como motivo de pérdida de material, `DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:42`). | Equipos no registra pérdida de material; ese motivo vive en Inventarios. | Sin choque. |
| D-5 | Sin tope de memoria ni CPU (AGENTS.md). | Sin relación. | Sin choque. |
| D-6 | EQU-01 a EQU-04 (`ERP-DECISIONES-PENDIENTES.md:820-865`) y EQU-05 a EQU-08 (`:867-875`). EQU-05 está marcada [C] (cerrada); EQU-06, 07 y 08 están [O] (abiertas). | El código refleja EQU-05; las [O] no tienen valor de fábrica ni código propio (H-5). | Pendiente de David; no se construye nada que dependa de ellas. |

### 9.1 Contraste con las respuestas del laboratorio del 2026-11-27 (fuente aún no en dev)

Leídos: `origin/feat/barras-conceptos` (PR #253, ya en dev) y `origin/docs/entregas-laboratorio-1127` (PR #255). En ambos, los archivos de Equipos (API, migración, semilla y web) son idénticos a los de dev (`git diff origin/dev...origin/<rama>` vacío sobre esas rutas).

- Ninguna respuesta del 2026-11-27 toca Equipos ni cambia DEC-4. `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md` (PR #253) no menciona equipos, máquinas ni mantenimiento. `origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md` no tiene fila de Equipos (fuente aún no en dev).
- **TIE-01** (tiempos por paso, 2026-11-24): trae tiempos de fresado e impresión en máquina («Zirconio 20 min por unidad», «Provisionales 1 hra») y de horno de cocción (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:88`, texto en `:144-158`; fuente aún no en dev). Son tiempos por paso de las rutas de Producción, no uso de máquina; Equipos no los recibe. Si algún día se quieren como tiempo de máquina, depende de PRO-15.
- **PRO-15** (hornos como tiempo de máquina): sigue en «Decide David» (`origin/dev:docs/PREGUNTAS-LABORATORIO.md:158`; fuente aún no en dev). Tocaría la lectura de uso de EQU-FR-027.
- **SUP-18** (vida útil de fresas, material por máquina): «pide funciones que no existen»; no se construye (`origin/dev:docs/PREGUNTAS-LABORATORIO.md:214`; fuente aún no en dev). Equipos no tiene vida útil de consumibles ni material por máquina.
- **INV-19** («fallas de equipo» ya es un motivo de pérdida): la lista de 7 motivos se queda (`origin/dev:docs/PREGUNTAS-LABORATORIO.md:236`; fuente aún no en dev). Sin cambio en Equipos.
- **ACC-04** (cuántos equipos se conectan a la red, `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:82`, `:108`; `origin/docs/entregas-laboratorio-1127:docs/PREGUNTAS-LABORATORIO.md:66`; fuente aún no en dev): «equipos» de red, no el módulo Equipos. Sin cambio.

## 10. Dudas

1. **Valores de las configuraciones.** Los ámbitos `equipos.mantenimiento` y `equipos.vida_util` no tienen valor de fábrica: las semillas traen ejemplos (7 días de recordatorio, 85 % de aviso, 5 años de vida, 75 % de evaluación; `API/semillas/060_equipos.js:79-81`). No hallé que `npm run instalar` los cargue ni que el laboratorio los haya fijado. Quedan como «espera respuesta».
2. **Frontera de los estados derivados.** Resuelta: precedencia y condiciones están en EQU-FR-009 y 010. Queda por decidir con el laboratorio si una incidencia grave o una orden «abierta» debería contar como falla o mantenimiento; hoy no cuentan.
3. **«Servicio externo» frente a N6.** Ver D-1: ¿el concepto se queda para la visita del distribuidor o fabricante, o se renombra? La web ya lo ofrece. **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.**
4. **Bloqueo.** DEC-4 está construida (PRO-FR-014): una estación configurada «Detiene» rechaza la entrada de UP; si solo avisa o no se ha elegido, la UP entra sin aviso en el tablero, y las salidas del uso real se atribuyen a la estación, no a la máquina. **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.**
5. **Conteo de UP afectadas.** El código y el UML cuentan UP en `en_flujo` o `lista` (`equipos.js:181-182`); la prueba y `ERP-DECISIONES-PENDIENTES.md:333` hablan de «UP no entregadas». No leí una definición que fije cuál manda.
6. **Estimación de vida útil.** Es línea recta con vida en años sobre el costo de adquisición; el laboratorio no ha dicho si quiere otro método o si basta con la recomendación.
7. **`expected_revision` en comandos.** Baja, reactivación, vida-util, reprogramación, inicio, cancelación, cierre, edición y liberación lo exigen y lo comparan. No lo traen crear plan, abrir orden, registrar falla ni registrar bloqueo (`equipos.js:698`, `:767`, `:793`, `:986`); no está dicho si es intencional.
8. **Sedes y estaciones.** Un equipo apunta a una estación opcional; una estación agrupa varios equipos (4 en «Producción» en las semillas). El bloqueo afecta a toda la estación (`ERP-DECISIONES-PENDIENTES.md:354-361`).
9. **UML desfasado.** `docs/uml/05-equipos.md` se hizo contra `65353c0` (2026-10-25); esta spec es contra `b52b470`.
10. **Habilitación del planificador.** La tarea `equipos.alertas` nace apagada sin ajuste; la frecuencia y quién la enciende en la instalación real no están en el código de Equipos (AUD-100, AUD-121).

## 11. Preguntas propuestas al laboratorio

Solo propuesta; no se agregaron a `docs/PREGUNTAS-LABORATORIO.md`. Cada una cambiaría un ajuste o código.

- ¿Cuántos días antes quieren el aviso de un mantenimiento próximo y a qué porcentaje del uso quieren la advertencia? (Fija `dias_recordatorio` y `umbral_uso_aviso_pct`, hoy sin valor de fábrica.)
- ¿Cerrar una orden de mantenimiento debe exigir siempre una foto o un archivo de evidencia? (Fija `exigir_evidencia_cierre`.)
- Cuando una falla grave bloquea una máquina, ¿quieren que el sistema avise en el tablero al mandar trabajo a esa estación, o basta con el aviso actual? (Cierra DEC-4; cambia código.) **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.**
- ¿La estación «Producción» agrupa varias máquinas que se pueden usar en lugar de otra, o cada máquina tiene su estación? (Decide entre bloqueo por estación o por tipo de equipo.)
- ¿Cuántos años de vida útil esperan por tipo de equipo, y quieren la estimación de reposición en línea recta? (Fija `vida_util_default_anios` y `estimacion_reposicion`.)
- ¿La visita del distribuidor o fabricante se registra como «servicio externo» en los costos, o prefieren otro nombre? (Cierra D-1.)
- ¿Quieren que el aviso de falla también salga cuando se registra una incidencia de severidad media o baja, y que una orden preventiva «abierta» ya cuente como equipo en mantenimiento? (Cambia la regla de estado derivado.)
- ¿Quieren que el sistema encienda solo la revisión diaria de alertas de Equipos desde que se instala? (Fija la tarea `equipos.alertas` del planificador.)

## 12. Límites de lectura

Todo el código de Equipos se leyó completo (servidor, migración, ajustes, privilegios, semilla, pruebas y los 15 archivos de la web, más `EquiposMantenimiento.jsx` y `EquiposSummary.jsx`). Lo que no existe en dev y por eso queda fuera: tabla o campo del «distribuidor o fabricante» del mantenimiento, bloqueo duro de producción (DEC-4), uso por máquina concreta, valores de fábrica de las configuraciones, y cualquier fila de Equipos en `ERP-CARGA-LABORATORIO.md`. Las citas «fuente aún no en dev» (§9.1) vienen de `origin/docs/entregas-laboratorio-1127` (PR #255; el PR #253 ya está en dev) y deben recitarse cuando se fusionen.
