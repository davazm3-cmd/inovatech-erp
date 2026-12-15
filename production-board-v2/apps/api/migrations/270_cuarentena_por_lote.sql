-- 270 · Cuarentena por lote en la Bodega única (decisiones de David del 2026-12-14 y 2026-12-15; INV-01; PEND-15-020).
--  · Lo dañado o lo que pide evaluación entra a la Bodega como un LOTE PROPIO «en revisión» (stock_lots.review_of_lot_id = lote
--    original del proveedor). Un lote en revisión por lote original. Siempre lleva su retención «cuarentena» (en todos los
--    almacenes), que la base asegura en cada entrada.
--  · Toda entrada a un lote en revisión abre su registro en evaluación (inventory_quarantine_items), igual que la entrada a un
--    almacén de tipo cuarentena (041), que se conserva mientras existan bases con ese almacén.
--  · Apto vuelve al lote original con un par de ajustes (sale del lote en revisión y entra al original, misma cantidad y almacén);
--    la evaluación guarda los dos movimientos. Las evaluaciones viejas conservan su traspaso.

-- 0. Certificados de Salud: se anota cuáles eran válidos antes de alterar tablas vigiladas (patrón de la 264 y la 265).
DO $$
BEGIN
 PERFORM set_config('innovatech.m270_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m270_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m270_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m270_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m270_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m270_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- 1. Lote en revisión -------------------------------------------------------------------------------------------------------
ALTER TABLE public.stock_lots ADD COLUMN review_of_lot_id uuid;
ALTER TABLE public.stock_lots ADD CONSTRAINT stock_lots_review_of_fkey
 FOREIGN KEY(laboratory_id,review_of_lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id);
ALTER TABLE public.stock_lots ADD CONSTRAINT stock_lots_review_of_self CHECK(review_of_lot_id IS DISTINCT FROM id);
CREATE UNIQUE INDEX stock_lots_review_of_unico ON public.stock_lots(laboratory_id,review_of_lot_id) WHERE review_of_lot_id IS NOT NULL;

-- Un lote en revisión apunta a un lote normal, nunca a otro lote en revisión.
CREATE FUNCTION public.inventory_guard_review_lot() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.review_of_lot_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.stock_lots o
   WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.review_of_lot_id AND o.review_of_lot_id IS NOT NULL) THEN
  RAISE EXCEPTION 'a review lot points to an ordinary lot';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_review_lot() FROM PUBLIC;
CREATE TRIGGER inventory_guard_review_lot BEFORE INSERT ON public.stock_lots FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_review_lot();
GRANT INSERT(review_of_lot_id) ON public.stock_lots TO innovatech_api;

-- 2. Retención y registro en evaluación de cada entrada a un lote en revisión -------------------------------------------------
-- La retención «cuarentena» (en todos los almacenes) se crea con la operación de la entrada si el lote no tiene una vigente.
CREATE FUNCTION public.inventory_review_lot_hold() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.quantity>0 AND EXISTS(SELECT 1 FROM public.stock_lots l WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.lot_id AND l.review_of_lot_id IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.inventory_lot_holds h WHERE h.laboratory_id=NEW.laboratory_id AND h.lot_id=NEW.lot_id AND h.kind='cuarentena'
   AND h.warehouse_id IS NULL AND h.released_at IS NULL AND h.recall_id IS NULL) THEN
  INSERT INTO public.inventory_lot_holds(laboratory_id,id,lot_id,sku_id,warehouse_id,kind,reason,created_by,operation_id)
  VALUES(NEW.laboratory_id,gen_random_uuid(),NEW.lot_id,NEW.sku_id,NULL,'cuarentena','En revisión: espera el dictamen de Calidad',NEW.actor_id,NEW.operation_id);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_review_lot_hold() FROM PUBLIC;
CREATE TRIGGER inventory_review_lot_hold AFTER INSERT ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.inventory_review_lot_hold();

