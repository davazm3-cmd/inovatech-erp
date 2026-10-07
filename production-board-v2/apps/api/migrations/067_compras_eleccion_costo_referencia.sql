-- 067 · Compras y costo de referencia (decisiones de David del 2026-10-07 sobre lo que dejaron AUD-21 y AUD-22;
-- docs/ERP-DECISIONES-PENDIENTES.md §4.13):
--  1. AUD-33: con «aprobador distinto», no aprueba la solicitud de compra ni quien la pidió ni quien eligió la cotización. La
--     solicitud guarda quién eligió la cotización (`selected_by`): se fija al elegirla y se borra, junto con la cotización
--     elegida, cuando la solicitud vuelve a cotización (devolver). La guarda de la solicitud lo repite. La regla de aprobación la
--     aplica la API, como la de quien pidió. Una solicitud que ya esperaba aprobación toma de la bitácora a quien eligió su
--     cotización; si la bitácora no lo dice (historia sembrada), queda sin ese dato.
--  2. AUD-35: «Pagos y costos» captura el costo de referencia de un artículo, solo ese dato, con un comando propio
--     (`fijarCostoReferencia`). Editar el resto del artículo sigue en `guardarArticulo` con `inventario.configurar`. El comando
--     escribe la columna reference_cost que el runtime ya actualiza desde la 026: no hay privilegio nuevo.
--  3. AUD-36: una referencia cero cuenta como «sin referencia» también en la valuación: el lote sale «sin costo», nunca en cero,
--     como ya hacía la carga inicial (046). Cambian las dos funciones que toman la referencia: el costo congelado de cada
--     movimiento (inventory_freeze_movement_cost, cuerpo de la 051) y el costo de cada lote (inventory_lot_costs, cuerpo de la
--     054); los cargos de material y el valor en custodia toman el costo congelado. Lo congelado antes de la 067 no se reescribe:
--     un movimiento registrado con referencia cero conserva su costo (en una instalación nueva no hay ninguno). Un costo de compra
--     o de carga en cero sigue siendo un costo conocido: la regla es solo de la referencia.
-- Privilegios del runtime: UPDATE(selected_by) en inventory_purchase_requests, limitado por la guarda de la solicitud
-- (src/privilegios/067_compras_eleccion_costo_referencia.js). CREATE OR REPLACE conserva los privilegios de las funciones.

-- 1. AUD-33 · Quién eligió la cotización ---------------------------------------------------------------------------------------
ALTER TABLE public.inventory_purchase_requests ADD COLUMN selected_by uuid,
 ADD FOREIGN KEY(laboratory_id,selected_by) REFERENCES public.users(laboratory_id,id);
COMMENT ON COLUMN public.inventory_purchase_requests.selected_by IS
 'Quién eligió la cotización (067, AUD-33): con «aprobador distinto» no aprueba la solicitud. Se borra al devolverla a cotización.';

-- Solicitudes en aprobación antes de la 067: quien eligió su cotización según la bitácora (la última selección). Va antes de la
-- guarda nueva: la de la 043 admite el cambio con la revisión siguiente y el mismo estado.
UPDATE public.inventory_purchase_requests r SET selected_by=x.actor_id,revision=r.revision+1
FROM (SELECT DISTINCT ON (a.laboratory_id,a.entity_id) a.laboratory_id,a.entity_id,a.actor_id FROM public.audit_entries a
  WHERE a.module='inventarios' AND a.entity='solicitud_compra' AND a.action='cotizacion_seleccionada' AND a.entity_id IS NOT NULL
  ORDER BY a.laboratory_id,a.entity_id,a.occurred_at DESC,a.id DESC) x
WHERE (x.laboratory_id,x.entity_id)=(r.laboratory_id,r.id) AND r.status='en_aprobacion' AND r.selected_by IS NULL;

