-- 051 · D15, segunda parte (decisión de David del 2026-10-04: «los errores de captura deben poder corregirse por alguien con
-- privilegios después de que se han capturado»; docs/ERP-PENDIENTES.md §11.21). Completa la corrección de capturas de 046 con
-- las dos que quedaron pendientes. Nada se borra: la captura original queda intacta y la corrección es un registro ligado
-- (inventory_capture_corrections), con motivo, responsable y, si mueve existencia, su contramovimiento.
--  · Recepción contra OC (kind «recepcion_oc»): un contramovimiento 'ajuste' saca la parte equivocada, solo de lo que queda en
--    la posición y al costo con que entró, igual que la recepción general. Además la línea de la OC deja de «solo acumular»:
--    lo recibido baja exactamente lo corregido (recibido = Σ líneas de recepción − Σ corregido) y el estado de la OC lo refleja
--    (recibida → parcial o enviada). Una OC cerrada sigue cerrada. Cuentas por pagar no copian cantidades: el valor recibido
--    de una recepción es Σ (recibido − corregido) × costo de la OC. La factura no cambia; su conciliación informativa muestra la
--    diferencia (si el proveedor cobró de más, la devolución o la nota del proveedor es D16).
--  · Consumo (kind «consumo»): lo corregido deja de ser consumo.
--    · Consumo directo de un almacén: un contramovimiento 'ajuste' lo regresa a ese almacén y lote, al costo del consumo.
--    · Consumo desde la custodia (sin movimiento): la bitácora de custodia registra «consumo corregido» y la cantidad vuelve a lo
--      asignado del trabajo, o a «por resolver» si el trabajo ya no lo usará (retirado, otra versión, orden cancelada o unidad
--      entregada).
--    · El consumo real (D20), lo que satisface la demanda, los cargos de material de la orden y lo usado de una unidad abierta
--      cuentan solo lo neto (vista inventory_consumptions_net). La captura del consumo, su reserva atendida y sus anotaciones
--      de exceso y de cobertura quedan como historia.
--  · El costo por lote (identificado por lote) promedia solo lo que quedó: compras y carga inicial netas de corrección.

-- 1. Corrección de capturas: tipos nuevos y vínculos ---------------------------------------------------------------------
--  original_movement_id: la captura que se corrige. Un consumo desde la custodia no tiene movimiento: se liga por consumption_id
--  y su entrada de bitácora (custody_entry_id).
ALTER TABLE public.inventory_capture_corrections
 ALTER COLUMN original_movement_id DROP NOT NULL,
 ADD COLUMN consumption_id uuid,
 ADD COLUMN custody_entry_id uuid,
 DROP CONSTRAINT inventory_capture_corrections_kind_check,
 ADD CONSTRAINT inventory_capture_corrections_kind_check CHECK(kind IN ('recepcion','recepcion_oc','carga_inicial','merma','traspaso','consumo')),
 DROP CONSTRAINT inventory_capture_corrections_check1,
 ADD CONSTRAINT inventory_capture_corrections_forma CHECK(CASE kind
   WHEN 'traspaso' THEN out_movement_id IS NOT NULL AND in_movement_id IS NOT NULL AND custody_entry_id IS NULL
   WHEN 'merma' THEN out_movement_id IS NULL AND in_movement_id IS NOT NULL AND custody_entry_id IS NULL
   WHEN 'consumo' THEN out_movement_id IS NULL AND (in_movement_id IS NULL)<>(custody_entry_id IS NULL)
   ELSE out_movement_id IS NOT NULL AND in_movement_id IS NULL AND custody_entry_id IS NULL END),
 ADD CONSTRAINT inventory_capture_corrections_consumo CHECK((kind='consumo')=(consumption_id IS NOT NULL)
   AND (original_movement_id IS NOT NULL OR custody_entry_id IS NOT NULL)),
 ADD CONSTRAINT inventory_capture_corrections_entrada_unica UNIQUE(laboratory_id,custody_entry_id),
 ADD FOREIGN KEY(laboratory_id,consumption_id) REFERENCES public.inventory_consumptions(laboratory_id,id);
CREATE INDEX inventory_capture_corrections_consumption ON public.inventory_capture_corrections(laboratory_id,consumption_id) WHERE consumption_id IS NOT NULL;

-- 2. Bitácora de custodia: «consumo corregido» (de consumido a asignado o a por resolver) -------------------------------------
ALTER TABLE public.inventory_custody_entries
 ADD COLUMN target text CHECK(target IS NULL OR target IN ('asignado','pendiente')),
 DROP CONSTRAINT inventory_custody_entries_kind_check,
 ADD CONSTRAINT inventory_custody_entries_kind_check CHECK(kind IN ('por_resolver','conservado','consumido','perdido','devolucion_registrada','devolucion_recibida',
  'devolucion_faltante','no_apto','baja','devuelto_up','consumo_corregido')),
 DROP CONSTRAINT inventory_custody_entries_consumo,
 ADD CONSTRAINT inventory_custody_entries_consumo CHECK(consumption_id IS NULL OR kind IN ('consumido','consumo_corregido')),
 ADD CONSTRAINT inventory_custody_entries_correccion CHECK((kind='consumo_corregido')=(target IS NOT NULL)
   AND (kind<>'consumo_corregido' OR consumption_id IS NOT NULL));
