-- 041 · Cuarentena, evaluación de Calidad y baja de lo no apto. Decisiones de David del 2026-10-04 (docs/ERP-PENDIENTES.md
-- §10–§11):
--  · Cuarentena general: todo lo que entra a un almacén de tipo cuarentena (devolución, recepción o traspaso) queda en
--    evaluación, identificado por su entrada, fuera del disponible y sin otra salida que la evaluación o la baja.
--  · Evaluación (calidad.liberar_material): de lo entregado a un trabajo (apto = sigue con el trabajo; no apto = pendiente de
--    baja) o de lo que está en cuarentena (apto = traspaso al almacén elegido). Siempre con resultado explícito, medición
--    (cantidad, unidad, factor fijo a la unidad de existencia, método y responsable), justificación y el criterio
--    configurado o, sin él, la marca de evaluación manual. El software no decide la aptitud.
--  · Baja de lo no apto (inventario.ajustar): con motivo y referencia a la evaluación, una sola vez. En cuarentena es una
--    salida (merma «baja»); lo entregado ya salió con su entrega y no se descuenta otra vez.

-- 1. Cuarentena general ---------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_quarantine_items (
 laboratory_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), number bigint GENERATED ALWAYS AS IDENTITY,
 movement_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL, unit text NOT NULL,
 origin text NOT NULL CHECK(origin IN ('devolucion','recepcion','ajuste')),
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 pending numeric(14,4) NOT NULL CHECK(pending>=0),                   -- en evaluación
 released numeric(14,4) NOT NULL DEFAULT 0 CHECK(released>=0),       -- apto: traspasado fuera de cuarentena
 rejected numeric(14,4) NOT NULL DEFAULT 0 CHECK(rejected>=0),       -- no apto, pendiente de baja
 written_off numeric(14,4) NOT NULL DEFAULT 0 CHECK(written_off>=0), -- no apto dado de baja
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT inventory_quarantine_items_balance CHECK(pending+released+rejected+written_off=quantity),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,movement_id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id)
);
CREATE INDEX inventory_quarantine_items_open ON public.inventory_quarantine_items(laboratory_id,lot_id,warehouse_id) WHERE pending>0 OR rejected>0;

CREATE FUNCTION public.inventory_guard_quarantine_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'quarantine items are not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.pending<>NEW.quantity OR NEW.revision<>1 THEN RAISE EXCEPTION 'a quarantine item starts in evaluation'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.movement_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.unit,NEW.origin,NEW.quantity,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.movement_id,OLD.sku_id,OLD.lot_id,OLD.warehouse_id,OLD.unit,OLD.origin,OLD.quantity,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.pending>OLD.pending OR NEW.released<OLD.released OR NEW.written_off<OLD.written_off
 THEN RAISE EXCEPTION 'quarantine item transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_quarantine_item() FROM PUBLIC;
CREATE TRIGGER inventory_guard_quarantine_item BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_quarantine_items
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_quarantine_item();

-- Toda entrada a un almacén de tipo cuarentena abre su registro en evaluación (venga del comando que venga), con el instante
-- de su movimiento.
CREATE FUNCTION public.inventory_quarantine_inflow() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.quantity>0 AND EXISTS(SELECT 1 FROM public.inventory_warehouse_profiles wp
   WHERE wp.laboratory_id=NEW.laboratory_id AND wp.warehouse_id=NEW.warehouse_id AND wp.kind='cuarentena') THEN
  INSERT INTO public.inventory_quarantine_items(laboratory_id,movement_id,sku_id,lot_id,warehouse_id,unit,origin,quantity,pending,created_at,updated_at)
  VALUES(NEW.laboratory_id,NEW.id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.unit,
   CASE NEW.movement_type WHEN 'devolucion' THEN 'devolucion' WHEN 'recepcion' THEN 'recepcion' ELSE 'ajuste' END,NEW.quantity,NEW.quantity,
   NEW.created_at,NEW.created_at);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_quarantine_inflow() FROM PUBLIC;
CREATE TRIGGER inventory_quarantine_inflow AFTER INSERT ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.inventory_quarantine_inflow();

