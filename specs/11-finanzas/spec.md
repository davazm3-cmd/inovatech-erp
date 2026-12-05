---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 11-finanzas (Finanzas: cuentas por cobrar, pagos, notas, cobranza, antigüedad, cuentas por pagar, rentabilidad, valuación y activos; frontera con Caja, anticipo y facultades de pago manual)
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Especificación migrada: Finanzas

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/`. Las citas `ruta:línea` se comprobaron contra el commit `b52b470` de `origin/dev`: que el archivo y la línea existan y que digan lo afirmado. Las fuentes que aún no están en `dev` se citan como `origin/<rama>:<ruta>:<línea>` con la nota «fuente aún no en dev». Esta spec describe lo que el código hace hoy; no fija reglas nuevas. Lo no confirmado está en «Dudas» (§10) y en «Límites de lectura» (§12). Nómina tiene su propia spec (`specs/10-nomina`) y aquí solo es frontera. Prefijo de requisitos: `FIN-FR`.

## 1. Resumen

Finanzas es la pantalla económica interna del laboratorio. Cifras de lectura: `apps/api/src/modulos/finanzas.js` (912 líneas), `finanzas-cxp.js` (690), `finanzas-analisis.js` (217); dominio `dominio/finanzas.js`, `finanzas-cxp.js`, `ingreso-neto.js` (191), `rentabilidad.js` (435), `pago-anticipado.js`; migraciones 004, 024, 028, 029, 034, 051, 069, 070, 073, 074, 075, 078, 079 y 225; 19 pruebas de API de Finanzas y 6 suites de navegador; 19 archivos web en `apps/web/src/components/finanzas/`. Tiene cuatro bloques:

- **Cuentas por cobrar (CxC)**: cargos que nacen de las órdenes, pagos manuales (efectivo o transferencia), aplicaciones, notas de crédito y de cargo, estados de cuenta, antigüedad (aging), «por decidir» y cobranza.
- **Compras y cuentas por pagar (CxP)**: factura del proveedor contra una orden de compra de Inventarios, conciliación a tres vías, autorización de excedente, pagos a proveedor.
- **Análisis de solo lectura**: ingreso neto, rentabilidad por orden y por unidad, valuación de inventario y activos con depreciación.
- **Frontera de dinero**: Caja (custodia de efectivo de Logística), anticipo del 10 % (Captura) y facultades de pago manual (Plataforma). Se describen aquí porque terminan en un pago o en un cargo de Finanzas.

Rasgos de diseño:

- **Saldos derivados, nunca guardados.** Saldo del cargo = importe − Σ aplicaciones − Σ notas de crédito; el estado se calcula a la fecha del laboratorio (`apps/api/src/dominio/finanzas.js:12-27`). En CxP, saldo de la factura = importe − Σ aplicaciones, 0 si está anulada (`apps/api/src/dominio/finanzas-cxp.js:14-16`).
- **Dinero exacto.** `numeric(14,2)` en PostgreSQL y texto en la API; `MONEY2` acepta hasta 12 enteros y 2 decimales (`apps/api/src/modulos/finanzas-cxp.js:30`).
- **Concurrencia por cuenta.** Cada cliente (`apps/api/migrations/024_cxc.sql:9-21`) y cada proveedor (`apps/api/migrations/034_finanzas_cxp.sql:16-29`) tiene una revisión; todo comando de dinero la recibe y responde 409 `SALDO_CAMBIO` si cambió (`apps/api/src/dominio/finanzas.js:37-61`).
- **Libro de solo alta.** Reversar agrega aplicaciones negativas y una sola marca `reversed_at`; los triggers niegan UPDATE y DELETE sobre pagos y aplicaciones; `payments` solo admite UPDATE de las columnas de reverso (`apps/api/migrations/024_cxc.sql:95`, `:109`, `:143-145`). Los triggers diferidos de saldos se adelantan con `comprobarSaldos` para que una violación sea un rechazo de negocio (`apps/api/src/dominio/finanzas.js:58`).
- **Folios internos** `CAR-`, `NCA-`, `NCR-`, `PAG-`, `COB-`, `CJ-`, `FP-`, `PP-`, de una secuencia de base; pueden saltar números y no son fiscales.
- **Sin facturación fiscal.** `finanzas.facturar` solo autoriza notas internas: «no autoriza CFDI, timbrado ni datos fiscales (no existen en este sistema)» (`apps/api/src/modulos/finanzas.js:28`). Un campo `iva` en CxP se rechaza con 400 (`apps/api/test-erp/finanzas-fase2.test.js:122`).
- Todo comando lleva `Idempotency-Key` y acuse. Un laboratorio por instalación; claves compuestas con `laboratory_id`.

Pestañas web (14, `apps/web/src/components/finanzas/FinanzasPage.jsx:34-49`): resumen, flow-economics, cxc, estados, pagos, notas, cobranza, aging, nomina, rentabilidad, inventario, compras, activos, configuracion. La pestaña `nomina` es de la spec 10.

## 2. Actores

Permisos de Finanzas: `finanzas.leer`, `finanzas.facturar`, `finanzas.cobranza`, `finanzas.cxp`, `finanzas.activos`, `finanzas.reversar`, `finanzas.configurar` y `finanzas.politica_pagos_manuales`; en Caja `logistica.caja`. La asignación a roles vive en `apps/api/src/roles-propuestos.js:27-37`.

- **Finanzas**: todo lo anterior salvo la política de pagos manuales. **Dirección**: «Pagos y costos» y, desde CAP-07 (2026-11-27), «Política de nómina»; sigue sin `finanzas.politica_pagos_manuales`, pendiente de David (`apps/api/src/roles-propuestos.js:33-37`; `apps/api/test-erp/finanzas-facultad-autoconcesion.test.js:145-146`). Coordinación y técnico reciben 403 en todas las lecturas (`apps/api/test-erp/finanzas.test.js:55`, `:60`).
- **Quien registra un pago manual**: persona interna con `finanzas.leer` y la concesión `payments.manual.record` en su contexto; un contexto de recepción solo registra para su cliente (`apps/api/src/modulos/finanzas.js:590-591`).
- **Quien acredita un saldo por decidir**: necesita `finanzas.cobranza` y `finanzas.facturar` (`apps/api/src/modulos/finanzas.js:55`, AUD-74).
- **Caja**: `logistica.caja` registra y entrega efectivo; `finanzas.cobranza` lo recibe, concilia y reabre (`apps/api/src/modulos/logistica/comandos-caja.js:22`, `:71`, `:99`, `:139`).
- **Dirección y asistente de dirección** autorizan excedentes de CxP como «otra persona» con `finanzas.cxp` (véase §10, duda 3). Los puestos de cada rol son de roles; no se verificaron contra ACC-05.

## 3. Escenarios de usuario

Cada uno cita la prueba de la que se derivó.

- **E1. Registrar un pago.** Efectivo o transferencia (con referencia), fecha no futura, con aplicaciones o sin ellas (`apps/api/test-erp/finanzas.test.js:81`).
- **E2. Anticipo sin aplicar.** Un pago sin aplicar se aplica por antigüedad (FIFO) al aprobar la siguiente orden del cliente (`apps/api/test-erp/finanzas.test.js:174`).
- **E3. Aplicar el remanente de un pago.** Solo cobranza; no excede el saldo del cargo ni el remanente (`apps/api/test-erp/finanzas-folios-aplicaciones.test.js:88`).
- **E4. Reversar un pago.** Con motivo y `finanzas.reversar`; 409 `EFECTIVO_CONCILIADO` mientras la custodia de Caja esté conciliada; la base repite la regla (`apps/api/test-erp/finanzas-efectivo-conciliado.test.js:61`, `:139`).
- **E5. Notas de crédito y de cargo.** Con `finanzas.facturar`; la de crédito no excede el saldo; la de cargo vence en hoy + días de crédito del cliente (`apps/api/test-erp/finanzas.test.js:198`).
- **E6. Estado de cuenta.** Movimientos con signo, saldo corrido y el invariante saldo final = saldo inicial + Σ movimientos (`apps/api/test-erp/finanzas.test.js:233`).
- **E7. Saldo por decidir.** El saldo de una orden cancelada antes de producción sin decisión sale de los vencidos y de los tramos y se muestra aparte; el total sigue siendo tramos + por decidir (`apps/api/test-erp/finanzas-vencidos-por-decidir.test.js:95`; `apps/api/test-erp/ingreso-por-decidir.test.js:44-54`).
- **E8. «Se cobra» y «se acredita».** «Se cobra» vuelve el saldo a la cartera; «se acredita» emite la nota por el saldo y pide cobranza y facturar (`apps/api/test-erp/finanzas-decision-acreditar.test.js:75`).
- **E9. Revertir «se cobra».** Una sola vez y solo sin movimientos posteriores; «se acredita» no se revierte (`apps/api/test-erp/finanzas-decision-reversion.test.js:71`; `apps/api/test-erp/finanzas-decision-movimientos.test.js:143`).
- **E10. Cobranza.** Un caso por cliente y gestiones del catálogo `tipos_gestion_cobranza`; no envía nada (`apps/api/test-erp/finanzas.test.js:269`).
- **E11. Aviso de vencidos.** La tarea `finanzas.vencidos` crea el aviso `finanzas.vencido` una vez por cliente y día; viene apagada (`apps/api/src/modulos/finanzas.js:573-576`, `apps/api/src/planificador.js:18`, `:54`).
- **E12. Factura de proveedor a tres vías.** Se captura contra una OC enviada, parcial, recibida o cerrada; lo que excede la tolerancia exige autorización de otra persona (`apps/api/test-erp/cxp-tres-vias.test.js:70`, `:94`).
- **E13. Excedente que sube o baja.** Al amparar recepciones, anular otra factura de la OC o corregir una recepción se recalcula; una factura pagada por encima de lo autorizado deja una marca (`apps/api/test-erp/cxp-excedente-recalculo.test.js:102`; `apps/api/test-erp/cxp-excedente-pagada.test.js:113`).
- **E14. Pago a proveedor.** Aplicaciones, anticipo, reverso con motivo y anulación solo sin pagos (`apps/api/test-erp/finanzas-fase2.test.js:192`).
- **E15. Rentabilidad, valuación y activos.** Rentabilidad con material de Inventarios y mano de obra de Destajo; valuación igual a Inventarios; depreciación (`apps/api/test-erp/finanzas-fase2.test.js:294`, `:320`, `:368`).
- **E16. Cancelar con anticipo.** Antes de producción, el anticipo se desaplica y sale la nota por el total; con pago aplicado por una persona queda por decidir; en producción no se toca (`apps/api/test-erp/finanzas-anticipo-cancelacion.test.js:60`, `:98`, `:152`).
- **E17. Efectivo en custodia.** Se registra, se entrega, la recibe Finanzas con conteo, se concilia contra un pago y puede reabrirse con motivo (`apps/api/test-erp/finanzas-efectivo-conciliado.test.js:88`; `tests/erp-caja-dinero.e2e.mjs:103`).
- **E18. Anticipo del 10 %.** Lo registra Recepción, lo valida o rechaza Caja; el rechazo reversa el pago y avisa a quien tiene `finanzas.reversar` (`apps/api/test-erp/captura-c2-pago-anticipado.test.js:48`, `:116`).
- **E19. Facultad de pago manual.** Se concede o retira por contexto; autoconcederse se bloquea mientras la regla esté encendida (`apps/api/test-erp/finanzas-facultad-autoconcesion.test.js:64`, `:96`).

## 4. Requisitos

### 4.1 Cargos, saldos y estados
- **FIN-FR-001.** El saldo de un cargo es su importe menos aplicaciones y notas de crédito; no se almacena (`apps/api/src/dominio/finanzas.js:12-27`).
- **FIN-FR-002.** Estado del cargo: pagado (saldo 0), vencido (saldo > 0 y vencimiento anterior a hoy en la fecha del laboratorio) o corriente.
- **FIN-FR-003.** Estado del pago: aplicado, parcial, sin_aplicar o reversado; el remanente es 0 si está reversado.
- **FIN-FR-004.** Un cargo con saldo de una orden cancelada antes de producción, sin decisión de cobranza, se marca «por decidir»: aparte, fuera de vencidos y tramos (`apps/api/src/modulos/finanzas.js:69-75`); `contadores` lo cuenta en `cargos_abiertos` pero no en vencidos (`apps/api/src/modulos/finanzas.js:173`).
- **FIN-FR-005.** Los tramos del aging salen del ajuste `finanzas.aging`: de 1 a 8 enteros de 1 a 3650, estrictamente crecientes; [30, 60, 90] da Corriente, 1–30, 31–60, 61–90 y Más de 90 (`apps/api/src/ajustes/finanzas.js:16-18`). Sin ajuste, el ejemplo viene de la semilla (`apps/api/src/semillas/070_finanzas.js:13`).
- **FIN-FR-006.** Un cargo es de tipo `orden` o `nota_cargo`; importe positivo en MXN, `due_date >= issued_on`, y solo el de orden lleva `order_id`; un solo cargo por orden; los cargos no se modifican (`apps/api/migrations/024_cxc.sql:27-44`).
- **FIN-FR-007.** Folios `CAR-` para cargos de orden y `NCA-` para notas de cargo (`apps/api/migrations/024_cxc.sql:40-43`), `PAG-` para pagos (`apps/api/migrations/024_cxc.sql:83`), `NCR-` para notas de crédito (`apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql:81-82`). Los folios `NC-` anteriores no se renombran; la función `credit_folio()` de `024_cxc.sql:57-58` aún genera `NC-` (véase §10, duda 6).
- **FIN-FR-008.** Las notas de crédito llevan razón de 1 a 500 caracteres (`apps/api/migrations/024_cxc.sql:47-61`).

### 4.2 Pagos
- **FIN-FR-010.** Solo efectivo o transferencia; la transferencia exige referencia; la fecha no puede ser futura, 422 `FECHA_FUTURA` (`apps/api/src/modulos/finanzas.js:595`; `apps/api/migrations/024_cxc.sql:67-72`).
- **FIN-FR-011.** Sin la concesión `payments.manual.record` en un contexto interno propio, 403 `FACULTAD_PAGO_REQUERIDA`; un contexto de recepción solo registra para su cliente, `CLIENTE_FUERA_DE_CONTEXTO` (`apps/api/src/modulos/finanzas.js:590-591`). Los contextos internos son `lab_admin`, `lab_staff` y `technician` (`apps/api/src/modulos/finanzas.js:32`).
- **FIN-FR-012.** Las aplicaciones validan: el cargo es del cliente (`CARGO_AJENO`), no excede su saldo (`APLICACION_EXCEDE_SALDO`) ni el pago (`APLICACION_EXCEDE_PAGO`) (`apps/api/src/dominio/finanzas.js:73-89`). Aplicar sobre un pago reversado responde 409 `PAGO_REVERSADO` (`apps/api/src/modulos/finanzas.js:624`).
- **FIN-FR-013.** Reversar exige `finanzas.reversar` y motivo; `YA_REVERSADO` si ya lo está; `EFECTIVO_CONCILIADO` si el efectivo de Caja sigue conciliado; el reverso notifica `finanzas.pago_reversado` (`apps/api/src/modulos/finanzas.js:652`, `:659`, `:673`; `apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql:70-78`).
- **FIN-FR-014.** Un pago lleva comprobantes: leer con `finanzas.leer`, subir con `finanzas.cobranza`, quitar con `finanzas.reversar`.
- **FIN-FR-015.** Un pago sin aplicar se reparte por antigüedad al aprobar la siguiente orden del cliente (`apps/api/test-erp/finanzas.test.js:174-196`).
- **FIN-FR-016.** Un cargo «por decidir» admite aplicación manual; la pantalla de pagos lo omite al «Distribuir automáticamente» (AUD-94) (`apps/api/test-erp/finanzas-decision-movimientos.test.js:180-201`; `apps/web/src/components/finanzas/Pagos.jsx:48-66`).

### 4.3 Notas y decisiones
- **FIN-FR-020.** Nota de crédito y nota de cargo piden `finanzas.facturar` y son documentos internos sin efecto fiscal; la de cargo exige el ajuste `finanzas.credito`.
- **FIN-FR-021.** La nota de crédito no excede el saldo del cargo, 409 `NOTA_EXCEDE_SALDO` (`apps/api/src/modulos/finanzas.js:695`).
- **FIN-FR-022.** La decisión de cobranza solo procede sobre un cargo «por decidir» (409 `NO_POR_DECIDIR`, `apps/api/src/modulos/finanzas.js:740`). «Se cobra» pide `finanzas.cobranza`; «se acredita» pide además `finanzas.facturar` (403 `NO_AUTORIZADO`, `apps/api/src/modulos/finanzas.js:729-731`) y emite la nota por todo el saldo. Bitácora `por_decidir_se_cobra` o `por_decidir_se_acredita` (`apps/api/src/modulos/finanzas.js:764`). La base repite las guardas (`apps/api/migrations/069_decision_cobranza_por_decidir.sql:38-68`).
- **FIN-FR-023.** Revertir «se cobra» pide `finanzas.cobranza` y motivo; una sola vez (`YA_REVERTIDA`), sin movimientos posteriores (`MOVIMIENTOS_POSTERIORES`); «se acredita» responde `NO_REVERSIBLE` (`apps/api/src/modulos/finanzas.js:802-811`); bitácora `decision_cobranza_revertida` (`apps/api/src/modulos/finanzas.js:816`). Tras revertir, una nueva decisión crea otra ronda (`apps/api/migrations/070_reversion_decision_cobranza.sql:47-51`).
- **FIN-FR-024.** Una nota de cargo vence hoy + días de crédito del cliente o `dias_credito_default` (`apps/api/src/modulos/finanzas.js:835-836`).

### 4.4 Cobranza y estados de cuenta
- **FIN-FR-030.** Un caso por cliente con prioridad y responsable, folio `COB-`, revisión +1 (`apps/api/migrations/029_finanzas.sql:22-42`); `RESPONSABLE_INVALIDO` y `REVISION_CAMBIO` (`apps/api/src/modulos/finanzas.js:859`, `:865-872`).
- **FIN-FR-031.** Cada gestión usa un tipo del catálogo (`TIPO_GESTION_INVALIDO`), resultado pendiente, promesa o incobrable, y fecha válida (`FECHA_INVALIDA`) (`apps/api/src/modulos/finanzas.js:897-900`); no envía mensajes.
- **FIN-FR-032.** La tarea `finanzas.vencidos` se evalúa a mano con `finanzas.cobranza` o por el planificador; viene apagada (`apps/api/src/modulos/finanzas.js:573-576`, `apps/api/src/planificador.js:18`, `:54`).
- **FIN-FR-033.** El estado de cuenta con `desde > hasta` responde 400 (`apps/api/src/modulos/finanzas.js:372`). `/cargos` también busca por dentista solicitante; es un filtro de lectura, no un descuento (`apps/api/src/modulos/finanzas.js:342`, `:348`).

### 4.5 Cuentas por pagar
- **FIN-FR-040.** La factura se captura contra una OC enviada, parcial, recibida o cerrada (409 `OC_NO_FACTURABLE`) con fecha no futura (422 `FECHA_FUTURA`); `amount > 0`, MXN, `credit_days` de 0 a 365 y `due_date = invoice_date + credit_days` (`apps/api/migrations/034_finanzas_cxp.sql:37-39`). Los días salen de `dias_por_proveedor[código]` o `dias_credito_default`; sin ajuste, 409 `CONFIGURACION_PENDIENTE`.
- **FIN-FR-041.** Una recepción ampara una sola factura vigente (409 `RECEPCION_YA_FACTURADA`) y debe ser de la OC (422 `RECEPCION_AJENA`) (`apps/api/migrations/034_finanzas_cxp.sql:91-100`).
- **FIN-FR-042.** Conciliación a tres vías: la factura guarda `order_total`, `received_value`, `invoiced_before`, `tolerance_pct` y `excess`; `excess = round(greatest(0, importe − recibido×tol, …), 2)` con `tol = 1 + tolerancia/100`. `tolerancia_factura_pct` viene vacía: sin ella toda diferencia cuenta (`apps/api/migrations/074_conteos_calidad_cxp_excedente.sql:169-175`; `apps/api/src/modulos/finanzas-cxp.js:39-62`).
- **FIN-FR-043.** El excedente sin autorizar no se paga (409 `EXCEDENTE_SIN_AUTORIZACION`). Lo autoriza otra persona con `finanzas.cxp` y motivo, `POST /api/v1/finanzas/cxp/facturas/:id/autorizacion-excedente`, comando `autorizarExcedenteFactura` (`apps/api/src/modulos/finanzas-cxp.js:482-522`); errores `YA_ANULADA`, `SIN_EXCEDENTE`, `YA_AUTORIZADA`, `AUTORIZA_OTRA_PERSONA`. La regla «otra persona» (`apps/api/migrations/074_conteos_calidad_cxp_excedente.sql:192-205`) se apaga con `excedente_autoriza_otra_persona`; apagarla exige `finanzas.politica_pagos_manuales` (403 `APAGAR_REGLA_NO_AUTORIZADO`) y queda auditada como `excedente_autorizado_con_regla_apagada` (`apps/api/src/modulos/ajustes.js:23-32`; `apps/api/src/modulos/configuracion.js:853`).
- **FIN-FR-044.** Una autorización cubre un excedente: PK `(laboratory_id, invoice_id, authorized_excess)` y vale el mayor cubierto (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql:96-104`). `recalcularExcedentes` corre al amparar, al anular otra factura de la OC y al corregir una recepción; el excedente puede subir o bajar (`apps/api/src/modulos/finanzas-cxp.js:92-154`; `apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql:63-92`). Si sube, avisa `finanzas.excedente_subio` (advertencia, a `finanzas.cxp`, sin importes). Amparar recepciones: `POST /facturas/:id/recepciones`, `ampararRecepcionesFactura` (`apps/api/src/modulos/finanzas-cxp.js:529-576`).
- **FIN-FR-045.** Anular una factura exige que no tenga pagos aplicados (`FACTURA_CON_PAGOS`, `apps/api/migrations/034_finanzas_cxp.sql:66-79`); se anula una sola vez.
- **FIN-FR-046.** El pago a proveedor y su aplicación piden `finanzas.cxp`; reversarlo pide el permiso `finanzas.reversar` y la autorización `finanzas.cxp`, una sola vez (`apps/api/src/modulos/finanzas-cxp.js:663-688`). Aplicar valida `SALDO_INVALIDO`, `FACTURA_AJENA`, `FACTURA_ANULADA`, `EXCEDE_*` y `PAGO_REVERSADO` (`apps/api/src/modulos/finanzas-cxp.js:638-660`). Quien tiene `finanzas.cxp` o `inventario.costos` ve precios de compra; con solo `finanzas.leer` van vacíos y `precios_visibles: false` (`apps/api/src/modulos/finanzas-cxp.js:26`, AUD-40).
- **FIN-FR-047.** El folio del proveedor es único entre facturas vigentes por `upper(btrim)`; `FOLIO_PROVEEDOR_DUPLICADO` (`apps/api/migrations/034_finanzas_cxp.sql:52`; `apps/api/src/modulos/finanzas-cxp.js:408-477`). Folios internos `FP-` y `PP-` (`apps/api/migrations/034_finanzas_cxp.sql:55-64`, `:122-125`).
- **FIN-FR-048.** Marca «pagada por encima de lo autorizado»: una factura que se paga con excedente mayor que lo cubierto deja una marca inmutable; el estado `autorizacion_posterior` es pendiente, autorizada o `ya_no_se_requiere` (`apps/api/migrations/079_factura_pagada_sobre_autorizado.sql:15-65`).
- **FIN-FR-049.** Una OC con factura vigente no se cancela, 409 `OC_CON_FACTURA` (`apps/api/migrations/074_conteos_calidad_cxp_excedente.sql:226-235`).