ALTER TABLE public.inventory_capture_corrections
 ADD FOREIGN KEY(laboratory_id,custody_entry_id) REFERENCES public.inventory_custody_entries(laboratory_id,id);

-- 3. Cantidades netas de corrección (lecturas y cálculos) ----------------------------------------------------------------------
-- Consumo neto: quantity es lo que sigue siendo consumo (capturado − corregido); captured_quantity, lo capturado. Las piezas de
-- una atribución de unidad abierta corregida por completo dejan de contar (la atribución se corrige completa).
CREATE VIEW public.inventory_consumptions_net AS
 SELECT co.laboratory_id,co.id,co.number,co.movement_id,co.order_id,co.work_id,co.production_unit_id,co.sku_id,co.lot_id,co.warehouse_id,co.unit,
  (co.quantity-coalesce(x.q,0))::numeric(14,4) AS quantity,co.reservation_id,co.applied_to_reservation,co.station_id,co.staff_id,co.rework_id,co.open_unit_id,
  CASE WHEN co.quantity-coalesce(x.q,0)>0 THEN co.pieces END AS pieces,co.note,co.created_by,co.operation_id,co.created_at,co.delivery_movement_id,co.work_revision,
  co.excess_quantity,co.excess_reason_catalog,co.excess_reason_code,co.covered_accepted_quantity,
  co.quantity AS captured_quantity,coalesce(x.q,0)::numeric(14,4) AS corrected_quantity,co.pieces AS captured_pieces
 FROM public.inventory_consumptions co
 LEFT JOIN LATERAL (SELECT sum(cc.quantity) AS q FROM public.inventory_capture_corrections cc
   WHERE cc.laboratory_id=co.laboratory_id AND cc.consumption_id=co.id) x ON true;
-- Línea de recepción contra OC neta: lo que sigue recibido (recibido − corregido).
CREATE VIEW public.inventory_purchase_receipt_lines_net AS
 SELECT rl.laboratory_id,rl.receipt_id,rl.line,rl.purchase_order_id,rl.po_line,rl.movement_id,rl.sku_id,rl.lot_id,
  (rl.quantity-coalesce(x.q,0))::numeric(14,4) AS quantity,rl.unit_cost,rl.quantity AS captured_quantity,coalesce(x.q,0)::numeric(14,4) AS corrected_quantity
 FROM public.inventory_purchase_receipt_lines rl
 LEFT JOIN LATERAL (SELECT sum(cc.quantity) AS q FROM public.inventory_capture_corrections cc
   WHERE cc.laboratory_id=rl.laboratory_id AND cc.original_movement_id=rl.movement_id AND cc.kind='recepcion_oc') x ON true;
-- Línea de carga inicial neta.
CREATE VIEW public.inventory_initial_load_lines_net AS
 SELECT il.laboratory_id,il.load_id,il.line,il.movement_id,il.sku_id,il.lot_id,il.warehouse_id,(il.quantity-coalesce(x.q,0))::numeric(14,4) AS quantity,
  il.unit_cost,il.document,il.quantity AS captured_quantity,coalesce(x.q,0)::numeric(14,4) AS corrected_quantity
 FROM public.inventory_initial_load_lines il
 LEFT JOIN LATERAL (SELECT sum(cc.quantity) AS q FROM public.inventory_capture_corrections cc
   WHERE cc.laboratory_id=il.laboratory_id AND cc.original_movement_id=il.movement_id AND cc.kind='carga_inicial') x ON true;

