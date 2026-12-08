---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
fuente: commit b52b470 (rama dev)
modulo: 09-equipos
---

# Plan migrado: Equipos

Completada 2026-11-27: lectura completa y contraste con 11-27.

Rutas relativas a `production-board-v2/`. Todas las rutas HTTP llevan el prefijo literal `/api/v1/equipos`. `equipos.js` = `apps/api/src/modulos/equipos.js`.

## 1. Arquitectura

- Un solo archivo de servidor: `apps/api/src/modulos/equipos.js`, con `readRoute` y `commandRoute` de `comun.js`, esquemas zod `strictObject`, `Idempotency-Key` con acuse (`receiptFrom`), revisión optimista (`expected_revision`, 409 `REVISION_CAMBIO`), `audit()` y `notify()`.
- Privilegios en `equipos.js`: `equipos.leer`, `equipos.gestionar`, economía `finanzas.leer`/`finanzas.activos`, producción; `verEconomia` y `verProduccion` son condiciones «o».
- Estado derivado en SQL: `VIGENTE` (`equipos.js`), `ESTADO`, `SIGUIENTE`, `EQUIPO_SQL`. Alertas derivadas en JavaScript (`calcularAlertas`); avisos con deduplicación (`emitirAvisos`, con bloqueo consultivo).
- Auxiliares: `equipoBloqueado`, `enServicio` (409 `EQUIPO_RETIRADO`), `evento`, `personalActivo`, `referenciasEquipo`, `economiaEnCuerpo` (403 `NO_AUTORIZADO`), `ordenBloqueada`, `insertarLinea`, `crearBloqueo`.
- Configuración: `apps/api/src/ajustes/equipos.js` (dos ámbitos versionados, sin valor en el código). Semilla de ejemplo: `apps/api/src/semillas/060_equipos.js` (8 equipos EQ-01 a EQ-08).
- Privilegios: `apps/api/src/privilegios/027_equipos.js`; migración de accesos `apps/api/migrations/020_administracion_accesos.sql`.
- Web: `apps/web/src/components/equipos/` (15 archivos; `EquiposPage.jsx` con 9 pestañas). Vistas ajenas que reutilizan proveedor y diálogos: `components/inventarios/EquiposMantenimiento.jsx` y `components/layout/summaries/EquiposSummary.jsx` (evento `EQUIPOS_ACTUALIZADOS`, lee `/equipos/resumen`).
- Conceptos de costo en la web: `meta.js` (`CONCEPTO_COSTO`: refacción, mano de obra, servicio externo, otro); `dialogos.jsx` (línea nueva, `refaccion` por defecto) (selector) (los distintos de refacción exigen importe).

## 2. Endpoints (13 lecturas y 19 comandos = 32)

### Lecturas (todas bajo `/api/v1/equipos`)

| Ruta | Notas |
|---|---|
| GET `/catalogos` | Tipos, sedes, estaciones, personal activos |
| GET `` (catálogo) | Estado derivado; importes solo con permiso económico |
| GET `/resumen` | Cifras del panel lateral |
| GET `/planes` | Planes y próximo servicio |
| GET `/ordenes` | `estado` abiertas, cerradas o todas |
| GET `/historial` | 17 tipos de evento, `q`, cursor ligado a la consulta |
| GET `/uso` | Uso derivado de producción y registrado |
| GET `/uso/registros` | `equipo_id`, `limit`; sin prueba |
| GET `/alertas` | Derivadas, sin guardar |
| GET `/bloqueos` | `estado` activo, programado, vencido, liberado; límite 300 |
| GET `/vida-util` | Recomendación y estimación operativa (apoyada en `vidaUtil`) |
| GET `/financiero` | `meses` 1 a 60 (12 por defecto); economía más `equipos.leer` |
| GET `/:id` | Detalle |

### Comandos (todas bajo `/api/v1/equipos`)