CREATE OR REPLACE FUNCTION public.inventory_quarantine_inflow() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.quantity>0 AND (
   EXISTS(SELECT 1 FROM public.stock_lots l WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.lot_id AND l.review_of_lot_id IS NOT NULL)
   OR EXISTS(SELECT 1 FROM public.inventory_warehouse_profiles wp
    WHERE wp.laboratory_id=NEW.laboratory_id AND wp.warehouse_id=NEW.warehouse_id AND wp.kind='cuarentena')) THEN
  INSERT INTO public.inventory_quarantine_items(laboratory_id,movement_id,sku_id,lot_id,warehouse_id,unit,origin,quantity,pending,created_at,updated_at)
  VALUES(NEW.laboratory_id,NEW.id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.unit,
   CASE NEW.movement_type WHEN 'devolucion' THEN 'devolucion' WHEN 'recepcion' THEN 'recepcion' ELSE 'ajuste' END,NEW.quantity,NEW.quantity,
   NEW.created_at,NEW.created_at);
 END IF;
 RETURN NULL;
END $$;

-- 3. Apto vuelve al lote original -------------------------------------------------------------------------------------------
ALTER TABLE public.inventory_material_evaluations ADD COLUMN release_out_movement_id uuid, ADD COLUMN release_in_movement_id uuid;
ALTER TABLE public.inventory_material_evaluations
 ADD CONSTRAINT inventory_material_evaluations_release_out_fkey FOREIGN KEY(laboratory_id,release_out_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 ADD CONSTRAINT inventory_material_evaluations_release_in_fkey FOREIGN KEY(laboratory_id,release_in_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 ADD CONSTRAINT inventory_material_evaluations_release_pair CHECK((release_out_movement_id IS NULL)=(release_in_movement_id IS NULL)),
 ADD CONSTRAINT inventory_material_evaluations_release_or_transfer CHECK(transfer_id IS NULL OR release_in_movement_id IS NULL),
 ADD CONSTRAINT inventory_material_evaluations_release_in_unico UNIQUE(laboratory_id,release_in_movement_id),
 ADD CONSTRAINT inventory_material_evaluations_release_out_unico UNIQUE(laboratory_id,release_out_movement_id);
-- Antes (041): un apto de cuarentena exigía un traspaso. Ahora, un traspaso (historia) o el regreso al lote original.
DO $$
DECLARE n text;
BEGIN
 SELECT conname INTO n FROM pg_constraint WHERE conrelid='public.inventory_material_evaluations'::regclass AND contype='c'
  AND pg_get_constraintdef(oid) LIKE '%''cuarentena''::text) AND (result = ''apto''::text)) = (transfer_id IS NOT NULL)%';
 IF n IS NULL THEN RAISE EXCEPTION 'no se encontró la regla de 041 que ata el apto de cuarentena al traspaso'; END IF;
 EXECUTE format('ALTER TABLE public.inventory_material_evaluations DROP CONSTRAINT %I', n);
END $$;
ALTER TABLE public.inventory_material_evaluations ADD CONSTRAINT inventory_material_evaluations_apto_sale
 CHECK((subject='cuarentena' AND result='apto')=(transfer_id IS NOT NULL OR release_in_movement_id IS NOT NULL));

CREATE OR REPLACE FUNCTION public.inventory_guard_evaluation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s record; t record; k text; o record; i record; original uuid;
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
 IF NEW.release_in_movement_id IS NOT NULL THEN
  SELECT l.review_of_lot_id INTO original FROM public.stock_lots l WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.lot_id;
  SELECT m.sku_id,m.lot_id,m.warehouse_id,m.quantity,m.movement_type,m.operation_id INTO o FROM public.stock_movements m WHERE m.laboratory_id=NEW.laboratory_id AND m.id=NEW.release_out_movement_id;
  SELECT m.sku_id,m.lot_id,m.warehouse_id,m.quantity,m.movement_type,m.operation_id INTO i FROM public.stock_movements m WHERE m.laboratory_id=NEW.laboratory_id AND m.id=NEW.release_in_movement_id;
  IF original IS NULL
   -- Los dos ajustes son de la misma operación que la evaluación (no se apunta a otro par de iguales características).
   OR (o.sku_id,o.lot_id,o.warehouse_id,o.quantity,o.movement_type,o.operation_id) IS DISTINCT FROM (NEW.sku_id,NEW.lot_id,s.warehouse_id,-NEW.quantity,'ajuste',NEW.operation_id)
   OR (i.sku_id,i.lot_id,i.warehouse_id,i.quantity,i.movement_type,i.operation_id) IS DISTINCT FROM (NEW.sku_id,original,s.warehouse_id,NEW.quantity,'ajuste',NEW.operation_id)
  THEN RAISE EXCEPTION 'an approved evaluation returns its quantity from the review lot to its original lot'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 3b. Una devolución que pide evaluación entra directo al lote «en revisión» de su lote: su movimiento puede ir a ese lote. Cuerpo
-- de la 040 con esa excepción.
CREATE OR REPLACE FUNCTION public.inventory_guard_delivery_return() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m record; p record;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'delivery returns are not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.parent_return_id IS NULL THEN
   IF NEW.status<>'registrada' OR NEW.revision<>1 THEN RAISE EXCEPTION 'a return starts registered'; END IF;
  ELSE
   -- Resto de una cuantificación parcial: ya se recibió físicamente con su madre y sigue sin cuantificar.
   SELECT * INTO p FROM public.inventory_delivery_returns x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.parent_return_id;
   IF p.status IS DISTINCT FROM 'sin_cuantificar' OR NEW.status<>'sin_cuantificar' OR NEW.revision<>1 OR NEW.quantity>=p.quantity
    OR ROW(NEW.delivery_movement_id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.unit)
     IS DISTINCT FROM ROW(p.delivery_movement_id,p.order_id,p.work_id,p.sku_id,p.lot_id,p.unit)
    OR ROW(NEW.received_by,NEW.reception_operation_id,NEW.received_at,NEW.reception_note)
     IS DISTINCT FROM ROW(p.received_by,p.reception_operation_id,p.received_at,p.reception_note)
   THEN RAISE EXCEPTION 'a partial quantification remainder mirrors its return'; END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.inventory_delivery_custody c WHERE c.laboratory_id=NEW.laboratory_id AND c.delivery_movement_id=NEW.delivery_movement_id
    AND (c.order_id,c.work_id,c.sku_id,c.lot_id,c.unit)=(NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.unit))
  THEN RAISE EXCEPTION 'a return mirrors its delivery'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.delivery_movement_id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.unit,NEW.quantity,NEW.note,
   NEW.registered_by,NEW.operation_id,NEW.registered_at,NEW.parent_return_id)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.delivery_movement_id,OLD.order_id,OLD.work_id,OLD.sku_id,OLD.lot_id,OLD.unit,OLD.quantity,OLD.note,
   OLD.registered_by,OLD.operation_id,OLD.registered_at,OLD.parent_return_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='recibida'
  OR NOT ((OLD.status='registrada' AND NEW.status IN ('recibida','sin_cuantificar')) OR (OLD.status='sin_cuantificar' AND NEW.status='recibida'))
 THEN RAISE EXCEPTION 'return transition not allowed'; END IF;
 IF OLD.status='sin_cuantificar' AND (ROW(NEW.received_by,NEW.reception_operation_id,NEW.received_at,NEW.reception_note)
   IS DISTINCT FROM ROW(OLD.received_by,OLD.reception_operation_id,OLD.received_at,OLD.reception_note) OR NEW.quantified_by IS NULL)
 THEN RAISE EXCEPTION 'quantifying keeps the physical reception'; END IF;
 IF NEW.status='recibida' THEN
  SELECT x.movement_type,x.quantity,x.sku_id,x.lot_id,x.warehouse_id,x.work_id,x.order_id INTO m
   FROM public.stock_movements x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.movement_id;
  IF m.movement_type IS DISTINCT FROM 'devolucion' OR m.quantity IS DISTINCT FROM NEW.received_quantity OR m.sku_id IS DISTINCT FROM NEW.sku_id
   OR (m.lot_id IS DISTINCT FROM NEW.lot_id AND NOT EXISTS(SELECT 1 FROM public.stock_lots rl
     WHERE rl.laboratory_id=NEW.laboratory_id AND rl.id=m.lot_id AND rl.review_of_lot_id=NEW.lot_id))
   OR m.warehouse_id IS DISTINCT FROM NEW.warehouse_id OR m.work_id IS DISTINCT FROM NEW.work_id
   OR m.order_id IS DISTINCT FROM NEW.order_id
  THEN RAISE EXCEPTION 'a reception mirrors its movement'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 3c. Lo que un trabajo devuelve para que Calidad lo evalúe entra al lote «en revisión» de su lote. Cuerpo de la 040 con esa excepción.
