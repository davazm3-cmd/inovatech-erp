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
- `stock_lots.review_of_lot_id` es nulo en un lote normal. En un lote en revisión guarda el lote original (FK compuesta con `sku_id`).
- El UNIQUE `(laboratory_id, sku_id, code)` se cambia por dos índices únicos parciales, según `review_of_lot_id` sea nulo o no.
- Los `ON CONFLICT` se ajustan en `recepcion.js`, `abastecimiento.js` y `carga-inicial.js`.
- Las consultas que buscan un lote por código ignoran los lotes en revisión.

**Evaluación**
- `inventory_quarantine_inflow` abre el registro en evaluación cuando entra material a un lote en revisión. Antes lo abría cuando entraba material a un almacén de tipo cuarentena.
- En `inventory_material_evaluations`, un resultado apto lleva el par de movimientos del reintegro (`release_out_movement_id` y `release_in_movement_id`), no `transfer_id`. Las filas viejas conservan su `transfer_id`.
- `inventory_guard_evaluation` valida el par de movimientos: mismo SKU, de revisión a original, misma cantidad y la Bodega.

**Retención**
- La retención del lote en revisión dura mientras haya algo pendiente o rechazado y se libera una sola vez.
- Una guarda en la base impide que un lote en revisión tenga existencia sin retención activa.

**Bases existentes**
- Lo que haya en almacenes de tipo cuarentena se da de baja con motivo y los almacenes se desactivan, sin borrarlos.
- No se pueden crear perfiles nuevos de tipo cuarentena.

**Orden de entrada:** la 270 entra a `dev` después de la 269 (retención de historial, otra rama). Si la 269 no ha entrado, se renumera.

## Sprints (cada uno cierra con `npm test` y las pruebas de su área en verde)
1. **Base y helpers.** Migración 270, privilegios, `loteEnRevision` y `retenerLoteEnRevision`, los `ON CONFLICT` y la prueba `cuarentena-por-lote`.
   *Puerta:* si la unicidad parcial rompe lecturas de lote que no se arreglan con un filtro, se rediseña antes de seguir.
2. **Entradas dañadas y evaluación.** Custodia (entrada y evaluación con reintegro), D21 y D16. El caso de la instalación real debe pasar de punta a punta.
   *Puerta:* si D16 no se resuelve por lote en revisión, se para y se consulta.
3. **Quitar el traspaso.** Endpoints y función `transferir`. `abrirUnidad` abre sin mover. Se ajustan correcciones, lecturas y disponibilidad.
4. **Un solo almacén en API, Configuración y semilla.** Se quitan el alta de almacenes y `warehouse_id` de las entradas. La semilla queda solo con la Bodega.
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
