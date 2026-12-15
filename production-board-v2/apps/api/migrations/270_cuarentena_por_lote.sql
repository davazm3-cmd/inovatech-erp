-- 270 · Cuarentena por lote en la Bodega única (decisiones de David del 2026-12-14 y 2026-12-15; INV-01; PEND-15-020).
--  · Lo dañado o lo que pide evaluación entra a la Bodega como un LOTE PROPIO «en revisión» (stock_lots.review_of_lot_id = lote
--    original del proveedor). Un lote en revisión por lote original. Siempre lleva su retención «cuarentena» (en todos los
--    almacenes), que la base asegura en cada entrada.
--  · Toda entrada a un lote en revisión abre su registro en evaluación (inventory_quarantine_items), igual que la entrada a un
--    almacén de tipo cuarentena (041), que se conserva mientras existan bases con ese almacén.
--  · Apto vuelve al lote original con un par de ajustes (sale del lote en revisión y entra al original, misma cantidad y almacén);
--    la evaluación guarda los dos movimientos. Las evaluaciones viejas conservan su traspaso.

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
  SELECT m.sku_id,m.lot_id,m.warehouse_id,m.quantity,m.movement_type INTO o FROM public.stock_movements m WHERE m.laboratory_id=NEW.laboratory_id AND m.id=NEW.release_out_movement_id;
  SELECT m.sku_id,m.lot_id,m.warehouse_id,m.quantity,m.movement_type INTO i FROM public.stock_movements m WHERE m.laboratory_id=NEW.laboratory_id AND m.id=NEW.release_in_movement_id;
  IF original IS NULL
   OR (o.sku_id,o.lot_id,o.warehouse_id,o.quantity,o.movement_type) IS DISTINCT FROM (NEW.sku_id,NEW.lot_id,s.warehouse_id,-NEW.quantity,'ajuste')
   OR (i.sku_id,i.lot_id,i.warehouse_id,i.quantity,i.movement_type) IS DISTINCT FROM (NEW.sku_id,original,s.warehouse_id,NEW.quantity,'ajuste')
  THEN RAISE EXCEPTION 'an approved evaluation returns its quantity from the review lot to its original lot'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 4. Esta migración altera tablas fuente de Historial (100) y Unidades (101) (stock_lots, stock_movements): se recertifican como en
-- la 257.
SELECT public.history_change_rebuild();
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