-- Ninguna salida deja una posición por debajo de lo que sigue en evaluación o pendiente de baja. La evaluación y la baja
-- primero descuentan y después mueven.
CREATE FUNCTION public.inventory_guard_quarantine_exit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE retenido numeric; saldo numeric;
BEGIN
 IF NEW.quantity>=0 THEN RETURN NULL; END IF;
 SELECT coalesce(sum(q.pending+q.rejected),0) INTO retenido FROM public.inventory_quarantine_items q
  WHERE q.laboratory_id=NEW.laboratory_id AND q.lot_id=NEW.lot_id AND q.warehouse_id=NEW.warehouse_id AND (q.pending>0 OR q.rejected>0);
 IF retenido=0 THEN RETURN NULL; END IF;
 SELECT b.on_hand INTO saldo FROM public.stock_balances b
  WHERE (b.laboratory_id,b.sku_id,b.lot_id,b.warehouse_id)=(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id);
 IF coalesce(saldo,0)<retenido THEN
  RAISE EXCEPTION USING ERRCODE='P0I02', MESSAGE='MATERIAL_EN_EVALUACION: la salida tomaría material en cuarentena que sigue en evaluación o pendiente de baja';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_quarantine_exit() FROM PUBLIC;
CREATE TRIGGER inventory_guard_quarantine_exit AFTER INSERT ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_quarantine_exit();

-- 2. Evaluaciones de Calidad ------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_material_evaluations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 subject text NOT NULL CHECK(subject IN ('entrega','cuarentena')),
 delivery_movement_id uuid, item_id uuid,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, unit text NOT NULL,
 result text NOT NULL CHECK(result IN ('apto','no_apto')),
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 measured_quantity numeric(14,4) NOT NULL CHECK(measured_quantity>0),
 measured_unit text NOT NULL CHECK(length(btrim(measured_unit)) BETWEEN 1 AND 40),
 measure_factor numeric(18,6) NOT NULL CHECK(measure_factor>0),
 measure_method text NOT NULL CHECK(measure_method IN ('conteo','pesaje','volumen')),
 measured_by uuid NOT NULL,
 criterion jsonb CHECK(criterion IS NULL OR jsonb_typeof(criterion)='object'),  -- NULL: evaluación manual (sin criterio configurado)
 justification text NOT NULL CHECK(length(btrim(justification)) BETWEEN 1 AND 2000),
 work_revision bigint, destination_warehouse_id uuid, transfer_id uuid,
 evaluated_by uuid NOT NULL, operation_id uuid NOT NULL, evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((subject='entrega')=(delivery_movement_id IS NOT NULL)), CHECK((subject='cuarentena')=(item_id IS NOT NULL)),
 CHECK((subject='entrega' AND result='apto')=(work_revision IS NOT NULL)),
 CHECK((subject='cuarentena' AND result='apto')=(transfer_id IS NOT NULL)), CHECK((transfer_id IS NULL)=(destination_warehouse_id IS NULL)),
 CHECK(quantity=round(measured_quantity*measure_factor,4)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,transfer_id),
 FOREIGN KEY(laboratory_id,delivery_movement_id) REFERENCES public.inventory_delivery_custody(laboratory_id,delivery_movement_id),
 FOREIGN KEY(laboratory_id,item_id) REFERENCES public.inventory_quarantine_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,measured_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,destination_warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,transfer_id) REFERENCES public.inventory_transfers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,evaluated_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_material_evaluations_delivery ON public.inventory_material_evaluations(laboratory_id,delivery_movement_id) WHERE delivery_movement_id IS NOT NULL;
CREATE INDEX inventory_material_evaluations_item ON public.inventory_material_evaluations(laboratory_id,item_id) WHERE item_id IS NOT NULL;
CREATE FUNCTION public.inventory_guard_evaluation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s record; t record; k text;
BEGIN
 IF NEW.subject='entrega' THEN
  SELECT c.sku_id,c.lot_id,c.unit INTO s FROM public.inventory_delivery_custody c WHERE c.laboratory_id=NEW.laboratory_id AND c.delivery_movement_id=NEW.delivery_movement_id;
 ELSE
  SELECT q.sku_id,q.lot_id,q.unit,q.warehouse_id INTO s FROM public.inventory_quarantine_items q WHERE q.laboratory_id=NEW.laboratory_id AND q.id=NEW.item_id;
 END IF;
 IF (s.sku_id,s.lot_id,s.unit) IS DISTINCT FROM (NEW.sku_id,NEW.lot_id,NEW.unit) THEN RAISE EXCEPTION 'an evaluation mirrors its material'; END IF;
 IF NEW.transfer_id IS NOT NULL THEN
  SELECT x.lot_id,x.from_warehouse_id,x.to_warehouse_id,x.quantity INTO t FROM public.inventory_transfers x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.transfer_id;
  SELECT coalesce(wp.kind,'') INTO k FROM public.inventory_warehouse_profiles wp WHERE wp.laboratory_id=NEW.laboratory_id AND wp.warehouse_id=NEW.destination_warehouse_id;
  IF t.lot_id IS DISTINCT FROM NEW.lot_id OR t.from_warehouse_id IS DISTINCT FROM s.warehouse_id OR t.to_warehouse_id IS DISTINCT FROM NEW.destination_warehouse_id
   OR t.quantity IS DISTINCT FROM NEW.quantity OR coalesce(k,'')='cuarentena'
  THEN RAISE EXCEPTION 'an approved evaluation releases its quantity out of quarantine'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_evaluation() FROM PUBLIC;
