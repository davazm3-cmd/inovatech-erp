---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 11-finanzas (tareas: hecho y huecos)
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Tareas migradas: Finanzas

Completada 2026-11-27: lectura completa y contraste con 11-27. `[x]` = construido y citado en `spec.md`. `[ ]` = hueco: falta construir o decidir. Nada aquí es una orden de implementar; lo marcado `[ ]` espera la respuesta indicada.

## Hecho

- [x] Saldos derivados, estados de cargo y pago, «por decidir» y tramos configurables (FIN-FR-001 a 008).
- [x] Pago manual, aplicaciones, reverso con `EFECTIVO_CONCILIADO`, comprobantes (FIN-FR-010 a 016).
- [x] Notas de crédito y de cargo; decisión «se cobra» o «se acredita» y su reversión única (FIN-FR-020 a 024).
- [x] Cobranza, estados de cuenta y tarea de vencidos, apagada (FIN-FR-030 a 033).
- [x] CxP: factura, tres vías, excedente recalculado, autorización de otra persona, marca de sobrepago, pagos y reversos (FIN-FR-040 a 049).
- [x] Ingreso neto único, rentabilidad por orden y unidad, valuación, activos con depreciación (FIN-FR-050 a 059).
- [x] Ajustes `finanzas.*` y `finanzas.credito` al instalar (FIN-FR-060, 061).
- [x] Caja: custodia, segregación, conciliación y reapertura (FIN-FR-070 a 075).
- [x] Anticipo del 10 % (FIN-FR-080 a 086) y facultades de pago manual con regla de autoconcesión (FIN-FR-090 a 093).
- [x] Corrección de recepciones y consumos (FIN-FR-100, 101), usuario del planificador (FIN-FR-110, 111) y 14 pestañas web (FIN-FR-120 a 124).

## Huecos frente a decisiones (sin resolver; ver `spec.md` §9)

- [ ] IVA con transferencia, C3/N2 (D-1): sin IVA en cargos, pagos ni orden.
- [ ] Cobro mensual y grupos de pago, C4/C11 (D-2): sin referencias en el código.
- [ ] CFDI por API de un proveedor y datos fiscales del cliente, ARR-07/FIN-01 y ARR-08 (D-3, D-11).
- [ ] Renombrar `finanzas.facturar`, FIN-02 (D-4): lo decide David.
- [ ] Saldos y anticipos iniciales, ARR-01/02 (D-5, D-9): los dos en blanco según el 11-27; sin cargador.
- [ ] Compra fuera del almacén y material de depósito sin proveedor fijo, N7/COM-02 (D-6, D-13). **Decidido por David el 2026-11-30, DV-1130-09 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se da de alta un proveedor genérico «Depósito» y en la nota de cada compra se escribe dónde se compró, sin construcción ni migración.**
- [ ] Condiciones de pago a proveedor y permiso de quién compra, COM-01 y COM-03 (D-12, D-14); fuente aún no en dev.
- [ ] Carga de 8 clientes con crédito de 15 a 30 días, COB-02 (D-15), y tipo de cliente odontólogo o laboratorio, COB-03 (D-16): `customers.kind` no admite el segundo valor.
- [ ] Precios con IVA de maquila y diseños digitales, ARR-04/C-8 (D-10); hoja de cobro de Diseño, DES-20 (D-19).
- [ ] Dirección sin `finanzas.politica_pagos_manuales` (D-8): pendiente de David.

## Huecos de construcción y pruebas

- [ ] Reposición de activos: Finanzas no la calcula; usa la recomendación de Equipos (`apps/api/src/modulos/finanzas-analisis.js:20-22`).
- [ ] Devolución al proveedor, D16: la corrección de una recepción recalcula el excedente pero la factura no cambia.
- [ ] Rentabilidad por cliente o producto: solo por orden y por unidad.
- [ ] Restos de «técnico» en Finanzas: `technician` sigue en los contextos internos (`apps/api/src/modulos/finanzas.js:32`, `:50`) y como etiqueta en `apps/web/src/components/finanzas/Pagos.jsx:20`.
- [ ] `docs/uml/07-finanzas.md` desactualizado: dice `paid_on` y no recoge anticipos ni reapertura de conciliación.
- [ ] Función `credit_folio()` con `NC-` en `apps/api/migrations/024_cxc.sql:57-58` frente al folio `NCR-` de la 073.
- [ ] `apps/web/src/components/finanzas/Aging.jsx:223` deja a la vista una nota de diseño («Semáforo con texto y días, no solo color.») y `Resumen.jsx:148` muestra `received_on` sin formato.
- [ ] Comprobar si Dirección y la asistente de dirección son quienes autorizan excedentes (sin decisión).

## Dudas abiertas

Ver `spec.md` §10 y §11. Ninguna pregunta se escribió en `docs/PREGUNTAS-LABORATORIO.md`; las abre quien tenga el turno de ese archivo.
- [ ] Corregir el texto de `apps/web/src/components/finanzas/NominaProductiva.jsx:78-81` y el comentario de `tests/erp-finanzas.e2e.mjs:31-33` («de fábrica, Recepción»): `roles-propuestos.js:9`, `:38` dice que `nomina.pagar` viene en `PAGOS_Y_COSTOS`, no en `recepcion`.

## Pendientes de construir (trazabilidad 2026-11-28)

- [ ] PEND-11-001: Construir el registro de pedido, confirmación, factura previa y capturas de WhatsApp (COM.canal) (COM.canal; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-002: Construir la alarma de pedido fuera de los días habituales del proveedor, cuando existan esos días (COM.alarmas; espera respuesta del laboratorio: COM-01) (COM.alarmas; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-003: Construir el precio nuevo con fecha de inicio (COM.precios) (COM.precios; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-004: Construir la devolución a proveedor contra el pedido (COM.devoluciones) (COM.devoluciones; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-005: Construir que las aprobaciones de compras sean solo de los dos directores y sin suplentes (COM.suplentes) (COM.suplentes; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-006: Espera respuesta de David: P-4; no construir compras fuera del almacén (COM.esporadicas) (COM.esporadicas; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-007: Construir el cobro del 70 % en retrabajo sin culpa, junto con PEND-10-001 (COB.retrabajo-no-lab) (COB.retrabajo-no-lab; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-008: Construir los grupos de pago «Volumen» y «Pago semanal» con confirmación de días de crédito (COB-05, C11.10) (COB-05 y C11.10; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-009: Construir el paso obligatorio del arranque para dar `payments.manual.record` a cada recepcionista (C11.7) (C11.7; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-010: Construir el IVA según forma de pago (C3) (C3; requiere autorización de David; no se construye sin ella)
- [ ] PEND-11-011: Construir el registro de la forma de pago y la asignación manual de cobro mensual (C4) (C4; requiere autorización de David; no se construye sin ella)
