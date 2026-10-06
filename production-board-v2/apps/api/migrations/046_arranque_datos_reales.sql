-- 046 · Arranque con datos reales (decisiones de David del 2026-10-04; docs/ERP-PENDIENTES.md §11.16):
--  · D17 · Carga inicial por CSV validada. Cada línea es una entrada 'recepcion' al libro mayor ligada a
--    inventory_initial_load_lines, con su costo unitario explícito (mayor que cero) o desconocido (NULL, nunca cero). El tipo
--    visible es «carga inicial». Se valida todo el archivo y se aplica todo o nada (modulos/inventarios/carga-inicial.js).
--  · El costo congelado (042) reconoce la carga: su costo explícito es la procedencia «carga_inicial» del promedio y del costo
--    por lote; sin costo, la entrada sigue la regla general (promedio vigente, referencia o «sin costo»).
--  · D15 · Corrección de capturas por un usuario con privilegio (inventario.ajustar): nada se borra; un contramovimiento
--    'ajuste' ligado (inventory_capture_corrections) deshace la parte equivocada de una recepción general, una carga inicial,
--    una merma o un traspaso, solo sobre lo que queda. El contramovimiento toma el costo del movimiento que corrige, así la
--    corrección devuelve exactamente el valor del error (procedencia «correccion»). Las recepciones contra OC y los consumos
--    quedan fuera de esta fase (la OC solo acumula recepciones; el consumo cruza custodia, D20 y cargos).

-- 1. Carga inicial -------------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_initial_loads (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 200),
 file_name text CHECK(file_name IS NULL OR length(btrim(file_name)) BETWEEN 1 AND 200),
 line_count integer NOT NULL CHECK(line_count>0),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,created_by,operation_id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE TABLE public.inventory_initial_load_lines (
 laboratory_id uuid NOT NULL, load_id uuid NOT NULL, line integer NOT NULL CHECK(line>0),
 movement_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 unit_cost numeric(14,4) CHECK(unit_cost IS NULL OR unit_cost>0),
 document text CHECK(document IS NULL OR length(btrim(document)) BETWEEN 1 AND 200),
 PRIMARY KEY(laboratory_id,load_id,line), UNIQUE(laboratory_id,movement_id), UNIQUE(laboratory_id,load_id,sku_id,lot_id,warehouse_id),
 FOREIGN KEY(laboratory_id,load_id) REFERENCES public.inventory_initial_loads(laboratory_id,id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id)
);
CREATE INDEX inventory_initial_load_lines_lot ON public.inventory_initial_load_lines(laboratory_id,lot_id);
CREATE TRIGGER immutable_inventory_initial_load BEFORE UPDATE OR DELETE ON public.inventory_initial_loads FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_inventory_initial_load_line BEFORE UPDATE OR DELETE ON public.inventory_initial_load_lines FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- La línea describe exactamente su movimiento: una entrada 'recepcion' del mismo artículo, lote, almacén y cantidad, de la
-- misma operación que la cabecera. Así la carga no puede ligarse a otro hecho del libro mayor.
CREATE FUNCTION public.inventory_guard_initial_load_line() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.inventory_initial_loads h ON (h.laboratory_id,h.id)=(NEW.laboratory_id,NEW.load_id)
   WHERE (m.laboratory_id,m.id)=(NEW.laboratory_id,NEW.movement_id) AND m.movement_type='recepcion' AND m.sku_id=NEW.sku_id AND m.lot_id=NEW.lot_id
    AND m.warehouse_id=NEW.warehouse_id AND m.quantity=NEW.quantity AND m.actor_id=h.created_by AND m.operation_id=h.operation_id) THEN
  RAISE EXCEPTION 'CARGA_INICIAL_INCONSISTENTE: la línea % no describe su movimiento',NEW.line;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_initial_load_line() FROM PUBLIC;
CREATE TRIGGER inventory_guard_initial_load_line BEFORE INSERT ON public.inventory_initial_load_lines
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_initial_load_line();