CREATE TRIGGER inventory_guard_evaluation BEFORE INSERT ON public.inventory_material_evaluations FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_evaluation();
CREATE TRIGGER immutable_inventory_material_evaluation BEFORE UPDATE OR DELETE ON public.inventory_material_evaluations
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 3. Bajas de lo no apto (Almacén) --------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_material_disposals (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 evaluation_id uuid NOT NULL, quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 reason_catalog text NOT NULL DEFAULT 'motivos_merma' CHECK(reason_catalog='motivos_merma'), reason_code text NOT NULL,
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 loss_id uuid,   -- en cuarentena: la merma «baja» (salida); entregado: NULL (la salida ya ocurrió con la entrega)
 executed_by uuid NOT NULL, operation_id uuid NOT NULL, executed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,loss_id),
 FOREIGN KEY(laboratory_id,evaluation_id) REFERENCES public.inventory_material_evaluations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reason_catalog,reason_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,loss_id) REFERENCES public.inventory_losses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,executed_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_material_disposals_evaluation ON public.inventory_material_disposals(laboratory_id,evaluation_id);
CREATE FUNCTION public.inventory_guard_disposal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE e record; l record;
BEGIN
 SELECT x.subject,x.result,x.quantity,x.lot_id,x.item_id INTO e FROM public.inventory_material_evaluations x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.evaluation_id;
 IF e.result IS DISTINCT FROM 'no_apto' THEN RAISE EXCEPTION 'only material evaluated as not apt is written off'; END IF;
 IF (e.subject='cuarentena')<>(NEW.loss_id IS NOT NULL) THEN RAISE EXCEPTION 'quarantine write-offs are a stock exit; delivered material is not taken out twice'; END IF;
 IF NEW.loss_id IS NOT NULL THEN
  SELECT x.kind,x.lot_id,x.quantity,x.warehouse_id INTO l FROM public.inventory_losses x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.loss_id;
  IF l.kind IS DISTINCT FROM 'baja' OR l.lot_id IS DISTINCT FROM e.lot_id OR l.quantity IS DISTINCT FROM NEW.quantity
   OR l.warehouse_id IS DISTINCT FROM (SELECT q.warehouse_id FROM public.inventory_quarantine_items q WHERE q.laboratory_id=NEW.laboratory_id AND q.id=e.item_id)
  THEN RAISE EXCEPTION 'a write-off mirrors its loss'; END IF;
 END IF;
 IF (SELECT coalesce(sum(d.quantity),0) FROM public.inventory_material_disposals d WHERE d.laboratory_id=NEW.laboratory_id AND d.evaluation_id=NEW.evaluation_id)
   +NEW.quantity>e.quantity
 THEN RAISE EXCEPTION 'a write-off cannot exceed what was evaluated as not apt'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_disposal() FROM PUBLIC;
CREATE TRIGGER inventory_guard_disposal BEFORE INSERT ON public.inventory_material_disposals FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_disposal();
CREATE TRIGGER immutable_inventory_material_disposal BEFORE UPDATE OR DELETE ON public.inventory_material_disposals
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- La bitácora de la custodia (040) cita la evaluación (conservado, no apto) y la baja.
ALTER TABLE public.inventory_custody_entries
 ADD FOREIGN KEY(laboratory_id,evaluation_id) REFERENCES public.inventory_material_evaluations(laboratory_id,id),
 ADD FOREIGN KEY(laboratory_id,disposal_id) REFERENCES public.inventory_material_disposals(laboratory_id,id);