### 4.6 Análisis
- **FIN-FR-050.** Un solo cálculo de ingreso neto para Inteligencia, Dentistas y Rentabilidad (AUD-25): cada cargo en su fecha de emisión, cada nota en la suya, sin reexpresar periodos (`apps/api/src/dominio/ingreso-neto.js:1-5`).
- **FIN-FR-051.** La orden cancelada antes de producción sale de las ventas en todos los periodos (R-194) y se informa aparte; la cancelada en producción cuenta como venta (AUD-37, D27) (`apps/api/src/dominio/ingreso-neto.js:6-12`). «Antes o en producción» es la existencia de unidades de producción (`apps/api/src/dominio/ingreso-neto.js:13-15`).
- **FIN-FR-052.** «Se cobra» es venta desde la fecha de la decisión; la reversión resta en la suya; una nota posterior resta y un reverso de pago posterior suma, hasta lo aplicado antes de la decisión (AUD-71, AUD-81, AUD-83) (`apps/api/src/dominio/ingreso-neto.js:26-38`).
- **FIN-FR-053.** DSO = round((saldo − por decidir) ÷ ingreso × días, 1); nulo si el ingreso es 0; en cualquier corte la cancelada antes de producción queda fuera (AUD-67) (`apps/api/test-erp/ingreso-dso-cortes.test.js:46-58`).
- **FIN-FR-054.** Rentabilidad por orden: `margen = ingreso − material − mano de obra`, solo si ambos costos están completos; si no, `margen` nulo con `motivos`; `margen_pct` redondeado a un decimal (`apps/api/src/dominio/rentabilidad.js:32-34`). Material con el método `inventario.costeo`; mano de obra de la corrida de nómina; sin prorrateo (`apps/api/src/dominio/rentabilidad.js:8`, `:22-31`).
- **FIN-FR-055.** Visibilidad (DEC-5): ingreso con `finanzas.leer` u `ordenes.economia`; material con `inventario.costos` y método configurado; mano de obra con `nomina.leer`; sin ellos, `restringido` (`apps/api/src/dominio/rentabilidad.js:37-47`).
- **FIN-FR-056.** Costo de canceladas y costo posterior a la cancelación en producción se informan aparte, con fecha efectiva de cada costo (AUD-38, AUD-57, AUD-70) (`apps/api/src/dominio/rentabilidad.js:286-313`).
- **FIN-FR-057.** Rutas de rentabilidad: `GET /api/v1/finanzas/rentabilidad/ordenes`, `/ordenes/:orderId` y `/unidades`; foto en caché compartida con `actualizar=1` para exacta; 409 `ORDEN_CANCELADA` en el desglose de una cancelada antes de producción (`apps/api/src/modulos/finanzas-analisis.js:90-135`).
- **FIN-FR-058.** Valuación: `GET /api/v1/finanzas/inventario/valuacion`, mismas posiciones que Inventarios; 403 `NO_AUTORIZADO` sin permiso de costos; 409 `CONFIGURACION_PENDIENTE` sin método `inventario.costeo` (`apps/api/src/modulos/finanzas-analisis.js:138-177`).
- **FIN-FR-059.** Activos: `GET /api/v1/finanzas/activos` exige `equipos.leer`; sin `finanzas.depreciacion` devuelve `configuracion_pendiente` y no calcula; con ajuste, línea recta o saldos decrecientes (`apps/api/src/modulos/finanzas-analisis.js:181-213`). Finanzas no calcula la reposición: el comentario del módulo dice que la recomendación es la de Equipos, con sus umbrales `equipos.vida_util` (`apps/api/src/modulos/finanzas-analisis.js:20-22`).

