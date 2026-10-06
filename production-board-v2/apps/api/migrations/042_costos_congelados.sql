-- 042 · Costo congelado por movimiento, cargos de material y valor en custodia (decisiones de David del 2026-10-04,
-- docs/ERP-PENDIENTES.md §10–§11):
--  · Cada movimiento fija al confirmarse su costo unitario con los tres métodos a la vez (estándar, promedio ponderado e
--    identificado por lote) y su procedencia: documento de compra, costo de la entrega de la que vuelve, promedio,
--    referencia o «sin costo». Ni editar el costo de referencia ni cambiar de método reescriben lo registrado; lo
--    desconocido no vale cero.
--  · El costo de material de un trabajo son sus cargos: consumos directos (al costo de su movimiento) y, de su custodia
--    (040), consumos, pérdidas y bajas al costo de la entrega. Entregar a la custodia no es un cargo y una devolución no es un
--    abono: lo devuelto vuelve al almacén al costo de su entrega.
--  · Lo que sigue en custodia (asignado, por resolver, en devolución o no apto sin baja) es inventario en proceso.

-- 1. Costo congelado por movimiento ---------------------------------------------------------------------------------------
--  El promedio corre por artículo (inventory_cost_running) en el orden en que se confirman los movimientos.
CREATE TABLE public.inventory_movement_cost_snapshots (
 laboratory_id uuid NOT NULL, movement_id uuid NOT NULL, sku_id uuid NOT NULL, seq bigint GENERATED ALWAYS AS IDENTITY,
 cost_estandar numeric, source_estandar text NOT NULL CHECK(source_estandar IN ('estandar','sin_costo')),
 cost_promedio numeric, source_promedio text NOT NULL CHECK(source_promedio IN ('compra','entrega','promedio','referencia','sin_costo')),
 average_after numeric,
 cost_lote numeric, source_lote text NOT NULL CHECK(source_lote IN ('compra','referencia','sin_costo')),
 frozen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((cost_estandar IS NULL)=(source_estandar='sin_costo') AND (cost_promedio IS NULL)=(source_promedio='sin_costo')
  AND (cost_lote IS NULL)=(source_lote='sin_costo')),
 PRIMARY KEY(laboratory_id,movement_id), UNIQUE(seq),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id)
);
CREATE INDEX inventory_movement_cost_snapshots_sku ON public.inventory_movement_cost_snapshots(laboratory_id,sku_id,seq);
CREATE TRIGGER immutable_inventory_movement_cost BEFORE UPDATE OR DELETE ON public.inventory_movement_cost_snapshots
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.inventory_cost_running (
 laboratory_id uuid NOT NULL, sku_id uuid NOT NULL, qty numeric NOT NULL DEFAULT 0, avg numeric,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,sku_id), FOREIGN KEY(laboratory_id,sku_id) REFERENCES public.skus(laboratory_id,id)
);

-- Se congela al confirmar, después de sus filas ligadas (línea de compra, devolución o entrada «devuelto por UP»): una
-- devolución vuelve al costo de su entrega (desconocido si la entrega no lo tenía); otra entrada toma el costo de su
-- documento de compra o, si no, el promedio o la referencia. Una salida toma el promedio o la referencia.
CREATE FUNCTION public.inventory_freeze_movement_cost() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st record; ref numeric; compra numeric; heredado numeric; de_entrega boolean:=false; lote numeric; c_prom numeric; src_prom text; nuevo numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM public.inventory_movement_cost_snapshots s WHERE s.laboratory_id=NEW.laboratory_id AND s.movement_id=NEW.id) THEN RETURN NULL; END IF;
 INSERT INTO public.inventory_cost_running(laboratory_id,sku_id) VALUES(NEW.laboratory_id,NEW.sku_id) ON CONFLICT DO NOTHING;
 SELECT r.qty,r.avg INTO st FROM public.inventory_cost_running r WHERE r.laboratory_id=NEW.laboratory_id AND r.sku_id=NEW.sku_id FOR UPDATE;
 SELECT p.reference_cost INTO ref FROM public.inventory_sku_profiles p WHERE p.laboratory_id=NEW.laboratory_id AND p.sku_id=NEW.sku_id;
 SELECT rl.unit_cost INTO compra FROM public.inventory_purchase_receipt_lines rl WHERE rl.laboratory_id=NEW.laboratory_id AND rl.movement_id=NEW.id;
 IF NEW.movement_type='devolucion' THEN
  SELECT s.cost_promedio,true INTO heredado,de_entrega FROM (
    SELECT r.delivery_movement_id AS entrega FROM public.inventory_delivery_returns r WHERE r.laboratory_id=NEW.laboratory_id AND r.movement_id=NEW.id
    UNION ALL
    SELECT e.delivery_movement_id FROM public.inventory_custody_entries e WHERE e.laboratory_id=NEW.laboratory_id AND e.movement_id=NEW.id) x
   JOIN public.inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(NEW.laboratory_id,x.entrega);
 END IF;
 SELECT round(sum(rl.quantity*rl.unit_cost)/nullif(sum(rl.quantity),0),4) INTO lote FROM public.inventory_purchase_receipt_lines rl
  WHERE rl.laboratory_id=NEW.laboratory_id AND rl.lot_id=NEW.lot_id;
 IF NEW.quantity>0 THEN
  IF de_entrega THEN
   c_prom:=heredado;
   src_prom:=CASE WHEN heredado IS NOT NULL THEN 'entrega' ELSE 'sin_costo' END;
  ELSE
   c_prom:=coalesce(compra,st.avg,ref);
   src_prom:=CASE WHEN compra IS NOT NULL THEN 'compra' WHEN st.avg IS NOT NULL THEN 'promedio' WHEN ref IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END;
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
  coalesce(lote,ref),CASE WHEN lote IS NOT NULL THEN 'compra' WHEN ref IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_freeze_movement_cost() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_freeze_movement_cost AFTER INSERT ON public.stock_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_freeze_movement_cost();