CREATE OR REPLACE FUNCTION public.inventory_guard_custody_return() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE k record; m record;
BEGIN
 SELECT order_id,work_id,sku_id,lot_id INTO k FROM public.inventory_delivery_custody WHERE laboratory_id=NEW.laboratory_id AND delivery_movement_id=NEW.delivery_movement_id;
 SELECT movement_type,order_id,work_id,sku_id,lot_id,quantity INTO m FROM public.stock_movements WHERE laboratory_id=NEW.laboratory_id AND id=NEW.movement_id;
 IF m.movement_type IS DISTINCT FROM 'devolucion' OR ROW(m.order_id,m.work_id,m.sku_id) IS DISTINCT FROM ROW(k.order_id,k.work_id,k.sku_id)
  OR (m.lot_id IS DISTINCT FROM k.lot_id AND NOT EXISTS(SELECT 1 FROM public.stock_lots rl
    WHERE rl.laboratory_id=NEW.laboratory_id AND rl.id=m.lot_id AND rl.review_of_lot_id=k.lot_id))
  OR m.quantity IS DISTINCT FROM NEW.quantity
 THEN RAISE EXCEPTION 'a return by unit mirrors its return movement'; END IF;
 RETURN NEW;
END $$;

-- 4. Costo: un lote en revisión no tiene compra ni carga propias; su costo por lote es el de su lote original. Cuerpos de la 067
-- con el lote base (coalesce(review_of_lot_id,id)).
CREATE OR REPLACE FUNCTION public.inventory_freeze_movement_cost() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st record; ref numeric; compra numeric; carga numeric; heredado numeric; de_entrega boolean:=false; corregido numeric; de_correccion boolean:=false;
 lote numeric; lote_fuente text; c_prom numeric; src_prom text; nuevo numeric; lote_base uuid;