### 4.7 Configuración
- **FIN-FR-060.** Los ajustes `finanzas.aging`, `estimaciones_flujo`, `cxp`, `depreciacion` y `credito` y `comercial.pago_anticipado` se leen con `configuracion.leer` o `finanzas.leer` y se escriben con `configuracion.gestionar` o `finanzas.configurar` (`apps/api/src/ajustes/finanzas.js:4-53`, `apps/api/src/ajustes/base.js:46-50`).
- **FIN-FR-061.** `finanzas.credito` (días por defecto 30, avisar tope, bloquear con vencido) se carga al instalar (`apps/api/src/ajustes-fabrica.js:25`).

### 4.8 Caja (custodia de efectivo)
- **FIN-FR-070.** Comandos bajo `/api/v1/logistica/caja`: `registrarEfectivo` (`logistica.caja`, folio `CJ-`), `entregarEfectivo` (`/:id/entrega`), `recibirEfectivo` (`/:id/recepcion`, `finanzas.cobranza`), `conciliarEfectivo` (`/:id/conciliacion`) y `reabrirConciliacionEfectivo` (`/:id/reapertura`) (`apps/api/src/modulos/logistica/comandos-caja.js:22`, `:53`, `:71`, `:99`, `:139`). Estados: en_custodia, entregado, recibido, diferencia, conciliado (`apps/api/migrations/028_logistica.sql:464-529`). La custodia no es un pago.
- **FIN-FR-071.** Quien recibe no es quien entregó (`SEGREGACION_FUNCIONES`); una diferencia exige motivo y avisa `logistica.caja_diferencia` (`apps/api/src/modulos/logistica/comandos-caja.js:77-79`, `:85`).
- **FIN-FR-072.** Conciliar vincula la custodia con un pago existente: `PAGO_YA_VINCULADO`, `CLIENTE_DISTINTO`, `PAGO_NO_VALIDO`, `IMPORTE_DISTINTO`, `PAGO_ANTERIOR` (`apps/api/src/modulos/logistica/comandos-caja.js:98-126`). No exige la misma orden ni el mismo mensajero (`apps/api/src/modulos/logistica/comandos-caja.js:113-116`).
- **FIN-FR-073.** Reabrir la conciliación pide motivo de hasta 500 caracteres y avisa `logistica.conciliacion_reabierta` a `finanzas.cobranza`, salvo a quien reabre (`apps/api/src/modulos/logistica/comandos-caja.js:128-160`; `apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql:20-29`). Reabrir y conciliar no tienen segregación.
- **FIN-FR-074.** Con la custodia conciliada, el pago no se reversa por API (`EFECTIVO_CONCILIADO`, `apps/api/src/modulos/finanzas.js:659`) ni por base (`apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql:70-78`); el anticipo también (`apps/api/src/dominio/pago-anticipado.js:139-141`).
- **FIN-FR-075.** `evaluarAlertasLogistica`, `POST /api/v1/logistica/alertas/evaluacion` (`logistica.operar`) (`apps/api/src/modulos/logistica/comandos-caja.js:165-197`).

