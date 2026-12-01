---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
fuente: commit b52b470 (rama dev)
modulo: 09-equipos
---

# Plan migrado: Equipos

Completada 2026-11-27: lectura completa y contraste con 11-27.

Rutas relativas a `production-board-v2/`. Líneas verificadas contra `b52b470`. Todas las rutas HTTP llevan el prefijo literal `/api/v1/equipos`. `equipos.js` = `apps/api/src/modulos/equipos.js`.

## 1. Arquitectura

- Un solo archivo de servidor: `apps/api/src/modulos/equipos.js` (1039 líneas), con `readRoute` y `commandRoute` de `comun.js`, esquemas zod `strictObject`, `Idempotency-Key` con acuse (`receiptFrom`), revisión optimista (`expected_revision`, 409 `REVISION_CAMBIO`), `audit()` y `notify()`.
- Privilegios en `equipos.js:16-21`: `equipos.leer` (16), `equipos.gestionar` (17), economía `finanzas.leer`/`finanzas.activos` (18), producción (19); `verEconomia` (20) y `verProduccion` (21) son condiciones «o».
- Estado derivado en SQL: `VIGENTE` (`equipos.js:67`), `ESTADO` (`:69-74`), `SIGUIENTE` (`:76-77`), `EQUIPO_SQL` (`:81-100`). Alertas derivadas en JavaScript (`calcularAlertas`, `:193`); avisos con deduplicación (`emitirAvisos`, `:248`, con bloqueo consultivo en `:251`).
- Auxiliares: `equipoBloqueado` (`:122`), `enServicio` (`:128`, 409 `EQUIPO_RETIRADO`), `evento` (`:129`), `personalActivo` (`:135`), `referenciasEquipo` (`:140`), `economiaEnCuerpo` (`:151`, 403 `NO_AUTORIZADO`), `ordenBloqueada` (`:152`), `insertarLinea` (`:161`), `crearBloqueo` (`:168-189`).
- Configuración: `apps/api/src/ajustes/equipos.js` (dos ámbitos versionados, sin valor en el código). Semilla de ejemplo: `apps/api/src/semillas/060_equipos.js` (8 equipos EQ-01 a EQ-08).
- Privilegios: `apps/api/src/privilegios/027_equipos.js`; migración de accesos `apps/api/migrations/020_administracion_accesos.sql:24`.
- Web: `apps/web/src/components/equipos/` (15 archivos, 3203 líneas; `EquiposPage.jsx` con 9 pestañas, `:19-29`). Vistas ajenas que reutilizan proveedor y diálogos: `components/inventarios/EquiposMantenimiento.jsx` (262 líneas) y `components/layout/summaries/EquiposSummary.jsx` (166 líneas; evento `EQUIPOS_ACTUALIZADOS` en `:26`, lee `/equipos/resumen` en `:32`).
- Conceptos de costo en la web: `meta.js:102-107` (`CONCEPTO_COSTO`: refacción, mano de obra, servicio externo, otro); `dialogos.jsx:643` (línea nueva, `refaccion` por defecto), `:649` (selector), `:672` (los distintos de refacción exigen importe).

## 2. Endpoints (13 lecturas y 19 comandos = 32)

### Lecturas (todas bajo `/api/v1/equipos`)

| Ruta | Línea | Notas |
|---|---|---|
| GET `/catalogos` | 269 | Tipos, sedes, estaciones, personal activos |
| GET `` (catálogo) | 283 | Estado derivado; importes solo con permiso económico |
| GET `/resumen` | 290 | Cifras del panel lateral |
| GET `/planes` | 319 | Planes y próximo servicio |
| GET `/ordenes` | 340 | `estado` abiertas, cerradas o todas |
| GET `/historial` | 374 | 17 tipos de evento, `q`, cursor ligado a la consulta |
| GET `/uso` | 408 | Uso derivado de producción y registrado |
| GET `/uso/registros` | 428 | `equipo_id`, `limit`; sin prueba |
| GET `/alertas` | 437 | Derivadas, sin guardar |
| GET `/bloqueos` | 449 | `estado` activo, programado, vencido, liberado; límite 300 |
| GET `/vida-util` | 536 | Recomendación y estimación operativa (apoyada en `vidaUtil`, `:493`) |
| GET `/financiero` | 544 | `meses` 1 a 60 (12 por defecto); economía más `equipos.leer` (`:545`) |
| GET `/:id` | 579 | Detalle |

### Comandos (todas bajo `/api/v1/equipos`)