-- Costo de cada movimiento con el método vigente (sin método: sin costos; nunca un método por defecto).
CREATE OR REPLACE FUNCTION public.inventory_movement_costs(lab uuid,method text)
RETURNS TABLE(movement_id uuid,sku_id uuid,seq bigint,unit_cost numeric,cost_source text,average_after numeric)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF method IS NULL THEN RETURN; END IF;
 IF method NOT IN ('estandar','promedio_ponderado','identificado_por_lote') THEN RAISE EXCEPTION 'METODO_COSTEO_INVALIDO: %',method; END IF;
 RETURN QUERY SELECT s.movement_id,s.sku_id,s.seq,
   CASE method WHEN 'estandar' THEN s.cost_estandar WHEN 'promedio_ponderado' THEN s.cost_promedio ELSE s.cost_lote END,
   CASE method WHEN 'estandar' THEN s.source_estandar WHEN 'promedio_ponderado' THEN s.source_promedio ELSE s.source_lote END,
   CASE method WHEN 'estandar' THEN s.cost_estandar WHEN 'promedio_ponderado' THEN s.average_after ELSE s.cost_lote END
  FROM public.inventory_movement_cost_snapshots s WHERE s.laboratory_id=lab;
END $$;

-- Valuación de la existencia actual por lote: estándar = referencia; identificado por lote = costo de sus compras (o la
-- referencia); promedio ponderado = el promedio vigente del artículo (el mismo que acumulan los movimientos congelados).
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
   CASE WHEN x.cost IS NOT NULL THEN 'compra' WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
   LEFT JOIN LATERAL (SELECT round(sum(rl.quantity*rl.unit_cost)/nullif(sum(rl.quantity),0),4) AS cost FROM public.inventory_purchase_receipt_lines rl
    WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id=l.id) x ON true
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

-- 2. Cargos de material por orden y trabajo (con método nulo, solo cantidades) ---------------------------------------------
CREATE FUNCTION public.inventory_material_charges(lab uuid, method text, work uuid DEFAULT NULL)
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
 -- Custodia: consumo (registrado, o lo usado en la versión anterior al corregir), pérdida y baja, al costo de la entrega.
 SELECT k.order_id,k.work_id,k.sku_id,k.lot_id,
   CASE e.kind WHEN 'consumido' THEN 'consumo_custodia' WHEN 'perdido' THEN 'perdida_custodia' ELSE 'baja_custodia' END,
   e.quantity,cs.unit_cost,e.created_at,NULL::uuid,k.delivery_movement_id,e.consumption_id,co.production_unit_id,co.rework_id,co.work_revision
 FROM public.inventory_custody_entries e
 JOIN public.inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
 LEFT JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(e.laboratory_id,e.consumption_id)
 LEFT JOIN costos cs ON cs.movement_id=k.delivery_movement_id
 WHERE e.laboratory_id=lab AND (work IS NULL OR k.work_id=work) AND e.kind IN ('consumido','perdido','baja')
$$;

-- 3. Valor de lo que sigue en custodia de producción (inventario en proceso), al costo de su entrega.
CREATE FUNCTION public.inventory_custody_value(lab uuid, method text)
 RETURNS TABLE(delivery_movement_id uuid, order_id uuid, work_id uuid, sku_id uuid, lot_id uuid, warehouse_id uuid, open_qty numeric, unit_cost numeric)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT k.delivery_movement_id,k.order_id,k.work_id,k.sku_id,k.lot_id,k.warehouse_id,(k.assigned+k.pending+k.in_return+k.rejected),c.unit_cost
 FROM public.inventory_delivery_custody k
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) c ON c.movement_id=k.delivery_movement_id AND method IS NOT NULL
 WHERE k.laboratory_id=lab AND k.assigned+k.pending+k.in_return+k.rejected>0
$$;

-- 4. Privilegios del runtime (src/privilegios/042_costos_congelados.js).
GRANT SELECT,INSERT ON public.inventory_movement_cost_snapshots,public.inventory_cost_running TO innovatech_api;
GRANT UPDATE(qty,avg,updated_at) ON public.inventory_cost_running TO innovatech_api;