### 4.9 Anticipo del 10 %
- **FIN-FR-080.** El descuento es `round(total × pct / 100, 2)` con `pct` de `comercial.pago_anticipado`, sin valor de fábrica: sin él, `SIN_PORCENTAJE` (`apps/api/src/dominio/pago-anticipado.js:38`, `:69`, `:89`).
- **FIN-FR-081.** «Sin adeudo» es ningún cargo con saldo, venza o no; si hay, 422 `ADEUDO` (`apps/api/src/dominio/pago-anticipado.js:29-32`, `:74`).
- **FIN-FR-082.** Rutas: `GET /api/v1/captura/ordenes/:id/pago-anticipado`, `POST /api/v1/captura/ordenes/:id/anticipo`, `GET /api/v1/finanzas/anticipos?estado=por_validar|validado|rechazado` (máximo 200), `POST /api/v1/finanzas/anticipos/:id/validacion` y `/rechazo` con motivo de hasta 500 (`apps/api/src/modulos/captura-anticipo.js:17-48`).
- **FIN-FR-083.** Errores de registro: `FACULTAD_PAGO_REQUERIDA`, `CLIENTE_FUERA_DE_CONTEXTO`, `ORDEN_CERRADA`, `EN_PRODUCCION`, `COTIZACION_CAMBIO`, `SIN_COTIZACION`, `ANTICIPO_EXISTENTE`, `COTIZACION_DESACTUALIZADA`, `ANTICIPO_NO_CUBRE`, `FECHA_FUTURA` (`apps/api/src/dominio/pago-anticipado.js:82-104`).
- **FIN-FR-084.** Revisado una vez (`ANTICIPO_YA_REVISADO`); el rechazo crea contramovimientos, reversa el pago y avisa `finanzas.anticipo_rechazado` a `finanzas.reversar`; tras un rechazo se puede registrar otro (R-251) (`apps/api/src/dominio/pago-anticipado.js:131-156`).
- **FIN-FR-085.** La orden con el anticipo del sistema se cancela así: antes de producción se desaplica y sale `NCR-` por el total; con pago aplicado por una persona queda por decidir (D28); en producción no se toca (D27); Coordinación no ve el importe de la nota (DEC-5) (`apps/api/test-erp/finanzas-anticipo-cancelacion.test.js:60`, `:98`, `:152`, `:178`). Ruta `POST /api/v1/tablero/ordenes/:id/cancelacion`.
- **FIN-FR-086.** La base impide un cargo de orden incompatible con la incorporación nativa (`CARGO_INCOMPATIBLE`) (`apps/api/migrations/225_anticipo_orden.sql:51-68`).

