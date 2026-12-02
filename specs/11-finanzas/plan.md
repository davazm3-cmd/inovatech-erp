---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 11-finanzas (plan técnico: endpoints, tablas y permisos)
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Plan técnico migrado: Finanzas

Completada 2026-11-27: lectura completa y contraste con 11-27.

Rutas relativas a `production-board-v2/`. `API` = `apps/api/src`, `MIG` = `apps/api/migrations`, `WEB` = `apps/web/src`. Los números de línea de los comandos son los de la línea `name:` en `b52b470`. Describe cómo está construido hoy; no propone cambios.

## 1. Arquitectura

- API Express con tres módulos de Finanzas: `API/modulos/finanzas.js` (CxC, 912 líneas), `finanzas-cxp.js` (690) y `finanzas-analisis.js` (217). Frontera: `API/modulos/captura-anticipo.js` (49), `API/modulos/logistica/comandos-caja.js` (197) y `API/manual-payment-grants.js`.
- Dominio: `API/dominio/finanzas.js`, `finanzas-cxp.js`, `pago-anticipado.js`, `ingreso-neto.js` y `rentabilidad.js`. Ajustes en `API/ajustes/finanzas.js`.
- Cada lectura se declara con `read(ruta, permisos, fn)` y cada comando con `command(ruta, {name, permissions, authorize, schema, receipt, execute})`: idempotencia por `Idempotency-Key`, acuse tipado y `guarded` para convertir violaciones de la base en 409.
- Concurrencia: `bloquearCuenta`, `revisionEsperada`, `avanzarCuenta` y `comprobarSaldos` (`apps/api/src/dominio/finanzas.js:37-61`); en CxP, bloqueo por proveedor (`API/dominio/finanzas-cxp.js`).
- Libro de solo alta: los triggers `guard_payment` e `immutable_payment_application` niegan UPDATE y DELETE sobre pagos y aplicaciones, y `payments` solo admite UPDATE de las columnas de reverso (`apps/api/migrations/024_cxc.sql:95`, `:109`, `:143-145`).
- Web: `WEB/components/finanzas/` (19 archivos), pestañas en `apps/web/src/components/finanzas/FinanzasPage.jsx:34-49`.

## 2. Lecturas

`finanzas.js` bajo `/api/v1/finanzas/` (permiso `finanzas.leer`): contadores (165), resumen (214), cuentas (260), cuentas/:customerId (294), cargos (327), aging (358), estados-cuenta/:customerId (367), pagos (419), pagos/:id (445), notas (463), cobranza (484), cobranza/casos/:id/gestiones (515), cobranza/responsables (532).

`finanzas-cxp.js` bajo `/api/v1/finanzas/cxp/` (`finanzas.leer` o `finanzas.cxp`): resumen 179, compras 187, compras/:id 212, facturas 244, proveedores 302, proveedores/:id 317, pagos 334, pagos/:id 357, aging 373.

`finanzas-analisis.js` bajo `/api/v1/finanzas/`: rentabilidad/ordenes 90, rentabilidad/ordenes/:orderId 109, rentabilidad/unidades 130, inventario/valuacion 139, activos 181.

Anticipos (`captura-anticipo.js`): `GET /api/v1/captura/ordenes/:id/pago-anticipado` y `GET /api/v1/finanzas/anticipos`.

## 3. Comandos

Ruta bajo `/api/v1/finanzas/` salvo indicación.

