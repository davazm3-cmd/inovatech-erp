---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
modulo: 12-logistica (plan técnico: endpoints, tablas, permisos)
---

# Plan técnico migrado: Logística

Completada 2026-11-27: lectura completa y contraste con 11-27.

Describe la arquitectura actual. `API` = `production-board-v2/apps/api/src`; `WEB` = `production-board-v2/apps/web/src/components`; `SHARED` = `production-board-v2/apps/web/src/shared`.

## 1. Arquitectura
- Ensamblador `API/modulos/logistica.js`; implementación en `API/modulos/logistica/`: `base.js` (permisos, SQL de envío, material HR-1, mensajero válido), `lecturas.js`, `comandos-entrada.js`, `comandos-salida.js`, `comandos-caja.js`.
- Cada comando: `command(ruta, {name, permissions, schema, receipt, execute})` con `Idempotency-Key`, restricciones de BD mapeadas a 409 con `guarded(MAPA_BD)`, `expected_revision` con 409 `REVISION_CAMBIO`, y orden fijo de bloqueo (rutas, envíos, bultos, celdas, order_admin, production_units, efectivo; orden completo en `API/modulos/logistica/base.js:6-7`, versión resumida en `API/dominio/flujo.js:131-132`). Los triggers `guard_logistics_*` repiten las transiciones en la base.
- Entrega de UP por `entregarUnidades` (`API/dominio/flujo.js:302`, origen `logistica`).
- Web: `WEB/logistica/LogisticaPage.jsx` con 11 pestañas filtradas por `pestanaVisible` (Centro, Flujo y Entregas, Consolidador, Empaque, Almacén de salida, Despacho, Mensajero, Recepción, Cadena de custodia, Caja —solo para quien custodia o recibe efectivo—, Alertas; `LogisticaPage.jsx:24-36`); archivos de apoyo `shared.jsx`, `constantes.js`, `datosBulto.js`, `etiquetaBulto.js`, `AnticiposCaja.jsx` y `production-board-v2/shared/reparto-colores.mjs`; además `inteligencia/LogisticaActivos.jsx` y `layout/summaries/LogisticaSummary.jsx`.

## 2. Lecturas (GET `/api/v1/logistica/...`, 18)
| Ruta | Permiso | Línea `lecturas.js` |
|---|---|---|
| opciones | LEER | 198 |
| resumen | LEER | 221 |
| centro | LEER | 250 |
| flujo | LEER | 253 |
| envios | LEER | 313 |
| manifiesto (JSON o CSV por fecha y clínica) | LEER | 335 |
| envios/:id | LEER | 362 |
| almacen | LEER | 373 |
| rutas | LEER | 398 |
| mensajero | LEER | 431 |
| acuses | LEER | 472 |
| recolecciones | LEER | 502 |
| recolecciones/:id/ordenes-candidatas | LEER | 523 |
| custodia | LEER | 541 |
| custodia/bultos/:id/eventos | LEER | 605 |
| caja | CAJA_LEER (`logistica.caja` o `finanzas.leer`) | 624 |
| caja/:id/pagos-candidatos | FINANZAS | 652 |
| alertas | LEER | 665 |

Reparto de permisos: 16 lecturas con LEER, 1 con CAJA_LEER (caja) y 1 con FINANZAS (pagos candidatos).

## 3. Comandos (POST, 39)
Entrada (`comandos-entrada.js`, 4): recolecciones; recolecciones/:id/datos; /estado; /ordenes.

Salida (`comandos-salida.js`, 29), permiso OPERAR salvo las celdas (CONFIGURAR, 2). Reparto de permisos de los 39: OPERAR 32 (incluye evaluarAlertasLogistica), CONFIGURAR 2, CAJA 2, FINANZAS 3.
| Comando | Ruta | Línea |
|---|---|---|
| crearEnvio | envios | 76 |
| actualizarEnvio | envios/:id/datos | 106 |
| modificarUnidadesEnvio | envios/:id/unidades | 133 |
| cancelarEnvio | envios/:id/cancelacion | 178 |
| crearBulto | envios/:id/bultos | 211 |
| moverUnidadesBulto | bultos/:id/unidades | 246 |
| actualizarBulto | bultos/:id/datos | 262 |
| descartarBulto | bultos/:id/descarte | 278 |
| marcarRecetaBulto | bultos/:id/receta | 296 |
| sellarBulto | bultos/:id/sello | 316 |
| reabrirBulto | bultos/:id/reapertura | 343 |
| crearCelda | celdas | 362 |
| bloquearCelda | celdas/:id/bloqueo | 374 |
| ubicarBulto | bultos/:id/ubicacion | 394 |
| crearRutaReparto | rutas | 422 |
| actualizarRutaReparto | rutas/:id/datos | 447 |
| asignarEnvioRuta | envios/:id/ruta | 486 |
| ordenarParadas | rutas/:id/secuencia | 531 |
| publicarRutaReparto | rutas/:id/publicacion | 549 |
| cancelarRutaReparto | rutas/:id/cancelacion | 568 |
| cerrarRutaReparto | rutas/:id/cierre | 584 |
| registrarMaterialRegreso | envios/:id/material-regreso | 603 |
| corregirMaterialRegreso | envios/:id/material-regreso/correccion | 638 |
| cargarEnvio | envios/:id/carga | 677 |
| entregarEnvio | envios/:id/entrega | 721 |
| devolverEnvio | envios/:id/devolucion (abre `logistics_return_reviews`; LOG-04), cargarEnvio y asignarEnvioRuta (409 `DEVOLUCION_EN_REVISION` o `DEVOLUCION_RETENIDA`, `exigirDevolucionLiberada` en `base.js`; también cancelarEnvio, reabrirBulto, descartarBulto, moverUnidadesBulto, crearBulto con unidades y modificarUnidadesEnvio al retirar) | 812 |
| cerrarAcuse | acuses/:id/cierre | 851 |
| registrarIncidencia | incidencias | 871 |
| resolverIncidencia | incidencias/:id/resolucion | 921 |