-- Guarda de la solicitud: el cuerpo de la 043 más quién eligió la cotización, que acompaña a la cotización elegida.
CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('rechazada','cancelada','convertida')
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.sku_id,NEW.unit,NEW.warehouse_id,NEW.quantity,NEW.origin,NEW.reason,NEW.requested_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.sku_id,OLD.unit,OLD.warehouse_id,OLD.quantity,OLD.origin,OLD.reason,OLD.requested_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status
   OR (OLD.status='abierta' AND NEW.status IN ('en_aprobacion','aprobada','cancelada'))
   OR (OLD.status='en_aprobacion' AND NEW.status IN ('aprobada','rechazada','abierta','cancelada'))
   OR (OLD.status='aprobada' AND NEW.status IN ('convertida','cancelada')))
  -- La clase de aprobación se fija al aprobar y no cambia después.
  OR (OLD.status<>'aprobada' AND NEW.status='aprobada' AND NEW.approval_kind IS NULL)
  OR (OLD.status='aprobada' AND NEW.approval_kind IS DISTINCT FROM OLD.approval_kind)
  OR (NEW.status IN ('abierta','en_aprobacion','rechazada') AND NEW.approval_kind IS NOT NULL)
  -- AUD-33 (067): elegir una cotización registra quién la eligió; sin cotización elegida no hay quien la eligiera; y quien la
  -- eligió solo cambia con la cotización elegida.
  OR (NEW.selected_quote_id IS NOT NULL AND NEW.selected_quote_id IS DISTINCT FROM OLD.selected_quote_id AND NEW.selected_by IS NULL)
  OR (NEW.selected_quote_id IS NULL AND NEW.selected_by IS NOT NULL)
  OR (NEW.selected_quote_id IS NOT DISTINCT FROM OLD.selected_quote_id AND NEW.selected_by IS DISTINCT FROM OLD.selected_by)
 THEN RAISE EXCEPTION 'purchase request transition not allowed'; END IF;
 RETURN NEW;
END $$;

GRANT UPDATE(selected_by) ON public.inventory_purchase_requests TO innovatech_api;

-- 2. AUD-35 · Comando propio del costo de referencia ----------------------------------------------------------------------------
INSERT INTO public.commands(name) VALUES ('fijarCostoReferencia');

-- 3. AUD-36 · Referencia cero = sin referencia en la valuación -------------------------------------------------------------------
-- Costo congelado de cada movimiento: el cuerpo de la 051 con la referencia cero tomada como ausente. Así una entrada sin costo
-- de compra ni de carga, y sin promedio, queda «sin costo» y no arrastra el promedio del artículo a cero; una salida sin promedio,
-- también.
CREATE OR REPLACE FUNCTION public.inventory_freeze_movement_cost() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st record; ref numeric; compra numeric; carga numeric; heredado numeric; de_entrega boolean:=false; corregido numeric; de_correccion boolean:=false;
 lote numeric; lote_fuente text; c_prom numeric; src_prom text; nuevo numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM public.inventory_movement_cost_snapshots s WHERE s.laboratory_id=NEW.laboratory_id AND s.movement_id=NEW.id) THEN RETURN NULL; END IF;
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

-- Valuación de la existencia actual por lote: el cuerpo de la 054 (sql STABLE de una sola consulta, sin SET, para que el
-- planificador la expanda) con la referencia cero tomada como ausente: estándar = referencia; identificado por lote = costo de
-- sus compras y su carga inicial con costo, netas de corrección (o la referencia); promedio ponderado = el promedio vigente del
-- artículo (o la referencia). Sin ninguno, «sin costo».
CREATE OR REPLACE FUNCTION public.inventory_lot_costs(lab uuid,method text)
RETURNS TABLE(lot_id uuid,sku_id uuid,unit_cost numeric,cost_source text)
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
      WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id=l.id AND rl.quantity>0
     UNION ALL
     SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines_net il
      WHERE il.laboratory_id=l.laboratory_id AND il.lot_id=l.id AND il.unit_cost IS NOT NULL AND il.quantity>0) y) x ON method='identificado_por_lote'
 WHERE l.laboratory_id=lab AND public.inventory_cost_method_valid(method)
$$;