### 4.10 Facultades de pago manual
- **FIN-FR-090.** Permisos `payments.manual.record` y `payments.manual.delegate` (`apps/api/migrations/004_manual_payment_grants.sql:1-42`; `apps/api/src/manual-payment-grants.js:8`).
- **FIN-FR-091.** Rutas: `GET /api/v1/manual-payment-grants`, `GET /:contextId`, `POST /:contextId` con `Idempotency-Key` y cuerpo `{contract_version:'1', permission, enabled, expected_revision}`; `GET /api/v1/manual-payment-grant-operations/:key`. Errores: `NO_AUTORIZADO`, `DESTINATARIO_NO_AUTORIZADO`, `OPERACION_REUTILIZADA`, `REVISION_CAMBIO` (`apps/api/src/manual-payment-grants.js:58-125`).
- **FIN-FR-092.** Con la regla `facultades.pago_manual` / `prohibir_autoconcesion` encendida, nadie se concede a sí mismo la facultad (`AUTOCONCESION_NO_PERMITIDA`); apagada, queda la bitácora `autoconcesion_con_regla_apagada`; la base repite la guarda (`apps/api/src/manual-payment-grants.js:14-18`, `:93-95`, `:110-111`; `apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql:106-116`).
- **FIN-FR-093.** `GET` y `POST /api/v1/configuracion/facultades/pago-manual`: apagar o encender pide `configuracion.gestionar` con `{expected_revision, activa, reason ≤500}`; apagar exige además `finanzas.politica_pagos_manuales`; `REVISION_CAMBIO` (`apps/api/src/modulos/configuracion.js:833-865`).

### 4.11 Corrección de recepciones y consumos
- **FIN-FR-100.** `inventario.ajustar` permite `corregirCaptura` y `corregirConsumo` con folio `COR-nnnnn`; la vista `inventory_purchase_receipt_lines_net` descuenta lo corregido; los errores son `CAPTURA_NO_CORREGIBLE`, `CORRECCION_EXCEDE`, `CORRECCION_TOTAL_REQUERIDA`, `CONSUMO_JUSTIFICA_SUSTITUCION` (la vista y `CORRECCION_EXCEDE`: `apps/api/migrations/051_correcciones_oc_consumos.sql`; los demás errores y el folio: `apps/api/src/modulos/inventarios/correcciones.js:218-298`, `:240`, `:314`).
- **FIN-FR-101.** Corregir una recepción hace que CxP recalcule el excedente y avise `finanzas.recepcion_corregida`; la factura no cambia: la devolución al proveedor (D16) no está construida (`apps/api/test-erp/correccion-oc-consumos.test.js`).

### 4.12 Planificador y usuario del sistema
- **FIN-FR-110.** Existe `users.system_kind = 'planificador'`, que no inicia sesión, y la base protege su fila (`USUARIO_SISTEMA`) (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql:18-49`).
- **FIN-FR-111.** `scheduler_settings_versions.tasks` guarda hasta 4096 bytes; `NULL` significa «las tres tareas de entonces» (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql:53-56`). Hoy hay cinco tareas apagadas de fábrica: equipos.alertas, finanzas.vencidos, inteligencia.pronostico, logistica.alertas, ordenes.sin_avance (`tests/erp-avisos-cxp-planificador.e2e.mjs:152-181`).

### 4.13 Pantallas web
- **FIN-FR-120.** Estructura de pantallas según `docs/specs/SPEC-FINANZAS.md` (2026-12-03): cinco vistas (Cuentas por cobrar, Pagos, Estados de cuenta, Compras y pagos a proveedores, Rentabilidad), «Más» (Nómina, Activos y reposición, Configuración) y Resumen en ventana, sin panel lateral; la valuación del inventario vive en Inventarios (D-F5). La autoridad de permisos queda en el servidor (la web recibe banderas como `puede.reversar_cxp`, `apps/web/src/components/finanzas/ComprasCxP.jsx`).
- **FIN-FR-121.** Cobranza muestra el aviso de que no envía mensajes (`apps/web/src/components/finanzas/Cobranza.jsx:97`); Pagos sube comprobantes con `entidad: 'pago'` (`apps/web/src/components/finanzas/Pagos.jsx:158`).
- **FIN-FR-122.** CxP web: excedente que autoriza otra persona y tolerancia sin valor (`apps/web/src/components/finanzas/ComprasCxP.jsx:270-272`, `:906`).
- **FIN-FR-123.** El aviso «Anticipos por validar» se muestra a `logistica.caja` o `finanzas.cobranza` y solo si hay elementos (`apps/web/src/components/logistica/AnticiposCaja.jsx:13-19`).
- **FIN-FR-124.** Textos que pide el laboratorio y no hay: la web avisa que el porcentaje del pago anticipado lo da el laboratorio y que ninguna orden recibe descuento mientras tanto (`apps/web/src/components/captura/AnticipoCotizacion.jsx:33-34`).

### 4.14 Comportamientos que fijan las pruebas y la web (completado 2026-11-27)
- **FIN-FR-125.** Dirección ve en la bitácora de CxP el saldo, las facturas y los pagos, pero no `ordered_value`, `received_value`, `difference` ni los conceptos comprometido, recibido sin factura y por conciliar (`importes_ocultos`, AUD-40/DEC-5); `finanzas.cxp` recibe 403 en valuación, kardex, costos de lote y compras de Inventarios (`apps/api/test-erp/cxp-precios.test.js:121-172`).
- **FIN-FR-126.** La auditoría `excedente_factura_recalculado` lleva `sube` y `motivo` y no lleva importes; el aviso `finanzas.recepcion_corregida` tampoco. Las facturas anteriores a la 074 no se recalculan: solo avisan «La factura {folio} no cambia: revisa su conciliación» (`apps/api/test-erp/cxp-excedente-vigente.test.js:106-146`).
- **FIN-FR-127.** Un excedente nuevo exige autorizar de nuevo; `YA_AUTORIZADA` también lo aplica la base; una anulación recalcula solo las facturas registradas después (`invoiced_before`) (`apps/api/test-erp/cxp-excedente-vigente.test.js:157-216`).
- **FIN-FR-128.** Autorizar sin motivo da 400 y un lector con solo `finanzas.leer` da 403; con tolerancia de 1 %, 3100.00 contra 3086.43 da excedente 0.00 y 3200.00 da 82.71 (`apps/api/test-erp/cxp-tres-vias.test.js:89-103`, `:165-172`).
- **FIN-FR-129.** La decisión de cobranza limita el motivo a 500 caracteres, rechaza campos extra, devuelve 409 `SALDO_CAMBIO` con saldo desactualizado, es idempotente por clave y la base impone `NO_AUTORIZADO`, `NO_POR_DECIDIR`, `DECISION_INVALIDA` y una sola ronda `se_cobra`; revertir devuelve el cargo a «por decidir» y conserva ambas decisiones (`apps/api/test-erp/finanzas-decision-cobranza.test.js:94-224`).
- **FIN-FR-130.** Al cancelar una orden con anticipo, la nota es `NCR-nnnnn` por el total del cargo, los contramovimientos son negativos y los hace quien canceló, la revisión de cuenta sube 1 y la auditoría `orden_cancelada` lleva `anticipos_desaplicados` y `credit_note`; en la rama mixta no hay nota y el estado queda `por-decidir`; un anticipo ya reversado no se desaplica de nuevo; Coordinación no ve el importe de la nota (`apps/api/test-erp/finanzas-anticipo-cancelacion.test.js:64-198`).
- **FIN-FR-131.** El rol de ejecución solo tiene SELECT/INSERT en las tablas de cobranza y UPDATE limitado a `priority`, `responsible_id` y `revision`; las autorizaciones de excedente son inmutables (`apps/api/src/privilegios/029_finanzas.js:5-7`, `apps/api/src/privilegios/034_finanzas_cxp.js:5-9`).
- **FIN-FR-132.** La web suma importes en centavos enteros con máximo de 12 dígitos y `distribuirFifo` no propone importes para cargos `por_decidir` (AUD-94); un resultado incierto reutiliza la misma clave de idempotencia y un 4xx usa clave nueva (`apps/web/src/components/finanzas/dinero.js:6-39`, `apps/web/src/components/finanzas/useComando.js`).
- **FIN-FR-133.** El margen de una UP usa solo costos reales o las estimaciones de `finanzas.estimaciones_flujo`; una UP «en riesgo» no suma demora y sin configuración el valor es nulo (H-72) (`apps/web/src/components/finanzas/economiaFlujo.js:11-25`).
- **FIN-FR-134.** Cuentas por cobrar ofrece «Avisar saldos vencidos» solo con `finanzas.cobranza`; «Decidir» y revertir «se cobra» viven en Cuentas por cobrar › Antigüedad y la nota de crédito en Pagos › Notas (SPEC-FINANZAS D-F4); insignia «Excede límite»; las listas se truncan a 500 con aviso (H-51) (`apps/web/src/components/finanzas/CuentasPorCobrar.jsx`, `Aging.jsx`).
- **FIN-FR-135.** Notas: el importe de la nota de crédito no pasa del saldo, el motivo es obligatorio (máx. 500) y se envía `expected_account_revision`; la nota de cargo no aplica anticipos y vence hoy más los días de crédito del cliente o `dias_credito_default` (`apps/web/src/components/finanzas/Notas.jsx:36-45`, `:121-133`).
- **FIN-FR-136.** Estados de cuenta: se imprimen en ventana aparte con escape HTML, aceptan un cliente fuera de la lista (AUD-75) y verifican que el estado cuadre (saldo neto = cargos − notas de crédito − pagos + reversos), sin mostrar la fórmula en pantalla (SPEC-FINANZAS D-F7) (`apps/web/src/components/finanzas/EstadosCuenta.jsx`).
- **FIN-FR-137.** Cada guardado de Configuración es una versión con motivo y revisión (409 `REVISION_CAMBIO`); la pantalla declara fuera de alcance (ACC-04) CFDI y RFC, IVA en facturas de proveedor y cobro distinto de efectivo y transferencia (`apps/web/src/components/finanzas/Configuracion.jsx:19-29`, `:238-244`).
- **FIN-FR-138.** El Resumen de Finanzas (ventana, SPEC-FINANZAS RF-10) muestra «Días promedio de cobro» como pendiente: la forma de medirlo no está definida por el laboratorio y no se calcula. Inteligencia avisa «No mezclar» cargado y cobrado y muestra la sección de CxP como «Restringido» sin `finanzas.cxp` ni «Pagos y costos» (`apps/web/src/components/inteligencia/Finanzas.jsx:30-36`, `:104-123`).
- **FIN-FR-139.** Activos: el plan de reposición sale de la recomendación de Equipos o del fin de vida en 24 meses o menos; no existe precio de reposición y se usa el costo histórico (`apps/web/src/components/finanzas/ActivosReposicion.jsx:35-50`, `:73-78`).
- **FIN-FR-140.** `corregirConsumo` exige corregir completa una unidad abierta (`CORRECCION_TOTAL_REQUERIDA`, 422) y da `CAPTURA_NO_CORREGIBLE` en una unidad cerrada; el costo del lote se promedia solo con lo que queda; corregir una recepción ya facturada genera `finanzas.recepcion_corregida` y no cambia el importe de la factura (`apps/api/test-erp/correccion-oc-consumos.test.js:111-330`).