-- 2. D15 · Corrección de capturas -----------------------------------------------------------------------------------------
--  reversed_entry_movement_id/out_movement_id: la entrada que se deshace (recepción, carga o la entrada del traspaso en su
--  destino) y su contramovimiento de salida. reversed_exit_movement_id/in_movement_id: la salida que se deshace (merma o la
--  salida del traspaso en su origen) y su contramovimiento de entrada.
CREATE TABLE public.inventory_capture_corrections (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 kind text NOT NULL CHECK(kind IN ('recepcion','carga_inicial','merma','traspaso')),
 original_movement_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 reversed_entry_movement_id uuid, out_movement_id uuid, reversed_exit_movement_id uuid, in_movement_id uuid,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,out_movement_id), UNIQUE(laboratory_id,in_movement_id),
 CHECK((reversed_entry_movement_id IS NULL)=(out_movement_id IS NULL) AND (reversed_exit_movement_id IS NULL)=(in_movement_id IS NULL)),
 CHECK(CASE kind WHEN 'traspaso' THEN out_movement_id IS NOT NULL AND in_movement_id IS NOT NULL
  WHEN 'merma' THEN out_movement_id IS NULL AND in_movement_id IS NOT NULL ELSE out_movement_id IS NOT NULL AND in_movement_id IS NULL END),
 FOREIGN KEY(laboratory_id,original_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reversed_entry_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,out_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reversed_exit_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,in_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX inventory_capture_corrections_original ON public.inventory_capture_corrections(laboratory_id,original_movement_id);
CREATE TRIGGER immutable_inventory_capture_correction BEFORE UPDATE OR DELETE ON public.inventory_capture_corrections FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Cada contramovimiento es un 'ajuste' del mismo artículo y lote, de la misma operación, con la cantidad corregida y en el
-- almacén del movimiento que deshace (signo contrario). Lo corregido de una captura nunca supera su cantidad.
CREATE FUNCTION public.inventory_guard_capture_correction() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE orig numeric; ya numeric;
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
 SELECT abs(m.quantity) INTO orig FROM public.stock_movements m WHERE (m.laboratory_id,m.id)=(NEW.laboratory_id,NEW.original_movement_id);
 SELECT coalesce(sum(cc.quantity),0) INTO ya FROM public.inventory_capture_corrections cc
  WHERE cc.laboratory_id=NEW.laboratory_id AND cc.original_movement_id=NEW.original_movement_id;
 IF ya+NEW.quantity>orig THEN RAISE EXCEPTION 'CORRECCION_EXCEDE: lo corregido (%) superaría la captura (%)',ya+NEW.quantity,orig; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_capture_correction() FROM PUBLIC;
CREATE TRIGGER inventory_guard_capture_correction BEFORE INSERT ON public.inventory_capture_corrections
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_capture_correction();

-- 3. Costo congelado: procedencias «carga_inicial» y «correccion» ---------------------------------------------------------
ALTER TABLE public.inventory_movement_cost_snapshots
 DROP CONSTRAINT inventory_movement_cost_snapshots_source_promedio_check,
 ADD CONSTRAINT inventory_movement_cost_snapshots_source_promedio_check
  CHECK(source_promedio IN ('compra','carga_inicial','entrega','correccion','promedio','referencia','sin_costo')),
 DROP CONSTRAINT inventory_movement_cost_snapshots_source_lote_check,
 ADD CONSTRAINT inventory_movement_cost_snapshots_source_lote_check CHECK(source_lote IN ('compra','carga_inicial','referencia','sin_costo'));

-- Igual que en 042, más la carga inicial: una entrada de carga con costo toma ese costo (procedencia «carga_inicial») y el
-- costo por lote promedia compras y carga con costo. Una entrada de carga sin costo sigue la regla general.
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
   SELECT rl.quantity AS q,rl.unit_cost AS c,true AS de_compra FROM public.inventory_purchase_receipt_lines rl
    WHERE rl.laboratory_id=NEW.laboratory_id AND rl.lot_id=NEW.lot_id
   UNION ALL
   SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines il
    WHERE il.laboratory_id=NEW.laboratory_id AND il.lot_id=NEW.lot_id AND il.unit_cost IS NOT NULL) x;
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

-- Valuación por lote (042) con la misma regla: identificado por lote promedia compras y carga inicial con costo.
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
     SELECT rl.quantity AS q,rl.unit_cost AS c,true AS de_compra FROM public.inventory_purchase_receipt_lines rl WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id=l.id
     UNION ALL
     SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines il WHERE il.laboratory_id=l.laboratory_id AND il.lot_id=l.id AND il.unit_cost IS NOT NULL) y) x ON true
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

-- 4. Comandos y privilegios del runtime ------------------------------------------------------------------------------------
INSERT INTO public.commands(name) VALUES ('cargarInventarioInicial'),('corregirCaptura');
GRANT SELECT,INSERT ON public.inventory_initial_loads,public.inventory_initial_load_lines,public.inventory_capture_corrections TO innovatech_api;