| Comando | Ruta | Línea | Errores propios |
|---|---|---|---|
| `crearEquipo` | POST `` | 590 | 409 `CODIGO_DUPLICADO`, 403 `NO_AUTORIZADO` (importes) |
| `actualizarEquipo` | POST `/:id` | 611 | 409 `REVISION_CAMBIO`; reemplazo completo |
| `retirarEquipo` | `/:id/baja` | 641 | 409 `EQUIPO_CON_PENDIENTES` |
| `reactivarEquipo` | `/:id/reactivacion` | 658 | 409 `EQUIPO_EN_SERVICIO` (sin prueba) |
| `evaluarVidaUtilEquipo` | `/:id/vida-util` | 671 | |
| `crearPlanMantenimiento` | `/:id/planes` | 693 | 409 `PLAN_DUPLICADO` |
| `actualizarPlanMantenimiento` | `/planes/:id` | 723 | Usa `planBloqueado` (`:713`) |
| `reprogramarMantenimiento` | `/planes/:id/reprogramacion` | 738 | 409 `PLAN_INACTIVO` (`:743`), fecha (`:744`), 422 `SIN_CAMBIOS` (`:745`); sin prueba |
| `abrirOrdenMantenimiento` | `/:id/ordenes` | 761 | Una abierta por plan |
| `registrarFallaEquipo` | `/:id/fallas` | 787 | 409 `CONFIGURACION_PENDIENTE` (`:795`); aviso `equipos.falla` (`:804`); bloqueo automático (`:806-812`) |
| `iniciarOrdenMantenimiento` | `/ordenes/:id/inicio` | 820 | 409 `TRANSICION_INVALIDA` (`:825`), `EQUIPO_RETIRADO` (`:826`) |
| `cancelarOrdenMantenimiento` | `/ordenes/:id/cancelacion` | 838 | 409 (`:843`) |
| `cerrarOrdenMantenimiento` | `/ordenes/:id/cierre` | 854 | Esquema `:856-859`; 409 `CONFIGURACION_PENDIENTE` (`:864`), `TRANSICION_INVALIDA` (`:863`); 422 `EVIDENCIA_REQUERIDA` (`:865-866`), `DATOS_INVALIDOS` (`:868-869`); recalculo del plan (`:877-881`); `liberar_bloqueos` (`:887-896`) |
| `registrarCostoMantenimiento` | `/ordenes/:id/costos` | 907 | 403, 409 `ORDEN_CANCELADA` (`:916`; sin prueba) |
| `anularCostoMantenimiento` | `/ordenes/:id/costos/:lineId/anulacion` | 924 | 409 `LINEA_DE_ANULACION` (`:938`), `LINEA_ANULADA` (`:939`) |
| `registrarUsoEquipo` | `/:id/uso` | 952 | Esquema `:954-959`; 422 fecha futura (`:966`) |
| `registrarBloqueoEquipo` | `/:id/bloqueos` | 981 | 409 `BLOQUEO_VIGENTE`, 422 fechas (`:990-992`) |
| `liberarBloqueoEquipo` | `/bloqueos/:id/liberacion` | 1002 | 409 `BLOQUEO_LIBERADO` (`:1009`), `REVISION_CAMBIO` (`:1010`) |
| `notificarAlertasEquipos` | `/alertas/avisos` | 1034 | Función en `:1024`; tarea del planificador `equipos.alertas` registrada en `:1033` |

`crearBloqueo` (`:168-189`) es compartida por la falla automática y el bloqueo manual: 422 en `:171`, 409 `BLOQUEO_VIGENTE` en `:176`, cuenta de UP `en_flujo`/`lista` en `:181-182`, aviso `equipos.bloqueo` en `:185`.

## 3. Modelo de datos (`apps/api/migrations/027_equipos.sql`, 288 líneas)

| Tabla | Línea | Tipo | Notas |
|---|---|---|---|
| `equipment` | 21 | Mutable | Código con CHECK y único por laboratorio (`equipment_code_unique`, `:47`); tipo del catálogo `tipos_equipo`; desgaste bajo, moderado o alto; vida 1 a 50; instalación no anterior a compra (`:45`); bloque de baja; revisión (`guard_master_revision`) |
| `equipment_maintenance_plans` | 60 | Mutable | Único `(laboratory_id, equipment_id, name)` |
| `equipment_work_orders` | 82 | Mutable | Guardia `guard_equipment_work_order`; índice único de una abierta por plan (`:122`); folio `OTM-NNNN` |
| `equipment_work_order_lines` | 142 | Inmutable | `reverses_line_id` negativo; único `equipment_line_reversal_unique` |
| `equipment_usage_records` | 178 | Inmutable | registro o ajuste |
| `equipment_blocks` | 199 | Mutable con guardia | `code` generado `BLQ-NNN`; `ends_at > starts_at`; liberación en bloque; índices por equipo y por estación |
| `equipment_events` | 236 | Inmutable | 17 tipos; folio `HIS-NNNN` |
| `equipment_alert_notices` | 260 | Inmutable | Deduplica avisos por clave |