-- 4. Guarda de la corrección: cada tipo deshace exactamente su captura -----------------------------------------------------
--  Igual que 046 para los contramovimientos, más:
--  · recepción contra OC: deshace una línea de recepción de una OC (y una recepción general nunca es de una OC);
--  · consumo: corresponde a su consumo (artículo, lote y origen). El directo deshace su movimiento con un 'ajuste'; el de
--    custodia lo refleja su entrada «consumo corregido» de la misma operación. Lo corregido nunca supera lo capturado ni deja la
--    versión del trabajo con menos consumo que lo inutilizado por retrabajo.
CREATE OR REPLACE FUNCTION public.inventory_guard_capture_correction() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE orig numeric; ya numeric; co record; neto numeric; inutil numeric;
BEGIN
 IF NEW.out_movement_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.stock_movements e ON (e.laboratory_id,e.id)=(m.laboratory_id,NEW.reversed_entry_movement_id)
   WHERE (m.laboratory_id,m.id)=(NEW.laboratory_id,NEW.out_movement_id) AND m.movement_type='ajuste' AND m.quantity=-NEW.quantity AND m.sku_id=NEW.sku_id
    AND m.lot_id=NEW.lot_id AND m.actor_id=NEW.created_by AND m.operation_id=NEW.operation_id AND e.quantity>0 AND e.sku_id=NEW.sku_id AND e.lot_id=NEW.lot_id
    AND e.warehouse_id=m.warehouse_id) THEN
  RAISE EXCEPTION 'CORRECCION_INCONSISTENTE: el contramovimiento de salida no deshace su entrada';
 END IF;
 IF NEW.in_movement_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.stock_movements x ON (x.laboratory_id,x.id)=(m.laboratory_id,NEW.reversed_exit_movement_id)
   WHERE (m.laboratory_id,m.id)=(NEW.laboratory_id,NEW.in_movement_id) AND m.movement_type='ajuste' AND m.quantity=NEW.quantity AND m.sku_id=NEW.sku_id
    AND m.lot_id=NEW.lot_id AND m.actor_id=NEW.created_by AND m.operation_id=NEW.operation_id AND x.quantity<0 AND x.sku_id=NEW.sku_id AND x.lot_id=NEW.lot_id
    AND x.warehouse_id=m.warehouse_id) THEN
  RAISE EXCEPTION 'CORRECCION_INCONSISTENTE: el contramovimiento de entrada no deshace su salida';
 END IF;
 IF NEW.kind='recepcion_oc' AND NOT EXISTS(SELECT 1 FROM public.inventory_purchase_receipt_lines rl WHERE rl.laboratory_id=NEW.laboratory_id
   AND rl.movement_id=NEW.original_movement_id AND rl.movement_id=NEW.reversed_entry_movement_id) THEN
  RAISE EXCEPTION 'CORRECCION_INCONSISTENTE: la corrección de una recepción contra OC deshace una línea de recepción de la OC';
 END IF;
 IF NEW.kind='recepcion' AND EXISTS(SELECT 1 FROM public.inventory_purchase_receipt_lines rl WHERE rl.laboratory_id=NEW.laboratory_id
   AND rl.movement_id=NEW.original_movement_id) THEN
  RAISE EXCEPTION 'CORRECCION_INCONSISTENTE: una recepción contra OC se corrige como recepción contra OC';
 END IF;
 IF NEW.kind='consumo' THEN
  SELECT * INTO co FROM public.inventory_consumptions x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.consumption_id;
  IF co.id IS NULL OR co.sku_id<>NEW.sku_id OR co.lot_id<>NEW.lot_id OR co.movement_id IS DISTINCT FROM NEW.original_movement_id
   OR (co.movement_id IS NOT NULL AND NEW.reversed_exit_movement_id IS DISTINCT FROM co.movement_id)
   OR (co.movement_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.inventory_custody_entries e WHERE e.laboratory_id=NEW.laboratory_id AND e.id=NEW.custody_entry_id
     AND e.kind='consumo_corregido' AND e.consumption_id=co.id AND e.delivery_movement_id=co.delivery_movement_id AND e.quantity=NEW.quantity
     AND e.created_by=NEW.created_by AND e.operation_id=NEW.operation_id)) THEN
   RAISE EXCEPTION 'CORRECCION_INCONSISTENTE: la corrección no corresponde a su consumo';
  END IF;
  orig:=co.quantity;
  SELECT coalesce(sum(cc.quantity),0) INTO ya FROM public.inventory_capture_corrections cc WHERE cc.laboratory_id=NEW.laboratory_id AND cc.consumption_id=co.id;
  SELECT coalesce(sum(n.quantity),0) INTO neto FROM public.inventory_consumptions_net n
   WHERE n.laboratory_id=NEW.laboratory_id AND n.work_id=co.work_id AND n.sku_id=co.sku_id AND n.work_revision=co.work_revision;
  SELECT coalesce(sum(i.quantity),0) INTO inutil FROM public.inventory_consumption_inutilizations i
   WHERE i.laboratory_id=NEW.laboratory_id AND i.work_id=co.work_id AND i.sku_id=co.sku_id AND i.work_revision=co.work_revision;
  IF neto-NEW.quantity<inutil THEN
   RAISE EXCEPTION 'CORRECCION_EXCEDE: el trabajo quedaría con % consumido y tiene % inutilizado por retrabajo',neto-NEW.quantity,inutil;
  END IF;
 ELSE
  SELECT abs(m.quantity) INTO orig FROM public.stock_movements m WHERE (m.laboratory_id,m.id)=(NEW.laboratory_id,NEW.original_movement_id);
  SELECT coalesce(sum(cc.quantity),0) INTO ya FROM public.inventory_capture_corrections cc
   WHERE cc.laboratory_id=NEW.laboratory_id AND cc.original_movement_id=NEW.original_movement_id;
 END IF;
 IF ya+NEW.quantity>orig THEN RAISE EXCEPTION 'CORRECCION_EXCEDE: lo corregido (%) superaría la captura (%)',ya+NEW.quantity,orig; END IF;
 RETURN NEW;
END $$;

-- 5. Órdenes de compra: lo recibido baja solo por una corrección; el estado refleja lo que queda recibido -------------------
CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_line() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st text; neto numeric;
BEGIN
 SELECT o.status INTO st FROM public.inventory_purchase_orders o
  WHERE o.laboratory_id=coalesce(NEW.laboratory_id,OLD.laboratory_id) AND o.id=coalesce(NEW.purchase_order_id,OLD.purchase_order_id);
 IF st='borrador' THEN
  IF TG_OP<>'DELETE' AND NEW.received_qty<>0 THEN RAISE EXCEPTION 'a draft purchase order has no receptions'; END IF;
  IF TG_OP='UPDATE' AND ROW(NEW.laboratory_id,NEW.purchase_order_id,NEW.line) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.purchase_order_id,OLD.line) THEN
   RAISE EXCEPTION 'purchase order line identity is fixed';
  END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 IF TG_OP IN ('INSERT','DELETE')
  OR ROW(NEW.laboratory_id,NEW.purchase_order_id,NEW.line,NEW.sku_id,NEW.unit,NEW.quantity,NEW.unit_cost)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.purchase_order_id,OLD.line,OLD.sku_id,OLD.unit,OLD.quantity,OLD.unit_cost)
 THEN RAISE EXCEPTION 'purchase order lines only accumulate receptions'; END IF;
 IF NEW.received_qty<OLD.received_qty THEN
  SELECT coalesce(sum(rl.quantity),0) INTO neto FROM public.inventory_purchase_receipt_lines_net rl
   WHERE rl.laboratory_id=NEW.laboratory_id AND rl.purchase_order_id=NEW.purchase_order_id AND rl.po_line=NEW.line;
  IF NEW.received_qty<>neto THEN RAISE EXCEPTION 'purchase order lines only decrease by a reception correction'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE pol jsonb; regreso boolean; derivado text;
