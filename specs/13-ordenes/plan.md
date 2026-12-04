---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev), ingeniería inversa de production-board-v2
modulo: 13-ordenes (ciclo de vida de la orden después de capturarla)
---

# Órdenes — plan migrado

Completada 2026-11-27: lectura completa y contraste con 11-27 (PR #253 en dev, PR #255 sin fusionar). `TO` = `production-board-v2/apps/api/src/modulos/tablero-ordenes.js`.

## 1. Arquitectura
- API: `TO` (1227 líneas; 22 llamadas `read(`/`command(`), `modulos/correccion-ordenes.js` (297), `order-access.js` (184), `order-projections.js` (55), `dominio/{ordenes,ordenes-hechos,reservas,captura-cancelacion-trabajo,corte-ordenes,filtros-ordenes}.js`, parte de `dominio/flujo.js`.
- Comandos con `command(...)`, `Idempotency-Key` y `expected_revision` (409 `REVISION_CAMBIO`). El único comando fuera de `TO` es `PATCH /api/v1/orders/:id` (`correccion-ordenes.js:287`).
- Lecturas con corte compartido (P7): caché, `read_versions`, `read_query_items`, refrescador (`refrescador-tablero.js`) y precalentador de arranque. Cursor incompatible 400, `AUTORIZACION_CAMBIO` y `CONSULTA_VENCIDA` 409.
- Economía separada: `verEconomia(auth)` = `ordenes.economia` o `finanzas.leer`; `separarHechosOrden` rechaza columnas sin clasificar.
- Web: `apps/web/src/components/ordenes/` (OrdenesPage, AccionesOrden, CorreccionOrden, OrdenesAutorizadas, OrdenesSinAvance, RutasTrabajos, BorradoresLista, plazos, columnas, impresion), `components/produccion/OrdenDetalle.jsx` con `orden/Actividad.jsx` y `orden/NotasInternas.jsx`, `components/captura/{EstadoOrdenPanel,RevisionOrdenPanel}.jsx`.

## 2. Lecturas
| Ruta | Permiso | Línea |
|---|---|---|
| GET `/api/v1/tablero/ordenes` | `ordenes.leer` | 272 |
| POST `.../ordenes/consultas` | `ordenes.leer` | 376 |
| GET `.../resumen` | `ordenes.leer` | 426 |
| GET `.../opciones` | `ordenes.leer` | 434 |
| GET `.../:id` | `ordenes.leer` | 442 |
| GET `.../:id/actividad` | `ordenes.leer` o `produccion.leer` | 493 |
| GET `.../:id/cotizacion` | `ordenes.revisar` | 503 |
| GET `.../:id/rutas` | `ordenes.revisar` | 553 |
| GET `.../sin-avance` | `ordenes.revisar` o `ordenes.cancelar` | 880 |
| GET `.../:id/notas` | `ordenes.leer` o `produccion.leer` | 1112 |
| GET `/api/v1/tablero/ordenes.csv` | `ordenes.leer` (importes y pacientes por permiso) | 1182 |

Corrección respecto a la versión anterior: `.../:id/rutas` exige `ordenes.revisar`, no `ordenes.leer`.

## 3. Comandos
| Comando | Ruta | Permiso | Línea |
|---|---|---|---|
| `revisarOrden` | `/:id/revision` | `ordenes.revisar` | 592 |
| `aprobarOrden` | `/:id/aprobacion` | `ordenes.revisar` | 615 |
| `regresarRevisionOrden` | `/:id/regreso-revision` | `ordenes.administrar` | 721 |
| `cancelarOrden` | `/:id/cancelacion` | `ordenes.cancelar` | 750 |
| `evaluarOrdenesSinAvance` | `/sin-avance/evaluacion` (planificador `ordenes.sin_avance`) | sistema | 907 |
| `incorporarOrden` | `/:id/incorporacion` | revisión | 961 |
| `actualizarOrden` | `/:id/datos` | `ordenes.gestionar` o `ordenes.revisar` | 977 |
| `registrarCambioCabecera` | `/:id/cabecera` | gestión | 1006 |
| `entregarOrden` | `/:id/entrega` | `ordenes.gestionar` o `logistica.operar` | 1071 |
| `guardarNotaOrden` | `/:id/notas` (crear 1126, editar 1141) | `ordenes.gestionar`, `produccion.operar`, `calidad.inspeccionar` | 1126 |
| `cambiarEstadoNotaOrden` | `/:id/notas/:noteId/estado` | idem | 1157 |
| `corregirOrden` | `PATCH /api/v1/orders/:id` | contexto de la clínica | `correccion-ordenes.js:287` |
| cancelar trabajo (Captura) | ver Captura | `ordenes.cancelar` | `dominio/captura-cancelacion-trabajo.js:20-34` |

## 4. Tablas y migraciones
`orders`, `order_customers` (002), `order_admin` (035), `order_terminations` y disparador `guard_order_terminated_cancel` (072), demanda por orden (053), lectura de materiales (095), anticipo (225), `order_deliveries`, `order_delivery_units`, `order_notes`, `production_units`, `reworks`, `stock_reservations`, `inventory_reservation_actions`, `inventory_delivery_custody`, `order_sent_items`, `read_versions`, `read_query_items`.

Detalle por migración (leídas completas): `001` crea `orders`, `order_header_versions`, `works`, `work_versions`, `work_assignments`, `operations`, `business_events`; `022` crea `order_admin`, `order_events`, `order_reviews`, `order_price_lines`, `production_units`, `order_deliveries`, `order_delivery_units`, `order_notes`; `039` agrega retiro de trabajos; `048` agrega cancelación y el permiso `ordenes.cancelar`; `100` agrega marcas de historial; `107` agrega el ciclo de Captura, la secuencia de folio y `order_state_changes`; `109` agrega fechas, urgencia, compromisos y calendario por día hábil.

## 5. Estado derivado
`ESTADO_GENERAL_SQL` (`dominio/ordenes.js`), en este orden: cancelada, en-revision, entregada, aprobada (sin unidades), terminada, en-proceso. Más el filtro «por-decidir» (`POR_DECIDIR_SQL`, `TO:340`).

## 6. Errores propios
409: `REVISION_CAMBIO`, `REVISION_EN_CAPTURA`, `ACCION_EN_CAPTURA`, `TRANSICION_INVALIDA`, `ORDEN_CANCELADA`, `ORDEN_TERMINADA`, `ORDEN_ENTREGADA`, `ORDEN_CERRADA`, `REVISION_PENDIENTE`, `UNIDAD_EN_ENVIO_LOGISTICO`, `UNIDAD_EN_RUTA`, `BULTO_SELLADO`, `MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO`, `CAMBIO_PRODUCTIVO_PENDIENTE`, `SIN_UNIDADES_LISTAS`, `UNIDAD_NO_LISTA`, `UNIDAD_EN_ESPERA`, `CATALOGO_CAMBIO`, `CONFIGURACION_PENDIENTE`, `CLIENTE_BLOQUEADO`, `CLIENTE_CON_VENCIDO`, `PRECIOS_PENDIENTES`, `IMPORTE_MANUAL_NO_PERMITIDO`, `ORDEN_NO_DEVUELTA`, `SIN_CAMBIOS`, `DEMANDA_PENDIENTE`, `ORDEN_SIN_TRABAJOS`, `COBERTURA_INCOMPLETA`, `TRABAJO_RETIRADO`, `NC_CERRADA`, `NC_CON_RETRABAJO`, `CURSOR_INCOMPATIBLE` (400), `AUTORIZACION_CAMBIO`, `CONSULTA_VENCIDA`. 422: `FECHA_DESEADA_PASADA`, `FECHA_FUTURA`, `CAMPO_NO_PERMITIDO`. 429 en el CSV con otra exportación activa.

## 7. Pruebas (cuerpos leídos completos; no se ejecutaron)
API en `apps/api/test-erp/`: `ordenes-estados` (H-34, AUD-04/05, H-43/55/92/93, R-220), `ordenes-seguimiento-etapa5` (AUD-103 a 106), `orden-aprobar-sin-economia` (AUD-55), `ordenes-por-decidir` y `ordenes-por-decidir-sin-ventana` (AUD-87/88/89/98), `ordenes-resumen-material`, `exportacion-ordenes`, `consultas-ordenes`, `ordenes-atrasadas`, `correccion`, `captura-correccion-motivo`, `material-correcciones`, `tablero-cotizacion-captura`, `tablero-paridad-facetas`, `precio-orden`, `corte-ordenes-version`, `corte-version`, `refrescador-tablero`, `ordenes-fuente-compartida`, `tablero-autorizacion-productor`, `orden-respuestas`, `captura-logistica-filtros`, `captura-crm-filtros`, `captura-ordenes`. Unitarias en `production-board-v2/tests/`: `ordenes-atrasadas`, `ordenes-hechos`, `corte-ordenes`, `corte-produccion`, `orden-rondas`, `revision-orden-formulario`, `tablero-proyeccion`, `portal-ordenes-terminos`. Navegador: `erp-ordenes-atrasadas`, `erp-ordenes-estados`, `erp-paginacion-ordenes`, `erp-por-decidir-ordenes`, `ordenes-lista-portal`, `ordenes-resumen-material` (`.e2e.mjs`).

Notas por prueba: `ordenes-estados` prepara órdenes reales con `alta`, `aprobar`, `llevarALista` y bultos, y afirma estados externos, `ORDEN_TERMINADA`, `BULTO_SELLADO`, `UNIDAD_EN_RUTA`, carreras con candados reales, `ORDEN_CERRADA`, fechas y R-220; `ordenes-seguimiento-etapa5` afirma AUD-103/104/105/106/114; `ordenes-atrasadas` prueba días de atraso y el ajuste `ordenes.alertas`; `captura-ordenes` prueba borrador, edición con CAS, envío único sin demanda y R-220 con 100 emojis. Las unitarias (`tests/`) cubren días de atraso, hechos sin importes, codecs de corte, rondas, formulario de revisión (CA-224, CA-126), proyección por facetas y términos del portal; los seis `.e2e.mjs` de navegador repiten estados, atrasadas, paginación (53 filas), por decidir, lista del portal y resumen de material. Todos los cuerpos de API, unitarias y `.e2e.mjs` se leyeron completos; lo que añadieron está en spec §4.7 (ORD-FR-055 a 066). `refrescador-tablero`, `tablero-autorizacion-productor`, `orden-rondas`, `corte-*` y `corte-ordenes` son contratos internos sin regla visible.

## 8. Plan de cambio para lo que falta (sin construir; espera decisiones)
1. Aviso de orden sin avance a 1 día hábil (INV-12 d): construido el 2026-12-03 (días hábiles con el calendario del laboratorio); sin valor de fábrica, el 1 va por el plan de carga.
2. `CAMBIO_PRODUCTIVO_PENDIENTE`: espera P-2.
3. Quitar «segmento» de la tarjeta de cotización (`AccionesOrden.jsx:233`): corrección menor que no se hace en esta tarea.