| Comando | Ruta | Errores propios |
|---|---|---|
| `crearEquipo` | POST `` | 409 `CODIGO_DUPLICADO`, 403 `NO_AUTORIZADO` (importes) |
| `actualizarEquipo` | POST `/:id` | 409 `REVISION_CAMBIO`; reemplazo completo |
| `retirarEquipo` | `/:id/baja` | 409 `EQUIPO_CON_PENDIENTES` |
| `reactivarEquipo` | `/:id/reactivacion` | 409 `EQUIPO_EN_SERVICIO` (sin prueba) |
| `evaluarVidaUtilEquipo` | `/:id/vida-util` | |
| `crearPlanMantenimiento` | `/:id/planes` | 409 `PLAN_DUPLICADO` |
| `actualizarPlanMantenimiento` | `/planes/:id` | Usa `planBloqueado` |
| `reprogramarMantenimiento` | `/planes/:id/reprogramacion` | 409 `PLAN_INACTIVO`, fecha, 422 `SIN_CAMBIOS`; sin prueba |
| `abrirOrdenMantenimiento` | `/:id/ordenes` | Una abierta por plan |
| `registrarFallaEquipo` | `/:id/fallas` | 409 `CONFIGURACION_PENDIENTE`; aviso `equipos.falla`; bloqueo automático |
| `iniciarOrdenMantenimiento` | `/ordenes/:id/inicio` | 409 `TRANSICION_INVALIDA`, `EQUIPO_RETIRADO` |
| `cancelarOrdenMantenimiento` | `/ordenes/:id/cancelacion` | 409 |
| `cerrarOrdenMantenimiento` | `/ordenes/:id/cierre` | Esquema; 409 `CONFIGURACION_PENDIENTE`, `TRANSICION_INVALIDA`; 422 `EVIDENCIA_REQUERIDA`, `DATOS_INVALIDOS`; recalculo del plan; `liberar_bloqueos` |
| `registrarCostoMantenimiento` | `/ordenes/:id/costos` | 403, 409 `ORDEN_CANCELADA` (sin prueba) |
| `anularCostoMantenimiento` | `/ordenes/:id/costos/:lineId/anulacion` | 409 `LINEA_DE_ANULACION`, `LINEA_ANULADA` |
| `registrarUsoEquipo` | `/:id/uso` | Esquema; 422 fecha futura |
| `registrarBloqueoEquipo` | `/:id/bloqueos` | 409 `BLOQUEO_VIGENTE`, 422 fechas |
| `liberarBloqueoEquipo` | `/bloqueos/:id/liberacion` | 409 `BLOQUEO_LIBERADO`, `REVISION_CAMBIO` |
| `notificarAlertasEquipos` | `/alertas/avisos` | Función; tarea del planificador `equipos.alertas` registrada |

`crearBloqueo` es compartida por la falla automática y el bloqueo manual: 422, 409 `BLOQUEO_VIGENTE`, cuenta de UP `en_flujo`/`lista`, aviso `equipos.bloqueo`.

## 3. Modelo de datos (`apps/api/migrations/027_equipos.sql`)

| Tabla | Tipo | Notas |
|---|---|---|
| `equipment` | Mutable | Código con CHECK y único por laboratorio (`equipment_code_unique`); tipo del catálogo `tipos_equipo`; desgaste bajo, moderado o alto; vida 1 a 50; instalación no anterior a compra; bloque de baja; revisión (`guard_master_revision`) |
| `equipment_maintenance_plans` | Mutable | Único `(laboratory_id, equipment_id, name)` |
| `equipment_work_orders` | Mutable | Guardia `guard_equipment_work_order`; índice único de una abierta por plan; folio `OTM-NNNN` |
| `equipment_work_order_lines` | Inmutable | `reverses_line_id` negativo; único `equipment_line_reversal_unique` |
| `equipment_usage_records` | Inmutable | registro o ajuste |
| `equipment_blocks` | Mutable con guardia | `code` generado `BLQ-NNN`; `ends_at > starts_at`; liberación en bloque; índices por equipo y por estación |
| `equipment_events` | Inmutable | 17 tipos; folio `HIS-NNNN` |
| `equipment_alert_notices` | Inmutable | Deduplica avisos por clave |

Ninguna migración posterior toca estas tablas. Las inmutables usan el disparador `immutable_record`.