BEGIN
 -- D15 (051): una corrección de recepción puede devolver una OC recibida a parcial o enviada (o una parcial a enviada), solo si
 -- sus líneas lo muestran.
 regreso:=TG_OP='UPDATE' AND ((OLD.status='recibida' AND NEW.status IN ('parcial','enviada')) OR (OLD.status='parcial' AND NEW.status='enviada'));
 IF TG_OP='DELETE' OR (OLD.status IN ('recibida','cerrada','cancelada') AND NOT regreso)
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status OR regreso
   OR (OLD.status='borrador' AND NEW.status IN ('enviada','cancelada'))
   OR (OLD.status='enviada' AND NEW.status IN ('parcial','recibida','cancelada'))
   OR (OLD.status='parcial' AND NEW.status IN ('recibida','cerrada')))
  -- Proveedor, almacén y aprobación solo cambian en el borrador.
  OR (OLD.status<>'borrador' AND ROW(NEW.supplier_id,NEW.warehouse_id,NEW.approval_status,NEW.approval_basis,NEW.approved_by,NEW.approved_at,
    NEW.approval_fingerprint,NEW.approval_note,NEW.edited_by,NEW.edited_at,NEW.send_policy)
   IS DISTINCT FROM ROW(OLD.supplier_id,OLD.warehouse_id,OLD.approval_status,OLD.approval_basis,OLD.approved_by,OLD.approved_at,
    OLD.approval_fingerprint,OLD.approval_note,OLD.edited_by,OLD.edited_at,OLD.send_policy))
 THEN RAISE EXCEPTION 'purchase order transition not allowed'; END IF;
 IF regreso THEN
  SELECT CASE WHEN bool_and(l.received_qty>=l.quantity) THEN 'recibida' WHEN bool_or(l.received_qty>0) THEN 'parcial' ELSE 'enviada' END INTO derivado
   FROM public.inventory_purchase_order_lines l WHERE l.laboratory_id=NEW.laboratory_id AND l.purchase_order_id=NEW.id;
  IF NEW.status IS DISTINCT FROM derivado THEN RAISE EXCEPTION 'a corrected purchase order must reflect what remains received'; END IF;
 END IF;
 IF OLD.status='borrador' AND NEW.status='enviada' THEN
  pol:=public.inventory_purchase_policy(NEW.laboratory_id);
  IF NEW.approval_status='aprobada' THEN
   IF NEW.approval_fingerprint IS DISTINCT FROM public.inventory_purchase_order_fingerprint(NEW.laboratory_id,NEW.id) THEN
    RAISE EXCEPTION 'APROBACION_VENCIDA: the purchase order changed after its approval';
   END IF;
  ELSIF coalesce((pol->>'requiere_aprobacion')::boolean,true) THEN
   RAISE EXCEPTION 'APROBACION_REQUERIDA: the purchasing policy requires an approved purchase order';
  ELSIF NEW.approval_status<>'no_requerida' THEN
   RAISE EXCEPTION 'purchase order sent without approval must be marked as not required';
  END IF;
  IF NEW.send_policy IS NULL THEN RAISE EXCEPTION 'the policy in force when sending must be recorded'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 6. Custodia: el consumo corregido baja lo consumido y vuelve a lo asignado o a por resolver -------------------------------
CREATE OR REPLACE FUNCTION public.inventory_guard_custody() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m record; neto numeric;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'delivery custody is not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT x.movement_type,x.order_id,x.work_id,x.sku_id,x.lot_id,x.warehouse_id,x.unit,x.quantity INTO m
   FROM public.stock_movements x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.delivery_movement_id;
  IF m.movement_type IS DISTINCT FROM 'surtido' OR m.order_id IS DISTINCT FROM NEW.order_id OR m.work_id IS DISTINCT FROM NEW.work_id
   OR m.sku_id IS DISTINCT FROM NEW.sku_id OR m.lot_id IS DISTINCT FROM NEW.lot_id OR m.warehouse_id IS DISTINCT FROM NEW.warehouse_id
   OR m.unit IS DISTINCT FROM NEW.unit OR -m.quantity IS DISTINCT FROM NEW.delivered
  THEN RAISE EXCEPTION 'custody must mirror its delivery movement'; END IF;
  IF NEW.assigned<>NEW.delivered OR NEW.revision<>1 THEN RAISE EXCEPTION 'custody starts assigned to its work'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.delivery_movement_id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.unit,NEW.delivered,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.delivery_movement_id,OLD.order_id,OLD.work_id,OLD.sku_id,OLD.lot_id,OLD.warehouse_id,OLD.unit,OLD.delivered,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.lost<OLD.lost OR NEW.returned<OLD.returned OR NEW.written_off<OLD.written_off
 THEN RAISE EXCEPTION 'custody transition not allowed'; END IF;
 -- Lo consumido solo baja por un consumo corregido ya anotado en la bitácora (D15, 051).
 IF NEW.consumed<OLD.consumed THEN
  SELECT coalesce(sum(e.quantity) FILTER (WHERE e.kind='consumido'),0)-coalesce(sum(e.quantity) FILTER (WHERE e.kind='consumo_corregido'),0) INTO neto
   FROM public.inventory_custody_entries e WHERE e.laboratory_id=NEW.laboratory_id AND e.delivery_movement_id=NEW.delivery_movement_id;
  IF NEW.consumed<>neto THEN RAISE EXCEPTION 'custody transition not allowed'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- Un «consumido» refleja su consumo sin excederlo; un «consumo corregido» no supera lo consumido de ese consumo.