| Ruta | Línea | `name` | Permiso | Errores principales |
|---|---|---|---|---|
| `avisos-vencidos/evaluacion` | 575 | `evaluarSaldosVencidos` | `finanzas.cobranza` | candado consultivo |
| `pagos` | 582 | `registrarPago` | `finanzas.leer` + `payments.manual.record` | `FACULTAD_PAGO_REQUERIDA`, `CLIENTE_FUERA_DE_CONTEXTO`, `FECHA_FUTURA`, `CARGO_AJENO`, `APLICACION_EXCEDE_*` |
| `pagos/:id/aplicacion` | 616 | `aplicarPago` | `finanzas.cobranza` | `PAGO_REVERSADO`, `APLICACION_EXCEDE_*` |
| `pagos/:id/reverso` | 641 | `reversarPago` | `finanzas.reversar` | `YA_REVERSADO`, `EFECTIVO_CONCILIADO` |
| `notas-credito` | 685 | `registrarNotaCredito` | `finanzas.facturar` | `NOTA_EXCEDE_SALDO` |
| `cargos/:id/decision` | 723 | `registrarDecisionCobranza` | `finanzas.cobranza` (+ `finanzas.facturar` si se acredita) | `NO_AUTORIZADO`, `NO_POR_DECIDIR` |
| `decisiones-cobranza/:id/reversion` | 787 | `revertirDecisionCobranza` | `finanzas.cobranza` | `NO_REVERSIBLE`, `YA_REVERTIDA`, `MOVIMIENTOS_POSTERIORES` |
| `notas-cargo` | 829 | `registrarNotaCargo` | `finanzas.facturar`, exige ajuste `finanzas.credito` | `SALDO_CAMBIO` |
| `cobranza/casos` | 853 | `guardarCasoCobranza` | `finanzas.cobranza` | `RESPONSABLE_INVALIDO`, `REVISION_CAMBIO` |
| `cobranza/casos/:id/gestiones` | 885 | `registrarGestionCobranza` | `finanzas.cobranza` | `TIPO_GESTION_INVALIDO`, `FECHA_INVALIDA` |
| `cxp/facturas` | 409 | `registrarFacturaProveedor` | `finanzas.cxp` | `OC_NO_FACTURABLE`, `FECHA_FUTURA`, `RECEPCION_YA_FACTURADA`, `RECEPCION_AJENA`, `FOLIO_PROVEEDOR_DUPLICADO`, `CONFIGURACION_PENDIENTE` |
| `cxp/facturas/:id/autorizacion-excedente` | 483 | `autorizarExcedenteFactura` | `finanzas.cxp` | `SIN_EXCEDENTE`, `YA_AUTORIZADA`, `AUTORIZA_OTRA_PERSONA`, `YA_ANULADA` |
| `cxp/facturas/:id/recepciones` | 530 | `ampararRecepcionesFactura` | `finanzas.cxp` | `RECEPCION_YA_FACTURADA`, `FACTURA_ANULADA`, `FACTURA_AJENA` |
| `cxp/facturas/:id/anulacion` | 581 | `anularFacturaProveedor` | `finanzas.cxp` | `FACTURA_CON_PAGOS` |
| `cxp/pagos` | 611 | `registrarPagoProveedor` | `finanzas.cxp` | `EXCEDENTE_SIN_AUTORIZACION`, `SALDO_CAMBIO` |
| `cxp/pagos/:id/aplicacion` | 639 | `aplicarPagoProveedor` | `finanzas.cxp` | `SALDO_INVALIDO`, `PAGO_REVERSADO`, `EXCEDE_*` |
| `cxp/pagos/:id/reverso` | 664 | `reversarPagoProveedor` | `finanzas.reversar` y `finanzas.cxp` | motivo obligatorio |

Anticipo (`API/modulos/captura-anticipo.js`): `registrarAnticipoCaptura` (34, `POST /api/v1/captura/ordenes/:id/anticipo`), `validarAnticipoCaptura` (41) y `rechazarAnticipoCaptura` (45), con `POST /api/v1/finanzas/anticipos/:id/validacion` y `/rechazo`.

Caja (`API/modulos/logistica/comandos-caja.js`, bajo `/api/v1/logistica/caja`): `registrarEfectivo` (22), `entregarEfectivo` (53), `recibirEfectivo` (71), `conciliarEfectivo` (99), `reabrirConciliacionEfectivo` (139) y `evaluarAlertasLogistica` (166).

Facultades: `API/manual-payment-grants.js` (`GET /api/v1/manual-payment-grants`, `GET /:contextId`, `POST /:contextId`, `GET /api/v1/manual-payment-grant-operations/:key`) y `GET` y `POST /api/v1/configuracion/facultades/pago-manual` (`apps/api/src/modulos/configuracion.js:833`, `:842`).

Corrección de recepciones y consumos (Inventarios, `inventario.ajustar`): `corregirCaptura` (registrado en `apps/api/migrations/046_arranque_datos_reales.sql:207`, comando en `apps/api/src/modulos/inventarios/correcciones.js:211`) y `corregirConsumo` (`apps/api/migrations/051_correcciones_oc_consumos.sql:452`).

## 4. Tablas y migraciones

