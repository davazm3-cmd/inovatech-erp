# Bodega única y cuarentena por lote: plan

## Decisiones de David
**2026-12-14:** el laboratorio tiene un único Almacén General y no hay traspaso entre almacenes. Lo que se consume sale directo de las unidades ya abiertas.

**2026-12-15:**
1. **Bodega única.** Se quitan el traspaso, su corrección, los selectores de almacén y el alta de almacenes. Por dentro, las tablas conservan `warehouse_id`, que siempre es el almacén predeterminado «Bodega».
2. **Lo dañado entra como lote propio «en revisión».** Lo dañado de una recepción (D21), una devolución de custodia que pide evaluación o el regreso al anular una devolución al proveedor (D16) entra a la Bodega como un lote propio. Ese lote tiene el mismo código del proveedor y la marca «en revisión», y queda retenido (`inventory_lot_holds` tipo cuarentena). Lo bueno del mismo lote se usa de inmediato (INV-01).
3. **Apto o no apto.** Lo apto vuelve al lote original con un par de ajustes. Se puede aprobar una parte y dejar el resto en revisión. Lo no apto se da de baja desde el lote en revisión.
4. **Almacenes de cuarentena existentes.** Lo que haya en los almacenes de cuarentena del portal local o de Railway se da de baja y el almacén se desactiva. No hay conversión.
5. **Configuración.** Se quita la pantalla «Almacenes». Los traspasos viejos se conservan solo para consulta.

Esto corrige un fallo actual: con la instalación real, que no tiene almacén de cuarentena, recibir algo dañado o una devolución que pide evaluación responde 409 `ALMACEN_CUARENTENA_PENDIENTE`.

## Diseño de datos (migración 270, «cuarentena por lote»)
**Lote en revisión**
- `stock_lots.review_of_lot_id` es nulo en un lote normal. En un lote en revisión guarda el lote original (FK compuesta con `sku_id`); a lo más uno por lote original y nunca en cadena.
- Hecho: el lote en revisión lleva el código del original más « (en revisión)», así que el UNIQUE `(laboratory_id, sku_id, code)` se conserva y los `ON CONFLICT` no cambian (se descartaron los índices parciales).
- Las entradas que piden evaluación (dañado de una OC, devolución de custodia, devolución de un trabajo con `revision`) entran directo al lote en revisión; 270 adapta las guardas de devolución de la 040 y la auditoría `DEVOLUCION_ORIGEN` para aceptarlo como el mismo lote.
- El costo del lote en revisión (y del reintegro) es el del lote original: 270 reescribe `inventory_freeze_movement_cost` e `inventory_lot_costs` para buscar recepciones y facturas en la familia del lote.

**Evaluación**
- `inventory_quarantine_inflow` abre el registro en evaluación cuando entra material a un lote en revisión. Antes lo abría cuando entraba material a un almacén de tipo cuarentena.
- En `inventory_material_evaluations`, un resultado apto lleva el par de movimientos del reintegro (`release_out_movement_id` y `release_in_movement_id`), no `transfer_id`. Las filas viejas conservan su `transfer_id`.
- `inventory_guard_evaluation` valida el par de movimientos: mismo SKU, de revisión a original, misma cantidad y la Bodega.

**Retención**
- Hecho: el lote en revisión queda retenido siempre (retención de cuarentena en todos los almacenes, la abre la base con la primera entrada y no se libera); lo apto sale de él hacia el lote original.

**Bases existentes**
- Los almacenes que no son la Bodega se desactivan, sin borrarlos; lo que conserven (existencia, reservas, compras abiertas) se desecha con ellos (queda como está, en un almacén inactivo; se da de baja o se cancela por la vía normal si hiciera falta) y la migración no se detiene (David, 2026-12-15: son datos desechables). El registro de la migración los nombra.
- No se pueden crear perfiles nuevos de tipo cuarentena.

**Orden de entrada:** la 270 entra a `dev` después de la 269 (retención de historial, otra rama). Si la 269 no ha entrado, se renumera.

## Sprints (cada uno cierra con `npm test` y las pruebas de su área en verde)
1. **Base y helpers.** Migración 270, privilegios, `loteEnRevision` y `retenerLoteEnRevision`, los `ON CONFLICT` y la prueba `cuarentena-por-lote`.
   *Puerta:* si la unicidad parcial rompe lecturas de lote que no se arreglan con un filtro, se rediseña antes de seguir.
2. **Entradas dañadas y evaluación.** Custodia (entrada y evaluación con reintegro), D21 y D16. El caso de la instalación real debe pasar de punta a punta.
   *Puerta:* si D16 no se resuelve por lote en revisión, se para y se consulta.
3. **Quitar el traspaso.** Endpoints y función `transferir`. `abrirUnidad` abre sin mover. Se ajustan correcciones, lecturas y disponibilidad.
4. **Un solo almacén en API, Configuración y semilla.** Alta, edición y estado de almacenes responden 409 `ALMACEN_UNICO`. `warehouse_id` se conserva en las entradas de la API (solo existe la Bodega); las pantallas dejan de pedirlo. La semilla queda solo con la Bodega.
5. **Pantallas.** Sin selectores de almacén, con la etiqueta «en revisión», la evaluación sin destino y sin la pantalla Almacenes. Se reescriben las pruebas e2e.
6. **Baja de lo que quede en cuarentena, SPEC y cierre.** Se actualizan INV-FR-001, 014, 015, 017, 051, 053, 106, 131, 135, 149, 150 y PEND-15-007, y se anotan las decisiones en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`.

## Riesgos
- Consultas de lote por código sin filtro.
- Un recall debe cubrir también el lote en revisión.
- El costeo del reintegro.
- Los KPI que cuentan lotes.
- Una línea de OC con lo bueno y lo dañado ahora tiene dos lotes.
- El orden de bloqueos al crear el lote en revisión.
- El volumen de pruebas: unas 11 de API con traspasos, 35 con cuarentena y 4 e2e.

- Etapa 4–5 (2026-12-15): se retiró la prueba de API «recibir directamente en cuarentena» (material-correcciones): la guarda de la 270 ya no deja crear almacenes de cuarentena y la etapa 6 retira esa ruta heredada. `inventory_lot_costs` vuelve sin SET para que el planificador la expanda (H-10) y entra a EN_LINEA (tests/rls-security-definer.test.mjs). La lista de Calidad juzga un lote en revisión por su lote original, como el comando de evaluación. Las pruebas que necesitan una segunda posición usan `almacenHeredado()` (test-erp/helpers.js).