CREATE OR REPLACE FUNCTION public.inventory_guard_custody_consumption() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE k record; x record; usado numeric; corregido numeric;
BEGIN
 SELECT work_id,lot_id INTO k FROM public.inventory_delivery_custody WHERE laboratory_id=NEW.laboratory_id AND delivery_movement_id=NEW.delivery_movement_id;
 SELECT work_id,lot_id,quantity,delivery_movement_id INTO x FROM public.inventory_consumptions WHERE laboratory_id=NEW.laboratory_id AND id=NEW.consumption_id;
 IF x.work_id IS DISTINCT FROM k.work_id OR x.lot_id IS DISTINCT FROM k.lot_id OR x.delivery_movement_id IS DISTINCT FROM NEW.delivery_movement_id THEN
  RAISE EXCEPTION 'a consumed custody entry must reference a custody consumption of the same delivery';
 END IF;
 SELECT coalesce(sum(quantity) FILTER (WHERE kind='consumido'),0),coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido'),0) INTO usado,corregido
  FROM public.inventory_custody_entries WHERE laboratory_id=NEW.laboratory_id AND consumption_id=NEW.consumption_id;
 IF NEW.kind='consumido' AND usado+NEW.quantity>x.quantity THEN RAISE EXCEPTION 'consumed custody entries cannot exceed their consumption'; END IF;
 IF NEW.kind='consumo_corregido' AND corregido+NEW.quantity>usado THEN RAISE EXCEPTION 'a consumption correction cannot exceed what was consumed'; END IF;
 RETURN NEW;
END $$;

-- Un consumo desde la custodia queda reflejado por completo en sus entradas «consumido» al confirmar.
CREATE OR REPLACE FUNCTION public.inventory_custody_consumption_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE n numeric;
BEGIN
 IF NEW.delivery_movement_id IS NULL THEN RETURN NULL; END IF;
 SELECT coalesce(sum(quantity),0) INTO n FROM public.inventory_custody_entries WHERE laboratory_id=NEW.laboratory_id AND consumption_id=NEW.id AND kind='consumido';
 IF n<>NEW.quantity THEN RAISE EXCEPTION 'custody consumption disagrees with its custody entries (%)',NEW.id; END IF;
 RETURN NULL;
END $$;