| Migración | Contenido |
|---|---|
| 004 | concesiones de pago manual |
| 024 | `customer_account_state`, `charges`, `charge_credits`, `payments`, `payment_applications` |
| 028 | custodia de efectivo (Logística) |
| 029 | `collection_cases`, `collection_activities` |
| 034 | `supplier_account_state`, `supplier_invoices`, `supplier_invoice_receipts`, `supplier_payments`, `supplier_payment_applications` |
| 051 | correcciones de OC y consumos, vista `inventory_purchase_receipt_lines_net` |
| 069, 070 | `collection_decisions`, `collection_decision_reversals`, `decision_round` |
| 073 | efectivo conciliado y reapertura, folio `NCR-`, guarda de autoconcesión |
| 074, 075, 078 | tres vías, excedente, autorización de otra persona, recálculo; usuario del sistema `planificador`; la 078 prevalece sobre «nunca sube» de la 075 |
| 079 | marca de factura pagada por encima de lo autorizado |
| 225 | `order_prepayments`, `CARGO_INCOMPATIBLE` |

Triggers diferidos `check_application_balances` y `check_credit_balance` validan saldos al cierre de la transacción. Toda tabla lleva `laboratory_id` y clave compuesta `(laboratory_id, id)`.

## 5. Ajustes

| Clave | Contenido | Lectura / escritura |
|---|---|---|
| `finanzas.aging` | `limites_dias`, 1 a 8 enteros crecientes | `finanzas.leer`, `finanzas.cxp` / `configuracion.gestionar`, `finanzas.configurar` |
| `finanzas.estimaciones_flujo` | porcentajes de material y mano de obra por minuto | idem |
| `finanzas.cxp` | `tolerancia_factura_pct` (vacía), `dias_por_proveedor`, `dias_credito_default`, `excedente_autoriza_otra_persona` | idem; apagar la regla exige `finanzas.politica_pagos_manuales` |
| `finanzas.depreciacion` | método, valor residual, fecha base; sin ajuste, `configuracion_pendiente` | `finanzas.activos` |
| `finanzas.credito` | `dias_credito_default: 30`, `avisar_tope_credito`, `bloquear_con_vencido`; se carga al instalar (`apps/api/src/ajustes-fabrica.js:25`) | `finanzas.leer` |
| `comercial.pago_anticipado` | porcentaje del 10 %; sin valor, `SIN_PORCENTAJE` | Configuración |
| `facultades.pago_manual` | `prohibir_autoconcesion` | `configuracion.gestionar`; apagar exige `finanzas.politica_pagos_manuales` |

## 6. Planificador y avisos

Cinco tareas apagadas de fábrica: equipos.alertas, finanzas.vencidos, inteligencia.pronostico, logistica.alertas y ordenes.sin_avance. Corren bajo el usuario `planificador` (`MIG/078_usuario_sistema_tareas_excedente_cxp.sql`). Avisos de Finanzas: `finanzas.vencido`, `finanzas.pago_reversado`, `finanzas.anticipo_rechazado`, `finanzas.excedente_subio`, `finanzas.recepcion_corregida`, `logistica.caja_diferencia` y `logistica.conciliacion_reabierta`.

## 7. Pruebas existentes

API (`apps/api/test-erp/`): `finanzas.test.js`, `finanzas-fase2.test.js`, `finanzas-decision-{acreditar,cobranza,movimientos,reversion}.test.js`, `finanzas-efectivo-conciliado.test.js`, `finanzas-facultad-autoconcesion.test.js`, `finanzas-folios-aplicaciones.test.js`, `finanzas-vencidos-por-decidir.test.js`, `finanzas-anticipo-cancelacion.test.js`, `cxp-{tres-vias,precios,excedente-recalculo,excedente-vigente,excedente-pagada}.test.js`, `captura-c2-pago-anticipado.test.js`, `pagos-costos.test.js`, `inteligencia-finanzas.test.js`, `ingreso-{por-decidir,dso-cortes,se-cobra,se-cobra-posterior,canceladas,costo-posterior,costo-registro,neto-periodos}.test.js` y `correccion-oc-consumos.test.js`.

Navegador (`tests/`): `erp-caja-dinero`, `erp-concesiones-pago`, `erp-finanzas`, `erp-pagos-costos-dec5`, `erp-pagos-por-decidir` y `erp-por-decidir-ordenes` (`.e2e.mjs`); `erp-avisos-cxp-planificador.e2e.mjs` cubre las tareas del planificador. `dev/erp/suites-por-cambio.mjs` elige las suites por módulo.

## 8. Verificación

```
cd production-board-v2
npm run test:api -- --caso finanzas   # solo con el arnés aislado, un caso propio
```
Esta carpeta es solo documentación; no se ejecutó ninguna suite.