BEGIN
 IF EXISTS(SELECT 1 FROM public.inventory_movement_cost_snapshots s WHERE s.laboratory_id=NEW.laboratory_id AND s.movement_id=NEW.id) THEN RETURN NULL; END IF;
 -- 270: un lote en revisión se costea con las compras y la carga de su lote original.
 SELECT coalesce(l.review_of_lot_id,l.id) INTO lote_base FROM public.stock_lots l WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.lot_id;
 INSERT INTO public.inventory_cost_running(laboratory_id,sku_id) VALUES(NEW.laboratory_id,NEW.sku_id) ON CONFLICT DO NOTHING;
 SELECT r.qty,r.avg INTO st FROM public.inventory_cost_running r WHERE r.laboratory_id=NEW.laboratory_id AND r.sku_id=NEW.sku_id FOR UPDATE;
 -- AUD-36 (067): una referencia cero es «sin referencia».
 SELECT nullif(p.reference_cost,0) INTO ref FROM public.inventory_sku_profiles p WHERE p.laboratory_id=NEW.laboratory_id AND p.sku_id=NEW.sku_id;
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
    WHERE rl.laboratory_id=NEW.laboratory_id AND rl.lot_id IN (SELECT x.id FROM public.stock_lots x WHERE x.laboratory_id=NEW.laboratory_id AND (x.id=lote_base OR x.review_of_lot_id=lote_base)) AND rl.quantity>0
   UNION ALL
   SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines_net il
    WHERE il.laboratory_id=NEW.laboratory_id AND il.lot_id IN (SELECT x.id FROM public.stock_lots x WHERE x.laboratory_id=NEW.laboratory_id AND (x.id=lote_base OR x.review_of_lot_id=lote_base)) AND il.unit_cost IS NOT NULL AND il.quantity>0) x;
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
-- Sin SET, como en la 054/067: el planificador la expande en la consulta (H-10); el cuerpo va calificado (EN_LINEA en rls-security-definer).
LANGUAGE sql STABLE AS $$
 SELECT l.id,l.sku_id,
   CASE method WHEN 'estandar' THEN nullif(p.reference_cost,0)::numeric
    WHEN 'identificado_por_lote' THEN coalesce(x.cost,nullif(p.reference_cost,0)::numeric)
    ELSE coalesce(round(r.avg,4),nullif(p.reference_cost,0)::numeric) END,
   CASE method WHEN 'estandar' THEN CASE WHEN nullif(p.reference_cost,0) IS NULL THEN 'sin_costo' ELSE 'estandar' END
    WHEN 'identificado_por_lote' THEN CASE WHEN x.cost IS NOT NULL THEN x.fuente WHEN nullif(p.reference_cost,0) IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
    ELSE CASE WHEN r.avg IS NOT NULL THEN 'promedio' WHEN nullif(p.reference_cost,0) IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END END
 FROM public.stock_lots l
 LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
 LEFT JOIN public.inventory_cost_running r ON (r.laboratory_id,r.sku_id)=(l.laboratory_id,l.sku_id) AND method='promedio_ponderado'
 LEFT JOIN LATERAL (SELECT round(sum(y.q*y.c)/nullif(sum(y.q),0),4) AS cost,CASE WHEN bool_or(y.de_compra) THEN 'compra' ELSE 'carga_inicial' END AS fuente FROM (
     SELECT rl.quantity AS q,rl.unit_cost AS c,true AS de_compra FROM public.inventory_purchase_receipt_lines_net rl
      WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id IN (SELECT x.id FROM public.stock_lots x WHERE x.laboratory_id=l.laboratory_id AND (x.id=coalesce(l.review_of_lot_id,l.id) OR x.review_of_lot_id=coalesce(l.review_of_lot_id,l.id))) AND rl.quantity>0
     UNION ALL
     SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines_net il
      WHERE il.laboratory_id=l.laboratory_id AND il.lot_id IN (SELECT x.id FROM public.stock_lots x WHERE x.laboratory_id=l.laboratory_id AND (x.id=coalesce(l.review_of_lot_id,l.id) OR x.review_of_lot_id=coalesce(l.review_of_lot_id,l.id))) AND il.unit_cost IS NOT NULL AND il.quantity>0) y) x ON method='identificado_por_lote'
 WHERE l.laboratory_id=lab AND public.inventory_cost_method_valid(method)