-- Coherencia al confirmar (040) con el consumo corregido: sale de lo consumido y vuelve a lo asignado o a por resolver.
CREATE OR REPLACE FUNCTION public.inventory_custody_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d uuid; w uuid; s uuid; c record; e record; x record;
BEGIN
 IF TG_TABLE_NAME='inventory_delivery_custody' THEN d:=NEW.delivery_movement_id; w:=NEW.work_id; s:=NEW.sku_id;
 ELSIF TG_TABLE_NAME='inventory_delivery_returns' THEN d:=NEW.delivery_movement_id;
 ELSIF TG_TABLE_NAME='inventory_work_material_coverage' THEN w:=NEW.work_id; s:=NEW.sku_id;
 ELSE RETURN NULL;
 END IF;
 IF d IS NOT NULL THEN
  SELECT * INTO c FROM public.inventory_delivery_custody k WHERE k.laboratory_id=NEW.laboratory_id AND k.delivery_movement_id=d;
  SELECT coalesce(sum(quantity) FILTER (WHERE kind='por_resolver'),0) AS por_resolver,coalesce(sum(quantity) FILTER (WHERE kind='conservado'),0) AS conservado,
    coalesce(sum(quantity) FILTER (WHERE kind='consumido'),0) AS consumido,coalesce(sum(quantity) FILTER (WHERE kind='perdido'),0) AS perdido,
    coalesce(sum(quantity) FILTER (WHERE kind='devolucion_registrada'),0) AS registrada,coalesce(sum(quantity) FILTER (WHERE kind='devolucion_recibida'),0) AS recibida,
    coalesce(sum(quantity) FILTER (WHERE kind='devolucion_faltante'),0) AS faltante,coalesce(sum(quantity) FILTER (WHERE kind='no_apto'),0) AS no_apto,
    coalesce(sum(quantity) FILTER (WHERE kind='baja'),0) AS baja,coalesce(sum(quantity) FILTER (WHERE kind='devuelto_up'),0) AS devuelto_up,
    coalesce(sum(quantity) FILTER (WHERE source='asignado'),0) AS de_asignado,coalesce(sum(quantity) FILTER (WHERE source='pendiente'),0) AS de_pendiente,
    coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido'),0) AS corregido,
    coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido' AND target='asignado'),0) AS a_asignado,
    coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido' AND target='pendiente'),0) AS a_pendiente
   INTO e FROM public.inventory_custody_entries y WHERE y.laboratory_id=NEW.laboratory_id AND y.delivery_movement_id=d;
  IF c.assigned<>c.delivered-e.por_resolver+e.conservado-e.devuelto_up-e.de_asignado+e.a_asignado
   OR c.pending<>e.por_resolver-e.conservado-e.de_pendiente+e.faltante+e.a_pendiente
   OR c.in_return<>e.registrada-e.recibida-e.faltante OR c.returned<>e.recibida+e.devuelto_up OR c.consumed<>e.consumido-e.corregido OR c.lost<>e.perdido
   OR c.rejected<>e.no_apto-e.baja OR c.written_off<>e.baja
  THEN RAISE EXCEPTION 'delivery custody disagrees with its entries (%)',d; END IF;
  SELECT coalesce(sum(r.quantity) FILTER (WHERE r.status IN ('registrada','sin_cuantificar')),0) AS en_curso,
    coalesce(sum(r.received_quantity) FILTER (WHERE r.status='recibida'),0) AS recibida
   INTO x FROM public.inventory_delivery_returns r WHERE r.laboratory_id=NEW.laboratory_id AND r.delivery_movement_id=d;
  IF c.in_return<>x.en_curso OR c.returned<>x.recibida+e.devuelto_up THEN RAISE EXCEPTION 'delivery custody disagrees with its returns (%)',d; END IF;
 END IF;
 IF w IS NOT NULL AND EXISTS(SELECT 1 FROM public.inventory_work_material_coverage cv WHERE cv.laboratory_id=NEW.laboratory_id AND cv.work_id=w AND cv.sku_id=s
   AND cv.provisional>(SELECT coalesce(sum(k.pending),0) FROM public.inventory_delivery_custody k WHERE k.laboratory_id=cv.laboratory_id AND k.work_id=cv.work_id AND k.sku_id=cv.sku_id))
 THEN RAISE EXCEPTION 'provisional coverage exceeds the material still to resolve (%)',w; END IF;
 RETURN NULL;
END $$;

-- 7. Consumo que satisface la demanda, inutilización y línea de material (D20) con el consumo neto --------------------------
CREATE OR REPLACE FUNCTION public.inventory_guard_inutilization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE consumido numeric; previo numeric;
BEGIN
 NEW.work_revision := (SELECT w.work_revision FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id);
 SELECT coalesce(sum(quantity),0) INTO consumido FROM public.inventory_consumptions_net
  WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND sku_id=NEW.sku_id AND work_revision=NEW.work_revision;
 SELECT coalesce(sum(quantity),0) INTO previo FROM public.inventory_consumption_inutilizations
  WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND sku_id=NEW.sku_id AND work_revision=NEW.work_revision;
 IF previo+NEW.quantity>consumido THEN RAISE EXCEPTION 'cannot inutilize more than the work consumed'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.inventory_satisfied_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT sum(co.quantity) FROM public.inventory_consumptions_net co WHERE co.laboratory_id=lab AND co.work_id=work AND co.sku_id=sku
     AND co.work_revision=w.work_revision),0)
   -coalesce((SELECT sum(i.quantity) FROM public.inventory_consumption_inutilizations i WHERE i.laboratory_id=lab AND i.work_id=work AND i.sku_id=sku
     AND i.work_revision=w.work_revision),0)
 FROM public.works w WHERE w.laboratory_id=lab AND w.id=work
$$;

CREATE OR REPLACE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric,
  open_unit boolean)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH b AS (SELECT public.inventory_estimated_quantity(lab,work,sku) AS e,coalesce(public.inventory_satisfied_quantity(lab,work,sku),0) AS r,
   public.inventory_accepted_quantity(lab,work,sku) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o)
 SELECT e::numeric(14,4),r::numeric(14,4),a::numeric(14,4),(CASE WHEN o THEN 0 ELSE least(a,greatest(0,e-r)) END)::numeric(14,4),
  (CASE WHEN o THEN 0 ELSE a-least(a,greatest(0,e-r)) END)::numeric(14,4),(CASE WHEN o THEN 0 ELSE greatest(0,e-r-a) END)::numeric(14,4),
  (CASE WHEN o THEN 0 ELSE greatest(0,r-e) END)::numeric(14,4),o FROM b
$$;