### Pendientes de construir (respuestas del laboratorio sin implementar)

- **PEND-11-001.** **Pendiente de construir (respuesta del laboratorio COM.canal, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:127`):** Las compras se piden y siguen por WhatsApp: el sistema registra el pedido, la confirmación del proveedor y la factura previa, y deja adjuntar capturas e imágenes de WhatsApp. Código parcial: `apps/api/migrations/026_inventarios.sql:475-483` (estados de la orden de compra) y `apps/api/src/modulos/inventarios/abastecimiento.js:748` (envío), `:819` (recepción); sin confirmación ni factura previa.
- **PEND-11-002.** **Pendiente de construir (respuesta del laboratorio COM.alarmas, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:130`):** Alarma cuando un pedido rebasa los días habituales de su proveedor; si no hay número, el sistema no inventa uno de fábrica. Código parcial: `apps/api/src/modulos/inteligencia.js:389` (marca vencida si `expected_date` < hoy) y `apps/api/src/modulos/inventarios/abastecimiento-sql.js:66-67` (`lead_time_days` solo para sugerir reorden). Espera respuesta: días habituales por proveedor (COM-01, `:130`).
- **PEND-11-003.** **Pendiente de construir (respuesta del laboratorio COM.precios, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:131`):** Se puede capturar el precio nuevo de un proveedor con su fecha de inicio, sin cambiar el de los pedidos ya hechos. Código parcial: `apps/api/src/modulos/inventarios/abastecimiento.js:664` (edición de una orden en borrador; sin cita directa de que el pedido enviado quede congelado); sin fecha de inicio de precio nuevo.
- **PEND-11-004.** **Pendiente de construir (respuesta del laboratorio COM.devoluciones, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:133`):** La devolución o reposición queda registrada contra el pedido; el proveedor descuenta en la factura y el sistema lleva lo que se le debe a cada proveedor. Código parcial: ninguno hallado (`inventory_delivery_returns` en `apps/api/src/modulos/inventarios/custodia.js:75` es devolución de material entregado a trabajos, otro tema).
- **PEND-11-005.** **Pendiente de construir (respuesta del laboratorio COM.suplentes, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:136`):** Las aprobaciones de compras son solo de los dos directores; no se delegan ni se cubren con un suplente. Código parcial: ninguno hallado (`apps/api/src/modulos/configuracion.js:832` y `apps/api/src/instalar.js:22` solo tratan la delegación de pagos manuales).
- **PEND-11-006.** **Pendiente de construir (respuesta del laboratorio COM.esporadicas, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:137`):** Debe poder registrarse una compra que no es material de producción, fuera del almacén. Código parcial: `specs/15-inventarios/spec.md:362` (P-4, decide David) y `:323` (compras fuera del almacén); el código exige orden de compra y artículo de almacén (§9 D-6). Espera respuesta: decisión de David P-4 (compras fuera del almacén).
- **PEND-11-007.** **Pendiente de construir (respuesta del laboratorio COB.retrabajo-no-lab, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:160`, `:335`):** En un retrabajo que no es culpa del laboratorio el cliente paga el 70 % del trabajo; lo decide Calidad (ver PEND-10-001). Código parcial: `apps/api/src/ajustes/captura.js:22-23` y `shared/captura-casos.mjs:31-33` (trato `descuento` con porcentaje configurable, sin valor de fábrica).
- **PEND-11-008.** **Pendiente de construir (respuesta del laboratorio COB-05 y C11.10, `docs/PREGUNTAS-LABORATORIO.md:85`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:76`, `:411-437` (`:432`)):** Dirección o Administración asignan cada cliente a un grupo de pago, uno a la vez: «Volumen» (cobro mensual y descuento fijo aunque tenga adeudo, con el mismo porcentaje del pronto pago) o «Pago semanal» (sin descuento fijo); sin grupo rige la regla general. Al agregar o cambiar de grupo la misma pantalla muestra los días de crédito y exige confirmarlos o cambiarlos, sin valor de fábrica. Código parcial: `apps/api/migrations/021_clientes.sql:64` (`customer_profiles.credit_days`); sin grupos de pago en API, migraciones ni web (sin coincidencias de `grupo_pago`, `payment_group`).
- **PEND-11-009.** **Pendiente de construir (respuesta del laboratorio C11.7, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:429`):** Administración da `payments.manual.record` a cada recepcionista desde Configuración, como paso obligatorio del arranque del laboratorio; los roles de fábrica no cambian. Código parcial: `apps/web/src/components/configuracion/ManualPaymentGrants.jsx:6`, `apps/api/src/manual-payment-grants.js` y `apps/api/src/dominio/pago-anticipado.js:83` (403 `FACULTAD_PAGO_REQUERIDA`); falta que el arranque lo exija como paso obligatorio.
- **PEND-11-010.** **Pendiente de construir (respuesta del laboratorio C3, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:68`; `docs/PREGUNTAS-LABORATORIO.md:89`):** Si el cliente paga en efectivo no hay IVA; si paga por transferencia se agrega el IVA sobre el pago total de la orden (ver §9 D-1). Código parcial: `apps/api/migrations/024_cxc.sql:67` (método de pago al pagar); sin IVA condicionado ni regla de precio.
- **PEND-11-011.** **Pendiente de construir (respuesta del laboratorio C4, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:69`; `docs/PREGUNTAS-LABORATORIO.md:89`):** Al registrar un pago se anota la forma de pago (efectivo sin IVA o transferencia más IVA); el beneficio de cobro mensual se asigna a mano por cliente desde Configuración y el sistema no mide los 45 mil (ver PEND-11-008). Código parcial: `apps/api/migrations/024_cxc.sql:67` (columna de forma de pago) y `:72` (referencia obligatoria si no es transferencia); sin cobro mensual ni IVA.

## 5. Entidades

- CxC (024, 029, 069, 070, 073): `customer_account_state`, `charges`, `charge_credits`, `payments`, `payment_applications`, `collection_cases`, `collection_activities`, `collection_decisions`, `collection_decision_reversals`.
- CxP (034, 074, 075, 078, 079): `supplier_account_state`, `supplier_invoices`, `supplier_invoice_receipts`, `supplier_payments`, `supplier_payment_applications`, autorizaciones de excedente y `supplier_invoice_overpayment_marks`.
- Caja (028): custodia de efectivo con estados y `conciliacion_reabierta` (073).
- Anticipo (225): `order_prepayments`. Facultades (004): concesiones de pago manual.
- Fuera de Finanzas pero leídas: compras, recepciones y proveedores (Inventarios), equipos (Equipos), líneas de destajo (Producción).

## 6. Permisos

| Acción | Permiso |
|---|---|
| Leer CxC, aging, estados, pagos, notas, cobranza | `finanzas.leer` |
| Registrar pago manual | `finanzas.leer` + concesión `payments.manual.record` |
| Aplicar remanente, decidir «se cobra», revertir, casos y gestiones, evaluar vencidos | `finanzas.cobranza` |
| Reversar pago de cliente | `finanzas.reversar` |
| Notas de crédito y de cargo | `finanzas.facturar` |
| Decisión «se acredita» | `finanzas.cobranza` y `finanzas.facturar` |
| Leer CxP | `finanzas.leer` o `finanzas.cxp` |
| Capturar, autorizar, amparar, anular y pagar CxP | `finanzas.cxp` |
| Reversar pago a proveedor | `finanzas.reversar` y `finanzas.cxp` |
| Rentabilidad | `finanzas.leer` (material con `inventario.costos`, mano de obra con `nomina.leer`) |
| Valuación | `finanzas.leer` más costos de inventario |
| Activos | `finanzas.leer` o `finanzas.activos`, más `equipos.leer` |
| Registrar y entregar efectivo | `logistica.caja` |
| Recibir, conciliar y reabrir efectivo | `finanzas.cobranza` |
| Validar o rechazar anticipo | `logistica.caja` o `finanzas.cobranza` |
| Configuración de Finanzas | `configuracion.gestionar` o `finanzas.configurar` |
| Apagar «autoriza otra persona» y la regla de autoconcesión | `finanzas.politica_pagos_manuales` |

## 7. Criterios de éxito

- **CE-1.** Saldo final del estado de cuenta = saldo inicial + Σ movimientos.
- **CE-2.** Ninguna aplicación excede el saldo del cargo ni el remanente del pago, aun con dos operaciones a la vez (409 `SALDO_CAMBIO`).
- **CE-3.** Un cargo «por decidir» no suma a vencidos ni a tramos; saldo total = tramos + por decidir en todas las pantallas.
- **CE-4.** Un pago con efectivo conciliado no se reversa por API ni por base.
- **CE-5.** «Se cobra» solo se revierte sin movimientos posteriores; «se acredita» nunca.
- **CE-6.** Una factura con excedente sin autorizar no se paga por encima de lo pagable.
- **CE-7.** Sin sesión con el permiso, el servidor no responde cifras económicas.
- **CE-8.** Nada fiscal: ningún flujo calcula IVA, emite CFDI ni guarda datos fiscales.
- **CE-9.** Nadie se concede a sí mismo la facultad de pago manual con la regla encendida.

## 8. Límite con otros módulos

- **Captura y Logística**: el anticipo y la Caja se describen en §4.8 y §4.9 porque terminan en un pago de Finanzas; sus comandos viven en esos módulos. El 10 % es el único descuento comercial (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:66`, `:148`; porcentaje configurable en `:403`).
- **Nómina**: la pestaña «Nómina productiva» vive aquí y usa `nomina.leer`; su lógica es la spec 10.
- **Inventarios**: compras, recepciones, proveedores, costos, valuación y corrección de OC y consumos.
- **Dentistas**: crédito del cliente (`credit_days`) y bloqueo por vencido (`finanzas.credito.bloquear_con_vencido`).
- **Plataforma**: concesión `payments.manual.record`, planificador y avisos.