-- 4. Coherencia al confirmar: lo conservado, lo no apto y lo dado de baja de cada entrega coinciden con sus evaluaciones y
--    bajas; cada registro de cuarentena, con las suyas.
CREATE FUNCTION public.inventory_evaluation_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d uuid; it uuid; c record; e record; x record; v record;
BEGIN
 IF TG_TABLE_NAME='inventory_delivery_custody' THEN d:=NEW.delivery_movement_id;
 ELSIF TG_TABLE_NAME='inventory_quarantine_items' THEN it:=NEW.id;
 ELSIF TG_TABLE_NAME='inventory_material_evaluations' THEN d:=NEW.delivery_movement_id; it:=NEW.item_id;
 ELSIF TG_TABLE_NAME='inventory_material_disposals' THEN
  SELECT x2.delivery_movement_id,x2.item_id INTO v FROM public.inventory_material_evaluations x2 WHERE x2.laboratory_id=NEW.laboratory_id AND x2.id=NEW.evaluation_id;
  d:=v.delivery_movement_id; it:=v.item_id;
 ELSE RETURN NULL;
 END IF;
 IF d IS NOT NULL THEN
  SELECT coalesce(sum(quantity) FILTER (WHERE kind='conservado'),0) AS conservado,coalesce(sum(quantity) FILTER (WHERE kind='no_apto'),0) AS no_apto,
    coalesce(sum(quantity) FILTER (WHERE kind='baja'),0) AS baja
   INTO e FROM public.inventory_custody_entries y WHERE y.laboratory_id=NEW.laboratory_id AND y.delivery_movement_id=d;
  SELECT coalesce(sum(m.quantity) FILTER (WHERE m.result='apto'),0) AS apto,coalesce(sum(m.quantity) FILTER (WHERE m.result='no_apto'),0) AS no_apto,
    coalesce((SELECT sum(dd.quantity) FROM public.inventory_material_disposals dd JOIN public.inventory_material_evaluations mm
      ON (mm.laboratory_id,mm.id)=(dd.laboratory_id,dd.evaluation_id) WHERE mm.laboratory_id=NEW.laboratory_id AND mm.delivery_movement_id=d),0) AS baja
   INTO x FROM public.inventory_material_evaluations m WHERE m.laboratory_id=NEW.laboratory_id AND m.delivery_movement_id=d;
  IF x.apto<>e.conservado OR x.no_apto<>e.no_apto OR x.baja<>e.baja THEN RAISE EXCEPTION 'delivery custody disagrees with its evaluations (%)',d; END IF;
 END IF;
 IF it IS NOT NULL THEN
  SELECT * INTO c FROM public.inventory_quarantine_items q WHERE q.laboratory_id=NEW.laboratory_id AND q.id=it;
  SELECT coalesce(sum(m.quantity) FILTER (WHERE m.result='apto'),0) AS apto,coalesce(sum(m.quantity) FILTER (WHERE m.result='no_apto'),0) AS no_apto,
    coalesce((SELECT sum(dd.quantity) FROM public.inventory_material_disposals dd JOIN public.inventory_material_evaluations mm
      ON (mm.laboratory_id,mm.id)=(dd.laboratory_id,dd.evaluation_id) WHERE mm.laboratory_id=NEW.laboratory_id AND mm.item_id=it),0) AS baja
   INTO x FROM public.inventory_material_evaluations m WHERE m.laboratory_id=NEW.laboratory_id AND m.item_id=it;
  IF c.released<>x.apto OR c.rejected+c.written_off<>x.no_apto OR c.written_off<>x.baja THEN RAISE EXCEPTION 'quarantine item disagrees with its evaluations (%)',it; END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_evaluation_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_evaluation_consistency AFTER INSERT OR UPDATE ON public.inventory_delivery_custody
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_evaluation_consistency();
CREATE CONSTRAINT TRIGGER inventory_evaluation_consistency AFTER INSERT OR UPDATE ON public.inventory_quarantine_items
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_evaluation_consistency();
CREATE CONSTRAINT TRIGGER inventory_evaluation_consistency AFTER INSERT ON public.inventory_material_evaluations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_evaluation_consistency();
CREATE CONSTRAINT TRIGGER inventory_evaluation_consistency AFTER INSERT ON public.inventory_material_disposals
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_evaluation_consistency();

-- 5. Permiso específico de evaluación y liberación (se concede por rol; nunca aquí), comandos y privilegios del runtime
--    (src/privilegios/041_cuarentena_evaluacion.js).
INSERT INTO public.permissions(code) VALUES ('calidad.liberar_material');
INSERT INTO public.commands(name) VALUES ('evaluarMaterial'),('darDeBajaNoApto');
GRANT SELECT,INSERT ON public.inventory_quarantine_items,public.inventory_material_evaluations,public.inventory_material_disposals TO innovatech_api;
GRANT UPDATE(pending,released,rejected,written_off,revision,updated_at) ON public.inventory_quarantine_items TO innovatech_api;