-- 8. Cargos de material (042) con las correcciones: restan lo corregido al costo del consumo que deshacen --------------------
CREATE OR REPLACE FUNCTION public.inventory_material_charges(lab uuid, method text, work uuid DEFAULT NULL)
 RETURNS TABLE(order_id uuid, work_id uuid, sku_id uuid, lot_id uuid, kind text, quantity numeric, unit_cost numeric, at timestamptz,
  movement_id uuid, delivery_movement_id uuid, consumption_id uuid, production_unit_id uuid, rework_id uuid, work_revision bigint)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH costos AS MATERIALIZED (SELECT c.movement_id,c.unit_cost FROM public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) c WHERE method IS NOT NULL)
 -- Consumo directo de un almacén: al costo de su movimiento.
 SELECT co.order_id,co.work_id,co.sku_id,co.lot_id,'consumo',co.quantity,cs.unit_cost,co.created_at,co.movement_id,NULL::uuid,co.id,co.production_unit_id,
   co.rework_id,co.work_revision
 FROM public.inventory_consumptions co LEFT JOIN costos cs ON cs.movement_id=co.movement_id
 WHERE co.laboratory_id=lab AND co.movement_id IS NOT NULL AND (work IS NULL OR co.work_id=work)
 UNION ALL
 -- Corrección de un consumo directo (D15, 051): resta lo corregido al costo del consumo.
 SELECT co.order_id,co.work_id,co.sku_id,co.lot_id,'consumo_corregido',-cc.quantity,cs.unit_cost,cc.created_at,cc.in_movement_id,NULL::uuid,co.id,co.production_unit_id,
   co.rework_id,co.work_revision
 FROM public.inventory_capture_corrections cc JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(cc.laboratory_id,cc.consumption_id)
 LEFT JOIN costos cs ON cs.movement_id=co.movement_id
 WHERE cc.laboratory_id=lab AND cc.kind='consumo' AND co.movement_id IS NOT NULL AND (work IS NULL OR co.work_id=work)
 UNION ALL
 -- Custodia: consumo (registrado, o lo usado en la versión anterior al corregir), consumo corregido (resta), pérdida y baja, al
 -- costo de la entrega.
 SELECT k.order_id,k.work_id,k.sku_id,k.lot_id,
   CASE e.kind WHEN 'consumido' THEN 'consumo_custodia' WHEN 'consumo_corregido' THEN 'consumo_custodia_corregido' WHEN 'perdido' THEN 'perdida_custodia'
    ELSE 'baja_custodia' END,
   CASE WHEN e.kind='consumo_corregido' THEN -e.quantity ELSE e.quantity END,cs.unit_cost,e.created_at,NULL::uuid,k.delivery_movement_id,e.consumption_id,
   co.production_unit_id,co.rework_id,co.work_revision
 FROM public.inventory_custody_entries e
 JOIN public.inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
 LEFT JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(e.laboratory_id,e.consumption_id)
 LEFT JOIN costos cs ON cs.movement_id=k.delivery_movement_id
 WHERE e.laboratory_id=lab AND (work IS NULL OR k.work_id=work) AND e.kind IN ('consumido','consumo_corregido','perdido','baja')
$$;