### Frontera con Equipos (rediseño de Equipos, David 2026-12-03; `docs/specs/SPEC-EQUIPOS.md`)

- **Finanzas › Activos es el único lugar** de reserva, remanente y depreciación (FIN-FR-059, FIN-FR-139). Equipos ›
  «Vida útil y costos» no los muestra: dice continuar, evaluar o reponer y cuánto costó el mantenimiento, y enlaza aquí
  («Finanzas › Activos»).
- **Finanzas enlaza de regreso** a Equipos › «Vida útil y costos» (`onNavigateModule('equipos', 'vidautil')`). La clave
  `vidautil` sustituye a `financiero`; la anterior sigue llevando a la misma vista.
- No cambian permisos (`finanzas.leer` o `finanzas.activos`, más `equipos.leer`), cálculos ni endpoints
  (`/finanzas/activos`, `/equipos/financiero`).

## 9. Diferencias con decisiones

Decisiones ya en `dev`:

| # | Decisión | Código | Cita |
|---|---|---|---|
| D-1 | C3 (2026-11-09): efectivo sin IVA, transferencia más IVA. N2: el IVA se guarda en la orden. | No hay IVA en cargos, pagos ni orden; solo la preferencia `mostrar_iva_incluido`. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:68`, `:216`; `apps/api/src/ajustes/base.js:39` |
| D-2 | C4 y C11: cobro mensual y grupos de pago por cliente. | Ninguna referencia en API, migraciones ni web. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:69`, `:218` |
| D-3 | ARR-07 / FIN-01 CFDI por API de un proveedor; ARR-08 datos fiscales. | Sin CFDI ni datos fiscales. | `apps/api/src/modulos/finanzas.js:28`; `docs/PREGUNTAS-LABORATORIO.md:260`, `:389` |
| D-4 | FIN-02: renombrar `finanzas.facturar`. Lo decide David. | Se llama `facturar` y solo autoriza notas. | `docs/PREGUNTAS-LABORATORIO.md:267`, `:394` |
| D-5 | ARR-01: saldos iniciales por mes. | Sin cargador; la vía es la nota de cargo. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:222` |
| D-6 | N7 y COM: compra que no es material de producción, fuera del almacén. | La factura exige OC y toda compra exige artículo de almacén. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:137`, `:303`; `apps/api/src/modulos/finanzas-cxp.js:421` |
| D-7 | C2/COB-04 (b): rechazo de Caja tras producción deja el cargo con descuento y saldo pendiente. | Coincide. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:407`, `:409` |
| D-8 | CAP-07: Dirección cambia la política de nómina; la de pagos manuales sigue pendiente de David. | Dirección no trae `finanzas.politica_pagos_manuales`. | `apps/api/src/roles-propuestos.js:33-37`; `apps/api/test-erp/finanzas-facultad-autoconcesion.test.js:145-146` |

Contraste con las respuestas del 2026-11-27 (todas son fuentes aún no en `dev`; no se fusionan ni se aplican):

| # | Respuesta del 2026-11-27 | Código en `dev` | Cita (fuente aún no en dev) |
|---|---|---|---|
| D-9 | ARR-01/02: saldos y anticipos iniciales en blanco (C-1). | No hay cargador; coincide con «sin carga». | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:30-31` |
| D-10 | ARR-04 y C-8: faltan los precios con IVA de la maquila de cromo cobalto y de los diseños digitales. | No hay IVA ni precio con IVA. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:32` |
| D-11 | ARR-08: los datos fiscales vienen en un Excel de ASPEL. | No hay dónde guardarlos. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:35`; `origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md` fila 12 |
| D-12 | COM-01: 10 proveedores con 30 días de crédito y pago antes del envío o contra entrega. | Solo hay días de crédito por proveedor en `finanzas.cxp`; las condiciones de pago no existen. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:64`, `:132-137`; `apps/api/src/ajustes/finanzas.js:38-43` |
| D-13 | COM-02: el material de depósito no tiene proveedor fijo. | `supplier_id` es obligatorio. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:65` **Decidido por David el 2026-11-30, DV-1130-09 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se da de alta un proveedor genérico «Depósito» y en la nota de cada compra se escribe dónde se compró, sin construcción ni migración.** |
| D-14 | COM-03: quién compra; ningún permiso distingue compra directa de compra en depósito. | No existe ese permiso. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:66`, `:132-137` |
| D-15 | COB-02: 8 clientes con crédito de 15 a 30 días (C-6). | `customer_profiles.credit_days` y `finanzas.credito` cubren el dato; falta cargarlo. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:73` |
| D-16 | COB-03: los clientes son odontólogos o laboratorios (C-5). | `customers.kind` solo admite `independent_dentist` o `clinic`. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74` |
| D-17 | COB-01: retrabajos del 3 al 5 %. | Finanzas no mide retrabajos. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:72` |
| D-18 | PAG-01: sueldo base para todos y destajo solo en producción (C-3). | Es de la spec 10. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58` |
| D-19 | DES-20: hoja de cobro de Diseño. | Sin cobro propio de Diseño. | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:91` |
| D-20 | El PR #253 (`feat/barras-conceptos`, ya en dev) no trae filas de dinero. | No aplica. | `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md` (BAR-11) |
| D-21 | COM.externos (2026-11-09): sin servicios externos ni maquila en compras ni en producción; el mantenimiento es con distribuidor o fabricante (N6). Si ya está en pantallas o semillas, se oculta o se quita. | Existe el concepto de costo de mantenimiento «Servicio externo» y semillas con «Calibración … del proveedor». Sin resolver; se presenta a David con las tres salidas de AGENTS.md (prevalece la SPEC; prevalece el código y se actualiza la SPEC; o manda el levantamiento). | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:134`, `:316-340`; `apps/api/migrations/027_equipos.sql:144`; `apps/api/src/modulos/equipos.js:38`; `apps/web/src/components/equipos/meta.js:105`; `apps/api/src/semillas/060_equipos.js:41,43` **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| D-22 | FIN-06: el registro dice en una línea que no se pide por ahora (pendiente, después) y en otra que pasa a las entregas de Arranque (costo por minuto y gastos fijos). | Existe `mano_obra_por_minuto` con valor de ejemplo en la semilla y no hay ajuste de gastos fijos. Contradicción interna del registro; sin resolver; se presenta a David con las tres salidas de AGENTS.md (prevalece la SPEC; prevalece el código y se actualiza la SPEC; o manda el levantamiento). | `docs/PREGUNTAS-LABORATORIO.md:87`, `:250`, `:265`; `apps/api/src/ajustes/finanzas.js:22-25`; `apps/api/src/semillas/070_finanzas.js:14` |

Las filas D-1 a D-6 y D-9 a D-19 son decisiones o datos todavía sin construir o sin cargar; no son errores del código. D-7 es una coincidencia. Entre las decisiones de David, `docs/DECISIONES-DISCREPANCIAS-SPEC.md` no tiene filas de Finanzas.

## 10. Dudas

1. **Depreciación.** `finanzas.depreciacion` tiene valores de ejemplo; el código lo marca como decisión del negocio (`apps/api/src/ajustes/finanzas.js:47-53`).
2. **IVA con transferencia (D-1).** La tasa no tiene valor de fábrica y la regla choca con que el cargo se congele al pasar a producción.
3. **Autoriza el excedente «otra persona».** No hay puesto ligado a esa persona; la regla solo exige que no sea quien lo capturó.
4. **Tolerancia de factura.** Viene vacía; el laboratorio no la ha fijado.
5. **Costo por minuto y gastos fijos (FIN-06).** Sin dato.
6. **Folios `NC-` frente a `NCR-`.** La migración 073 cambió el prefijo y no renombró los anteriores; se ignora si el laboratorio lo quiere.
7. **Contexto `technician` como pagador.** `technician` sigue en la lista de contextos internos (`apps/api/src/modulos/finanzas.js:32`, `:50`) y la web lo etiqueta (`apps/web/src/components/finanzas/Pagos.jsx:20`) aunque la cuenta técnico recibe 403 en las lecturas; los commits de limpieza de «marca de técnico» no lo tocaron.
8. **Cuenta del planificador.** La migración 078 define la columna y no crea la cuenta; la crean `asegurarUsuarioSistema` desde la instalación (`apps/api/src/instalar.js:106`), el migrador (`apps/api/src/migrate.js:74`) y la semilla de desarrollo (`apps/api/src/semillas/010_base_erp.js:36`). Resuelto.
9. **«Se acredita» no se revierte.** No hay decisión del laboratorio que lo confirme o lo cambie.
10. **Conciliar sin misma orden ni mismo mensajero** (`apps/api/src/modulos/logistica/comandos-caja.js:113-116`): no hay decisión.
11. **Regla de reversión (AUD-84).** Cualquier movimiento posterior la bloquea; no hay decisión sobre pagos parciales.
12. **UML.** `docs/uml/07-finanzas.md` dice `paid_on` y la web y el e2e usan `received_on`; el UML cita 65353c0.
13. **Quién paga la nómina de fábrica (resuelta).** `recepcion` no trae `nomina.pagar`; ese permiso viene en `PAGOS_Y_COSTOS` (`apps/api/src/roles-propuestos.js:9`, `:38`). Los textos que dicen «de fábrica, Recepción» están desactualizados (véase §12).

## 11. Preguntas propuestas al laboratorio (no escritas en `docs/PREGUNTAS-LABORATORIO.md`)

1. Cuando un cliente paga por transferencia, ¿el IVA se suma al total de la orden completa o solo a lo que se paga en ese momento? (D-1)
2. ¿Qué días de crédito y qué tope debe traer un cliente nuevo? Hoy el valor por defecto es 30 días. (FIN-FR-024)
3. ¿Con cuántos días de atraso un cliente pasa a cobranza y qué tramos de antigüedad quieren ver? El ejemplo es 30, 60 y 90.
4. Si una factura de proveedor no coincide con lo recibido, ¿qué diferencia aceptan sin autorización, en porcentaje? (FIN-FR-042)
5. ¿Quién autoriza los excedentes de una factura de proveedor: el director 1, el director 2 o la asistente de dirección? (FIN-FR-043)
6. ¿Cómo registran una compra de mobiliario u operativa que no pasa por el almacén o que sale de un depósito sin proveedor fijo? (D-6, D-13)
7. ¿Cuánto vale y en cuántos años se deprecia cada equipo, y quieren línea recta? (Duda 1)
8. Cuando un cliente paga y la orden se cancela después, ¿quién decide si el saldo se cobra o se acredita, y en cuántos días? (FIN-FR-022)
9. Para pagar a un proveedor «antes del envío» o «contra entrega», ¿quieren que el sistema lo recuerde en la orden de compra? (D-12)

## 12. Límites de lectura

La lectura de Finanzas está completa. Lo que sigue **no existe en `dev`** y por eso no se pudo leer:

- Rentabilidad por cliente o por producto: las rutas de rentabilidad son solo `ordenes`, `ordenes/:orderId` y `unidades`.
- Cálculo de reposición de activos dentro de Finanzas: la recomendación es la de Equipos (`apps/api/src/modulos/finanzas-analisis.js:20-22`); esa lógica es de la spec 09.
- Devolución al proveedor (D16).
- Descuento por dentista o por segmento: no aparece en ningún archivo de Finanzas leído.
- Marca de técnico en cargos o pagos.
- Cargador de saldos iniciales, IVA, CFDI y datos fiscales.
- Condiciones de pago a proveedor y grupos de pago.
- Las fuentes del 2026-11-27 que aún no están en `dev` (`origin/docs/entregas-laboratorio-1127`; el PR #253 ya está en dev), leídas solo en lo que toca dinero.
- Hueco de texto y prueba desactualizados: la web dice «de fábrica, Recepción» paga con «Pagos y costos» (`apps/web/src/components/finanzas/NominaProductiva.jsx:78-81`) y el comentario del e2e dice que de fábrica solo Recepción lo tiene (`tests/erp-finanzas.e2e.mjs:31-33`); `roles-propuestos.js:9`, `:38` dice lo contrario.
