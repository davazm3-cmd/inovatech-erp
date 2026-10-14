# Cambio de material con una UP activa · análisis para R-172/R-175 y R-178

Estado: diseño pendiente de contrato de Inventarios. Esta nota no habilita el cambio ni declara cerrados CA-172, CA-175 o CA-178. El estado operativo y las pruebas integradas se registran en [CAPTURA-ACTIVA](CAPTURA-ACTIVA.md).

## Reglas ya confirmadas

- ORD-02/DEC-CAP-67: el laboratorio revisa un cambio de fabricación y Producción lo aplica desde el siguiente paso no iniciado, con aviso a la estación. La migración `155_captura_cambio_productivo.sql` y `captura-cambio-productivo.js` ya versionan el trabajo y la UP para cambios clínicos que conservan el contenido cotizable y los materiales.
- DP22/R-175: al pasar a producción el precio queda congelado; un concepto faltante se pide en otra orden. `captura_contenido_trabajo_cotizable` (migración 125) incluye el concepto de material de cada línea. La cotización también incluye materiales de reposición por diente (`captura-cotizacion-registro.js`).
- INV-10, aprobada el 2026-10-04: la reserva pendiente se ajusta a la demanda corregida sin duplicar salidas ni consumos. El material entregado se resuelve por cantidad: conservar si sigue siendo compatible, devolverlo ligado a la entrega original o declararlo consumido/perdido. Lo no resuelto queda pendiente; la devolución no vuelve al disponible hasta la recepción física. Consumos y costos históricos se conservan; no se crean cargos ni descuentos automáticos. Fuente: `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md`, ficha INV-10.
- DEC-CAP-38: la demanda nace al aceptar, nunca por un borrador o presupuesto. DEC-CAP-88: sí se sumará la receta del concepto de material de las líneas, **mediante una versión nueva acordada con Inventarios**; hasta entonces la demanda conserva el esquema actual. Fuente: `docs/specs/SPEC-CAPTURA-ORDEN.md` §14.8 y §15.3, CA-178.

## Límite efectivo hoy

`capture_same_material_inputs` en la migración 155 compara los conceptos de material por línea y por diente entre revisiones. El disparador de `production_work_changes` rechaza cualquier diferencia con `CAMBIO_MATERIAL_PENDIENTE`. `cambiarTrabajoEnProduccion` ejecuta ese disparador dentro de la transacción y conserva la orden sin nueva revisión al rechazarla.

`captura_mismo_contenido_cotizable` (migración 125) rechaza además el cambio de material de línea con `PRECIO_CONGELADO`. La huella cotizable SQL no incluye el identificador de material de reposición por diente, aunque `captura-cotizacion-registro.js` sí lo cotiza; por eso la guarda específica de material también protege esa vía. No retirar esa guarda por el solo hecho de que no haya stock surtido.

El productor `demandSnapshot` en `apps/api/src/inventory.js` congela únicamente la receta de la versión del concepto del trabajo. El consumidor `inventoryReservationConsumer` acepta exclusivamente `orden_enviada` con `schema_version='2'`. Las reservas señalan el evento de origen; `inventory_work_demand_event` y las lecturas de diferencias usan su último evento completo. La corrección antigua de una orden devuelta (`modulos/correccion-ordenes.js`) ofrece un antecedente de INV-10: mueve custodia a `por_resolver`, calcula cobertura provisional, cancela reservas y emite demanda esquema 2. No se puede copiar ese flujo a una UP activa sin resolver la política de precio y el contrato de demanda nuevo.

La migración `040_custodia_produccion.sql` fija que un consumo guarda `work_revision`; el consumo de una revisión anterior conserva costo e historia pero no satisface automáticamente la demanda de la versión nueva. Los movimientos, la custodia y las reservas tienen invariantes y un orden de bloqueo compartido (`dominio/reservas.js`, `dominio/custodia.js`).

## Contrato necesario antes de implementar

1. **Límite comercial.** Definir qué cambios de material clínico se permiten tras congelar el precio, incluidos los materiales de reposición por diente: identidad, versión y efecto sobre la cotización. Confirmar el resultado cuando el nuevo material tiene otro precio o no tiene precio. La regla existente prohíbe cambiar el importe y no autoriza un ajuste automático.
2. **Evento de demanda.** Inventarios debe acordar nombre y versión del evento, instantánea inmutable de las recetas del concepto del trabajo y de cada material de línea/diente, deduplicación de SKU, conversiones/unidades, validación y forma de reemplazar el evento anterior. Es el contrato explícito de DEC-CAP-88. Mientras no exista, conservar esquema 2.
3. **Reconciliación de la UP.** Precisar en una misma transacción qué reserva pendiente se cancela o ajusta, qué surtido sigue compatible y cuánto queda `por_resolver`, cómo se aplica la cobertura provisional, qué consumo de revisión anterior sigue siendo histórico y cómo nace la necesidad adicional. El origen, cantidad, lote, custodio y costo de cada entrega deben permanecer trazables. Si hay una resolución de Almacén pendiente, definir si el cambio clínico puede publicarse y cómo se muestra el faltante a la estación.
4. **Autoridad y concurrencia.** Definir si el laboratorio puede aprobar la versión nueva mientras Almacén decide compatibilidad o si se requiere resolución previa. Mantener el límite del siguiente paso no iniciado, las revisiones esperadas, la idempotencia y el orden de bloqueo orden → trabajo → custodia → cobertura → claves de existencias → reservas.

## Implementación prevista tras acordar el contrato

- Añadir una migración **nueva** con el siguiente número libre: evento/versionado de demanda y controles de pertenencia, autoridad e inmutabilidad de la reconciliación. Conservar las migraciones 040, 125 y 155 del trabajo actual; el historial de migraciones que ya esté integrado en `dev` se corrige únicamente con otra migración.
- Implementar productor y consumidor de la versión nueva en `inventory.js`, `effective-demand.js` y la lectura SQL de demanda vigente, preservando la lectura de eventos esquema 2 históricos. Adaptar `captura-cambio-productivo.js` para llamar a un adaptador de Inventarios en su transacción, antes de publicar la nueva revisión. El adaptador debe registrar acciones de reservas, custodia y cobertura con motivo y actor. Ajustar la comparación cotizable para cubrir material por diente sin alterar retrospectivamente precios congelados.
- Exponer en la vista previa de impacto el paso efectivo, los cambios clínicos, reservas afectadas, custodia por resolver y faltantes. La estación debe leer la revisión aplicable al paso y el aviso de cambio, sin mostrar como disponible el material pendiente de devolución.

## Verificación requerida

Usar exclusivamente `dev/erp/entorno-prueba.mjs` y datos sintéticos. Probar al menos: cambio antes de surtir; reserva pendiente; surtido parcial y total con material compatible e incompatible; consumo parcial/total; devolución registrada pero aún no recibida; material sin criterio; precio diferente o ausente; receta con SKU compartido; dos UP de la misma orden; avance concurrente de estación; operación duplicada y conflicto de revisión; fallo del consumidor con reintento; aislamiento de laboratorio. Verificar en cada caso revisión efectiva por nodo, origen de reservas, cantidades y costos históricos, disponibilidad, avisos y ausencia de cargo automático. Después correr API, base desde cero, instalación sin semillas, navegador de Captura→estación y regresión global indicada en `AGENTS.md`.

Hasta que Inventarios acuerde el contrato y se confirme el límite comercial, mantener el rechazo transaccional `CAMBIO_MATERIAL_PENDIENTE`. Este límite no impide los cambios de instrucciones y otros datos clínicos que ORD-02 ya admite.