$$;

-- 4b. Bodega única (David, 2026-12-15): no se crean almacenes de tipo cuarentena (la cuarentena es por lote). Los perfiles que ya
-- lo eran se conservan para consulta.
CREATE FUNCTION public.inventory_guard_no_quarantine_profile() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.kind='cuarentena' AND (TG_OP='INSERT' OR OLD.kind IS DISTINCT FROM 'cuarentena') THEN
  RAISE EXCEPTION 'quarantine is by lot: no new quarantine warehouses';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_no_quarantine_profile() FROM PUBLIC;
CREATE TRIGGER inventory_guard_no_quarantine_profile BEFORE INSERT OR UPDATE OF kind ON public.inventory_warehouse_profiles
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_no_quarantine_profile();

-- 4d. La retención «cuarentena» propia de un lote en revisión no se libera: lo que contiene lo resuelve la evaluación de Calidad.
CREATE FUNCTION public.inventory_guard_review_hold_release() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL AND OLD.kind='cuarentena' AND OLD.recall_id IS NULL
  AND EXISTS(SELECT 1 FROM public.stock_lots l WHERE l.laboratory_id=OLD.laboratory_id AND l.id=OLD.lot_id AND l.review_of_lot_id IS NOT NULL) THEN
  RAISE EXCEPTION 'review lot hold is released only by the quality evaluation';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_review_hold_release() FROM PUBLIC;