-- 9. Costo por lote con lo que quedó (compras y carga inicial netas de corrección) ----------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_freeze_movement_cost() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st record; ref numeric; compra numeric; carga numeric; heredado numeric; de_entrega boolean:=false; corregido numeric; de_correccion boolean:=false;
 lote numeric; lote_fuente text; c_prom numeric; src_prom text; nuevo numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM public.inventory_movement_cost_snapshots s WHERE s.laboratory_id=NEW.laboratory_id AND s.movement_id=NEW.id) THEN RETURN NULL; END IF;
 INSERT INTO public.inventory_cost_running(laboratory_id,sku_id) VALUES(NEW.laboratory_id,NEW.sku_id) ON CONFLICT DO NOTHING;
 SELECT r.qty,r.avg INTO st FROM public.inventory_cost_running r WHERE r.laboratory_id=NEW.laboratory_id AND r.sku_id=NEW.sku_id FOR UPDATE;
 SELECT p.reference_cost INTO ref FROM public.inventory_sku_profiles p WHERE p.laboratory_id=NEW.laboratory_id AND p.sku_id=NEW.sku_id;
 SELECT rl.unit_cost INTO compra FROM public.inventory_purchase_receipt_lines rl WHERE rl.laboratory_id=NEW.laboratory_id AND rl.movement_id=NEW.id;
 SELECT il.unit_cost INTO carga FROM public.inventory_initial_load_lines il WHERE il.laboratory_id=NEW.laboratory_id AND il.movement_id=NEW.id;
 -- D15: el contramovimiento toma el costo del movimiento que deshace.
 SELECT s.cost_promedio,true INTO corregido,de_correccion FROM public.inventory_capture_corrections cc
  JOIN public.inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(cc.laboratory_id,
   CASE WHEN cc.out_movement_id=NEW.id THEN cc.reversed_entry_movement_id ELSE cc.reversed_exit_movement_id END)
  WHERE cc.laboratory_id=NEW.laboratory_id AND (cc.out_movement_id=NEW.id OR cc.in_movement_id=NEW.id);
 IF NEW.movement_type='devolucion' THEN
  SELECT s.cost_promedio,true INTO heredado,de_entrega FROM (
    SELECT r.delivery_movement_id AS entrega FROM public.inventory_delivery_returns r WHERE r.laboratory_id=NEW.laboratory_id AND r.movement_id=NEW.id
    UNION ALL
    SELECT e.delivery_movement_id FROM public.inventory_custody_entries e WHERE e.laboratory_id=NEW.laboratory_id AND e.movement_id=NEW.id) x
   JOIN public.inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(NEW.laboratory_id,x.entrega);
 END IF;
 SELECT round(sum(x.q*x.c)/nullif(sum(x.q),0),4),CASE WHEN bool_or(x.de_compra) THEN 'compra' ELSE 'carga_inicial' END INTO lote,lote_fuente FROM (
   SELECT rl.quantity AS q,rl.unit_cost AS c,true AS de_compra FROM public.inventory_purchase_receipt_lines_net rl
    WHERE rl.laboratory_id=NEW.laboratory_id AND rl.lot_id=NEW.lot_id AND rl.quantity>0
   UNION ALL
   SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines_net il
    WHERE il.laboratory_id=NEW.laboratory_id AND il.lot_id=NEW.lot_id AND il.unit_cost IS NOT NULL AND il.quantity>0) x;
 IF de_correccion THEN
  -- El promedio se recalcula quitando (o devolviendo) la cantidad al costo con que entró (o salió).
  c_prom:=corregido;
  src_prom:=CASE WHEN corregido IS NOT NULL THEN 'correccion' ELSE 'sin_costo' END;
  nuevo:=CASE WHEN c_prom IS NULL THEN st.avg WHEN NEW.quantity>0 AND (st.avg IS NULL OR st.qty<=0) THEN c_prom
   WHEN st.avg IS NULL OR st.qty<=0 OR st.qty+NEW.quantity<=0 THEN st.avg
   ELSE round((st.qty*st.avg+NEW.quantity*c_prom)/(st.qty+NEW.quantity),6) END;
 ELSIF NEW.quantity>0 THEN
  IF de_entrega THEN
   c_prom:=heredado;
   src_prom:=CASE WHEN heredado IS NOT NULL THEN 'entrega' ELSE 'sin_costo' END;
  ELSE
   c_prom:=coalesce(compra,carga,st.avg,ref);
   src_prom:=CASE WHEN compra IS NOT NULL THEN 'compra' WHEN carga IS NOT NULL THEN 'carga_inicial' WHEN st.avg IS NOT NULL THEN 'promedio'
    WHEN ref IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END;
  END IF;
  nuevo:=CASE WHEN c_prom IS NULL THEN st.avg WHEN st.avg IS NULL OR st.qty<=0 THEN c_prom ELSE round((st.qty*st.avg+NEW.quantity*c_prom)/(st.qty+NEW.quantity),6) END;
 ELSE
  c_prom:=coalesce(st.avg,ref);
  src_prom:=CASE WHEN st.avg IS NOT NULL THEN 'promedio' WHEN ref IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END;
  nuevo:=st.avg;
 END IF;
 UPDATE public.inventory_cost_running SET qty=qty+NEW.quantity,avg=nuevo,updated_at=clock_timestamp() WHERE laboratory_id=NEW.laboratory_id AND sku_id=NEW.sku_id;
 INSERT INTO public.inventory_movement_cost_snapshots(laboratory_id,movement_id,sku_id,cost_estandar,source_estandar,cost_promedio,source_promedio,average_after,
  cost_lote,source_lote)
 VALUES(NEW.laboratory_id,NEW.id,NEW.sku_id,ref,CASE WHEN ref IS NULL THEN 'sin_costo' ELSE 'estandar' END,round(c_prom,4),src_prom,round(nuevo,4),
  coalesce(lote,ref),CASE WHEN lote IS NOT NULL THEN lote_fuente WHEN ref IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END);
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.inventory_lot_costs(lab uuid,method text)
RETURNS TABLE(lot_id uuid,sku_id uuid,unit_cost numeric,cost_source text)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF method IS NULL THEN RETURN; END IF;
 IF method='estandar' THEN
  RETURN QUERY SELECT l.id,l.sku_id,p.reference_cost::numeric,CASE WHEN p.reference_cost IS NULL THEN 'sin_costo' ELSE 'estandar' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=lab;
 ELSIF method='identificado_por_lote' THEN
  RETURN QUERY SELECT l.id,l.sku_id,coalesce(x.cost,p.reference_cost::numeric),
   CASE WHEN x.cost IS NOT NULL THEN x.fuente WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
   LEFT JOIN LATERAL (SELECT round(sum(y.q*y.c)/nullif(sum(y.q),0),4) AS cost,CASE WHEN bool_or(y.de_compra) THEN 'compra' ELSE 'carga_inicial' END AS fuente FROM (
     SELECT rl.quantity AS q,rl.unit_cost AS c,true AS de_compra FROM public.inventory_purchase_receipt_lines_net rl
      WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id=l.id AND rl.quantity>0
     UNION ALL
     SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines_net il
      WHERE il.laboratory_id=l.laboratory_id AND il.lot_id=l.id AND il.unit_cost IS NOT NULL AND il.quantity>0) y) x ON true
   WHERE l.laboratory_id=lab;
 ELSIF method='promedio_ponderado' THEN
  RETURN QUERY SELECT l.id,l.sku_id,coalesce(round(r.avg,4),p.reference_cost::numeric),
   CASE WHEN r.avg IS NOT NULL THEN 'promedio' WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
   LEFT JOIN public.inventory_cost_running r ON (r.laboratory_id,r.sku_id)=(l.laboratory_id,l.sku_id)
   WHERE l.laboratory_id=lab;
 ELSE RAISE EXCEPTION 'METODO_COSTEO_INVALIDO: %',method;
 END IF;
END $$;

-- 10. Comandos y privilegios del runtime (src/privilegios/051_correcciones_oc_consumos.js) -----------------------------------
INSERT INTO public.commands(name) VALUES ('corregirConsumo');
GRANT SELECT ON public.inventory_consumptions_net,public.inventory_purchase_receipt_lines_net,public.inventory_initial_load_lines_net TO innovatech_api;