## 4. Dependencias

| Módulo | Cómo |
|---|---|
| Configuración | Ámbitos `equipos.mantenimiento` y `equipos.vida_util`; catálogo técnico `tipos_equipo` |
| Producción | `production_units` y `production_unit_events` por estación (conteo de UP afectadas; uso derivado) |
| Inventarios | «Solicitar repuesto»: POST `/inventario/compras/solicitudes`, exige `inventario.comprar`; pestaña «Equipos y mantenimiento» (`EquiposMantenimiento.jsx`) |
| Finanzas | Privilegios `finanzas.leer` y `finanzas.activos` para importes y `/financiero`; menciones del bloqueo consultivo de `equipos.alertas` en `apps/api/src/modulos/finanzas.js` |
| Logística y órdenes | Menciones del bloqueo consultivo en `apps/api/src/modulos/logistica/comandos-caja.js` y `apps/api/src/modulos/tablero-ordenes.js` |
| Avisos y planificador | Cinco clases (`avisos-catalogo.js`, audiencia `equipos.leer`); tarea `equipos.alertas` (`equipos.js`); interruptores en `apps/api/src/planificador.js` |
| Archivos | Entidades `equipo` (`equipos.js`) y `equipo_ot` (excluye canceladas) |
| Personal | `staff_members` como referencia |
| Inteligencia | KPIs `equipos.*` (`apps/api/src/dominio/inteligencia-kpis.js`) y lectura de `/api/v1/equipos/alertas` (`apps/api/src/dominio/inteligencia-modulos.js`) |
| Panel lateral | `EquiposSummary.jsx` lee `/equipos/resumen` |

## 5. Configuración

| Ámbito | Campos |
|---|---|
| `equipos.mantenimiento` | `recordatorio_activo`, `dias_recordatorio` (0-365), `umbral_uso_aviso_pct` (1-100), `exigir_evidencia_cierre`, `bloquear_en_falla_critica` (`apps/api/src/ajustes/equipos.js`) |
| `equipos.vida_util` | `vida_util_default_anios` (1-50), `umbral_evaluar_pct` (1-100), `evaluar_con_desgaste_alto`, `estimacion_reposicion` |

Leer: `configuracion.leer` o `equipos.leer`. Escribir: `configuracion.gestionar` o `equipos.configurar`. Sin versión vigente, las lecturas devuelven `configuracion_pendiente: true` y los comandos de falla y cierre dan 409 `CONFIGURACION_PENDIENTE` (`ajustes/equipos.js`; `equipos.js`). La tarea `equipos.alertas` queda apagada si no hay ajuste del planificador; con un ajuste sin mapa de tareas se aplica `TAREAS_ANTES_DE_078`, que la incluye (`planificador.js`).

## 6. Pruebas existentes

`apps/api/test-erp/equipos.test.js`, con 11 pruebas. Códigos de error con prueba: `CODIGO_DUPLICADO`, `REVISION_CAMBIO`, `EQUIPO_CON_PENDIENTES`, `EQUIPO_RETIRADO`, `PLAN_DUPLICADO`, `EVIDENCIA_REQUERIDA`, `TRANSICION_INVALIDA`, `LINEA_ANULADA`, `LINEA_DE_ANULACION`, `BLOQUEO_VIGENTE`, `BLOQUEO_LIBERADO`. Sin prueba: `PLAN_INACTIVO`, `SIN_CAMBIOS`, `EQUIPO_EN_SERVICIO`, `ORDEN_CANCELADA`, `CONFIGURACION_PENDIENTE` y `/uso/registros`. Otros archivos de pruebas: `tests/erp-equipos-costos.e2e.mjs` y `tests/configuracion-browser/f2-equipos.mjs`; mencionan Equipos además planificador, avisos, finanzas, inteligencia y configuración.

Verificar (solo lectura de este plan): `grep -c "commandRoute\|readRoute" apps/api/src/modulos/equipos.js` y, para ejecutar pruebas, el arnés `dev/erp/entorno-prueba.mjs`; nunca contra la base de trabajo.