CREATE TRIGGER inventory_guard_review_hold_release BEFORE UPDATE OF released_at ON public.inventory_lot_holds
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_review_hold_release();

-- 4c. Bodega única (David, 2026-12-15, «Desecharlo»; 2026-12-15: «no te detengas por si alguno tiene existencia porque son datos
-- desechables»): los almacenes que no son la Bodega (producción, salida, cuarentena de antes) se desactivan aunque conserven
-- existencia, reservas o compras abiertas: eso se desecha con ellos, sin conversión ni traspaso a la Bodega. El almacén queda
-- inactivo (no se reactiva, no recibe ni se cuenta); su existencia y sus reservas quedan como están y, si hiciera falta, se dan
-- de baja o se cancelan por la vía normal. Su código queda en el registro de la migración. Solo el dueño de la base la llama.
CREATE FUNCTION public.inventory_retire_legacy_warehouses(lab uuid) RETURNS integer LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE pendientes text; desechados text; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.warehouses w WHERE w.laboratory_id=lab AND w.is_default AND w.active) THEN
  RAISE EXCEPTION 'BODEGA_UNICA: el laboratorio no tiene Bodega (almacén predeterminado activo); no se desactiva ningún almacén';
 END IF;
 -- La bitácora exige un usuario y una migración no lo tiene: los códigos quedan en el registro de la migración (NOTICE).
 SELECT string_agg(w.code,', ' ORDER BY w.code) INTO pendientes FROM public.warehouses w WHERE w.laboratory_id=lab AND w.active AND NOT w.is_default;
 SELECT string_agg(w.code,', ' ORDER BY w.code) INTO desechados FROM public.warehouses w
  WHERE w.laboratory_id=lab AND w.active AND NOT w.is_default AND (
   EXISTS(SELECT 1 FROM public.stock_balances b WHERE b.laboratory_id=lab AND b.warehouse_id=w.id AND b.on_hand<>0)
   OR EXISTS(SELECT 1 FROM public.stock_reservations r WHERE r.laboratory_id=lab AND r.warehouse_id=w.id AND r.status IN ('reservada','faltante'))
   OR EXISTS(SELECT 1 FROM public.inventory_purchase_orders o WHERE o.laboratory_id=lab AND o.warehouse_id=w.id AND o.status IN ('borrador','enviada','parcial')));
 UPDATE public.warehouses w SET active=false WHERE w.laboratory_id=lab AND w.active AND NOT w.is_default;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n>0 THEN RAISE NOTICE 'bodega única: almacenes desactivados: %',pendientes; END IF;
 IF desechados IS NOT NULL THEN RAISE NOTICE 'bodega única: se desechan con su existencia, reservas o compras abiertas: %',desechados; END IF;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.inventory_retire_legacy_warehouses(uuid) FROM PUBLIC;
SELECT public.inventory_retire_legacy_warehouses(x.laboratory_id) FROM (SELECT DISTINCT laboratory_id FROM public.warehouses) x;

-- 5. Esta migración altera tablas vigiladas (stock_lots, stock_movements, inventory_material_evaluations, warehouses): solo se
-- renuevan los certificados que eran válidos antes (sección 0), y ninguno válido puede quedar inválido.
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m270_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m270_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m270_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m270_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m270_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m270_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m270_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m270_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m270_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m270_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m270_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m270_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 270 quedó inválido tras renovarlo';
 END IF;
END $$;