Caja (`comandos-caja.js`, 6): registrarEfectivo (21, CAJA), entregarEfectivo (52, CAJA), recibirEfectivo (70, FINANZAS), conciliarEfectivo (98, FINANZAS), reabrirConciliacionEfectivo (138, FINANZAS), evaluarAlertasLogistica (165, OPERAR; ruta `alertas/evaluacion`).


## 4. Tablas (15)
Migración 028: `logistics_pickups`, `logistics_pickup_orders`, `logistics_shipments`, `logistics_shipment_units`, `logistics_packages`, `logistics_cells`, `logistics_routes`, `logistics_dispatches`, `logistics_dispatch_deliveries`, `logistics_incidents`, `logistics_custody_events`, `logistics_cash_custody`, `logistics_cash_events`. Migración 202: `logistics_sent_item_outcomes`. Migración 208: `logistics_sent_item_outcome_corrections`. La 201 solo añadió columnas, hoy sin uso (HR-3).
- Triggers de transición: `guard_logistics_{cash,cell_state,dispatch,incident,package,pickup,pickup_order,route,shipment,shipment_unit}` (10).
- Inmutables: `immutable_logistics_{cash_event,custody_event,dispatch_delivery,sent_item_outcome,sent_item_outcome_correction}`.
- Códigos: `logistics_{cash_folio,dispatch_code,incident_code,package_code,pickup_code,route_code,shipment_code}`.
- Salud: `health_record_change` y `health_record_truncate`. Privilegios sin DELETE: `API/privilegios/028_logistica.js`.

## 5. Permisos
`logistica.leer`, `logistica.operar`, `logistica.caja`, `logistica.configurar`, `finanzas.cobranza` (`base.js:12-19`). Rol propuesto `logistica` con los cuatro propios (`API/roles-propuestos.js:25`).

## 6. Ajustes (`API/ajustes/logistica.js`)
`logistica.empaque` (receta 1–20 pasos, exigir número de sello), `.despacho` (consolidar por ruta, capacidad de bultos 1–500, exceder: bloquear o advertir, exigir ubicación, ventana preferida, ventanas 1–12), `.entrega` (exigir evidencia, permitir parcial), `.alertas` (horas bulto sin ubicar, horas en ruta sin acuse, horas efectivo en custodia, horas riesgo de entrega, días recolección sin vincular), `.transito`. Leen `configuracion.leer` o `logistica.leer`; escriben `configuracion.gestionar` o `logistica.configurar`. Semilla de ejemplo: `API/semillas/065_logistica.js` (leída completa; solo desarrollo). Rangos de `.alertas`: horas 0.5 a 720, riesgo de entrega 0 a 240 horas, días 1 a 60 (`API/ajustes/logistica.js:40-44`).

## 7. Planificador y avisos
Tarea `logistica.alertas` registrada en `API/modulos/logistica.js:35` (la nombra también la lista de tareas previas a la 078, `API/planificador.js:53`), evaluación compartida `evaluarAlertasLogistica` bajo la cuenta del sistema, con `pg_advisory_xact_lock(hashtext('logistica.alertas'))` (`comandos-caja.js:180`). Avisos en `API/avisos-catalogo.js:84-96` (12 tipos). Alertas calculadas en `lecturas.js:103-195` (11 tipos, 5 notificables). El comentario de `Alertas.jsx` dice «no hay planificador automático» (no se comprobó que el usuario vea ese texto) (`WEB/logistica/Alertas.jsx:33-35`; diferencia D-5 de la spec).

## 8. Pruebas
34 `test(` en 5 archivos de `production-board-v2/apps/api/test-erp/`: `logistica.test.js` 14, `logistica-material-regreso.test.js` 9, `logistica-material-correccion.test.js` 6, `logistica-manifiesto.test.js` 4, `captura-logistica-filtros.test.js` 1; `entrega-por-logistica.js` es ayudante. `captura-acuse-envio.*` es de Captura (acuse de pedidos a portales), no de Logística. Suites de navegador en `production-board-v2/tests/`: `logistica-browser.mjs`, `logistica-acciones-browser.mjs`, `logistica-cierre-browser.mjs`, `logistica-manifiesto-browser.mjs`, `logistica-material-browser.mjs`.

## 9. Verificación (no ejecutada en esta lectura)
Desde `production-board-v2`, con el arnés aislado: `npm run test:api -- --caso logistica`. Lectura: `grep -c "^  command(" apps/api/src/modulos/logistica/comandos-*.js`.