Ninguna migración posterior toca estas tablas. Las inmutables usan el disparador `immutable_record`.

## 4. Dependencias

| Módulo | Cómo |
|---|---|
| Configuración | Ámbitos `equipos.mantenimiento` y `equipos.vida_util`; catálogo técnico `tipos_equipo` |
| Producción | `production_units` y `production_unit_events` por estación (conteo de UP afectadas; uso derivado) |
| Inventarios | «Solicitar repuesto»: POST `/inventario/compras/solicitudes`, exige `inventario.comprar`; pestaña «Equipos y mantenimiento» (`EquiposMantenimiento.jsx`) |
| Finanzas | Privilegios `finanzas.leer` y `finanzas.activos` para importes y `/financiero`; menciones del bloqueo consultivo de `equipos.alertas` en `apps/api/src/modulos/finanzas.js:551` |
| Logística y órdenes | Menciones del bloqueo consultivo en `apps/api/src/modulos/logistica/comandos-caja.js:177` y `apps/api/src/modulos/tablero-ordenes.js:886` |
| Avisos y planificador | Cinco clases (`avisos-catalogo.js:77-82`, audiencia `equipos.leer`); tarea `equipos.alertas` (`equipos.js:1033`); interruptores en `apps/api/src/planificador.js:53-56` |
| Archivos | Entidades `equipo` (`equipos.js:114-115`) y `equipo_ot` (`:117-119`, excluye canceladas) |
| Personal | `staff_members` como referencia |
| Inteligencia | KPIs `equipos.*` (`apps/api/src/dominio/inteligencia-kpis.js:147-155`) y lectura de `/api/v1/equipos/alertas` (`apps/api/src/dominio/inteligencia-modulos.js:212`) |
| Panel lateral | `EquiposSummary.jsx` lee `/equipos/resumen` |

## 5. Configuración

| Ámbito | Campos |
|---|---|
| `equipos.mantenimiento` | `recordatorio_activo`, `dias_recordatorio` (0-365), `umbral_uso_aviso_pct` (1-100), `exigir_evidencia_cierre`, `bloquear_en_falla_critica` (`apps/api/src/ajustes/equipos.js:10-21`) |
| `equipos.vida_util` | `vida_util_default_anios` (1-50), `umbral_evaluar_pct` (1-100), `evaluar_con_desgaste_alto`, `estimacion_reposicion` (`:22-29`) |

Leer: `configuracion.leer` o `equipos.leer`. Escribir: `configuracion.gestionar` o `equipos.configurar` (`:6-7`). Sin versión vigente, las lecturas devuelven `configuracion_pendiente: true` y los comandos de falla y cierre dan 409 `CONFIGURACION_PENDIENTE` (`ajustes/equipos.js:3-5`; `equipos.js:795`, `:864`). La tarea `equipos.alertas` queda apagada si no hay ajuste del planificador; con un ajuste sin mapa de tareas se aplica `TAREAS_ANTES_DE_078`, que la incluye (`planificador.js:53`).

## 6. Pruebas existentes

`apps/api/test-erp/equipos.test.js` (447 líneas), con 11 pruebas en las líneas 51, 79, 143, 206, 231, 287, 319, 354, 387, 405 y 428. Códigos de error con prueba: `CODIGO_DUPLICADO` (99), `REVISION_CAMBIO` (113, 163), `EQUIPO_CON_PENDIENTES` (131), `EQUIPO_RETIRADO` (137), `PLAN_DUPLICADO` (151), `EVIDENCIA_REQUERIDA` (172), `TRANSICION_INVALIDA` (184), `LINEA_ANULADA` (220), `LINEA_DE_ANULACION` (221), `BLOQUEO_VIGENTE` (250), `BLOQUEO_LIBERADO` (274). Sin prueba: `PLAN_INACTIVO`, `SIN_CAMBIOS`, `EQUIPO_EN_SERVICIO`, `ORDEN_CANCELADA`, `CONFIGURACION_PENDIENTE` y `/uso/registros`. Otros archivos de pruebas: `tests/erp-equipos-costos.e2e.mjs` y `tests/configuracion-browser/f2-equipos.mjs`; mencionan Equipos además planificador, avisos, finanzas, inteligencia y configuración.

Verificar (solo lectura de este plan): `grep -c "commandRoute\|readRoute" apps/api/src/modulos/equipos.js` y, para ejecutar pruebas, el arnés `dev/erp/entorno-prueba.mjs`; nunca contra la base de trabajo.
