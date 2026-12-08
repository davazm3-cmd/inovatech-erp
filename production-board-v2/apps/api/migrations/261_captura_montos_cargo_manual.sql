-- 261 · Cargo manual de la orden y precio de un rubro escrito al aceptar (David, 2026-12-07).
--   · «Solo deja la opción para cargo manual»: un renglón libre de la orden (monto y motivo, sin elegir línea) que se suma a la
--     cotización y sobrevive a la recotización automática.
--   · «Pedir el precio al aceptar»: si un rubro no tiene precio en la lista, el revisor lo escribe y queda guardado SOLO en esa
--     orden; la lista de precios no cambia.
-- Ambos son asientos de una sola tabla de solo-agregar. Cada asiento sube la misma revisión comercial de la orden
-- (capture_commercial_state), de modo que `captura_cotizacion_vigente` marca desactualizada la cotización guardada y el sistema
-- la vuelve a guardar. Vigente = el último asiento de cada entry_id que no sea una baja.
CREATE TABLE public.capture_order_commercial_entries(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 entry_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('cargo_manual','precio_rubro')),
 removed boolean NOT NULL DEFAULT false,
 amount numeric(14,2) CHECK(amount IS NULL OR amount>0),
 reason text,
 work_line_key uuid,line_kind text CHECK(line_kind IS NULL OR line_kind IN('concepto','material')),
 price_key text CHECK(price_key IS NULL OR price_key~'^[a-z0-9][a-z0-9_.-]{0,79}$'),
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,revision),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK(reason IS NOT NULL AND length(btrim(reason)) BETWEEN 1 AND 500),
 CHECK(removed OR amount IS NOT NULL),
 CHECK(kind='cargo_manual' OR (work_line_key IS NOT NULL AND line_kind IS NOT NULL AND price_key IS NOT NULL)),
 CHECK(kind<>'cargo_manual' OR (work_line_key IS NULL AND line_kind IS NULL AND price_key IS NULL))
);
CREATE INDEX capture_order_commercial_entry_history ON public.capture_order_commercial_entries(laboratory_id,order_id,entry_id,revision DESC);
CREATE TRIGGER immutable_capture_order_commercial_entry BEFORE UPDATE OR DELETE ON public.capture_order_commercial_entries
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_order_commercial_entries
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_order_commercial_entries ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_order_commercial_entries
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_order_commercial_entries ENABLE ALWAYS TRIGGER health_record_truncate;
ALTER TABLE public.capture_order_commercial_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.capture_order_commercial_entries AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());
GRANT SELECT ON public.capture_order_commercial_entries TO innovatech_api;
INSERT INTO public.commands(name) VALUES('guardarCargoManualCaptura'),('guardarPrecioRubroCaptura'),('vistaPreviaMontosLaboratorio');

-- La vista previa de montos guarda el pedido dentro de un savepoint y lo deshace: no deja marca de cambio (como las consultas de
-- lectura). Misma función que la 096 con un comando más en la lista; COMANDOS_SIN_MARCA (commands.js) debe seguir igual.
CREATE OR REPLACE FUNCTION public.health_record_change() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='operations' AND TG_OP<>'TRUNCATE' THEN
   IF TG_OP IN ('INSERT','UPDATE') AND NEW.command NOT IN ('consultarOrdenes','consultarProduccion','consultarTrazabilidad','consultarNoConformidades','consultarRetrabajos','consultarConsumoUP','vistaPreviaMontosLaboratorio') THEN
     NULL;
   ELSIF TG_OP IN ('DELETE','UPDATE') AND OLD.command NOT IN ('consultarOrdenes','consultarProduccion','consultarTrazabilidad','consultarNoConformidades','consultarRetrabajos','consultarConsumoUP','vistaPreviaMontosLaboratorio') THEN
     NULL;
   ELSE
     RETURN NULL;
   END IF;
 END IF;
 IF TG_OP='TRUNCATE' THEN
   INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
     SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
     FROM public.laboratory_context ON CONFLICT DO NOTHING;
 ELSE
   IF TG_OP IN ('UPDATE','DELETE') THEN
     INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
       SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
       FROM public.laboratory_context WHERE id=OLD.laboratory_id ON CONFLICT DO NOTHING;
   END IF;
   IF TG_OP IN ('INSERT','UPDATE') THEN
     INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
       SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
       FROM public.laboratory_context WHERE id=NEW.laboratory_id ON CONFLICT DO NOTHING;
   END IF;
 END IF;
 RETURN NULL;
END $$;

-- Alta o baja de un asiento. Misma autoridad que el bloque comercial (ordenes.revisar y economía) y mismas reglas de estado
-- (borrador ajeno, congelada, cerrada). `kind_` y los datos de la línea llegan ya validados por el servidor; aquí se vuelve a
-- comprobar lo que protege los datos (monto, motivo, línea existente, baja de algo vigente).
CREATE FUNCTION public.capture_guardar_asiento_comercial(lab uuid,actor uuid,operation uuid,command text,ord uuid,expected bigint,
 kind_ text,entry uuid,remove_ boolean,amount_ numeric,why text,linekey uuid,linekind text,pkey text) RETURNS bigint
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE current_rev bigint;next_rev bigint;last_row public.capture_order_commercial_entries;
BEGIN
 IF command NOT IN('guardarCargoManualCaptura','guardarPrecioRubroCaptura') OR kind_ NOT IN('cargo_manual','precio_rubro')
  OR (command='guardarCargoManualCaptura')<>(kind_='cargo_manual') OR entry IS NULL
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
 PERFORM public.capture_require_commercial(lab,actor,operation,command,ord);
 -- R-117: con la orden ya en producción (hay unidades de producción) el precio no se toca; también se rechaza aquí, no solo en la pantalla.
 IF EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND order_id=ord)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORDEN_EN_PRODUCCION',MESSAGE='ORDEN_EN_PRODUCCION';END IF;
 IF NOT remove_ AND (amount_ IS NULL OR amount_<=0 OR why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
 -- capture_require_commercial ya bloquea la orden: dos escritores se turnan aunque aún no haya fila de estado comercial.
 SELECT revision INTO current_rev FROM public.capture_commercial_state WHERE laboratory_id=lab AND order_id=ord FOR UPDATE;
 current_rev:=coalesce(current_rev,0);
 IF current_rev<>expected THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO',MESSAGE='REVISION_CAMBIO';END IF;
 SELECT * INTO last_row FROM public.capture_order_commercial_entries
  WHERE laboratory_id=lab AND order_id=ord AND entry_id=entry ORDER BY revision DESC LIMIT 1;
 IF remove_ THEN
  IF last_row.entry_id IS NULL OR last_row.removed OR last_row.kind<>kind_
  THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ASIENTO_INEXISTENTE',MESSAGE='ASIENTO_INEXISTENTE';END IF;
  linekey:=last_row.work_line_key;linekind:=last_row.line_kind;pkey:=last_row.price_key;
 ELSIF last_row.entry_id IS NOT NULL AND kind_='cargo_manual'
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
 IF kind_='precio_rubro' AND NOT remove_ AND NOT EXISTS(SELECT 1 FROM public.works w JOIN public.work_lines l
   ON(l.laboratory_id,l.work_id,l.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   WHERE w.laboratory_id=lab AND w.order_id=ord AND w.retired_at IS NULL AND l.line_key=linekey)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='LINEA_INEXISTENTE',MESSAGE='LINEA_INEXISTENTE';END IF;
 -- C5: el precio escrito en la orden no es una rebaja por línea. Solo vale en un rubro que la lista no resuelve (ni la del cliente
 -- ni la predeterminada); si la lista ya da precio, se rechaza aquí y no solo en la pantalla.
 IF kind_='precio_rubro' AND NOT remove_ AND EXISTS(SELECT 1 FROM public.works w
   JOIN public.work_lines l ON(l.laboratory_id,l.work_id,l.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   JOIN public.orders o ON(o.laboratory_id,o.id)=(w.laboratory_id,w.order_id)
   LEFT JOIN public.customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(o.laboratory_id,o.customer_id)
   JOIN public.price_list_items p ON p.laboratory_id=w.laboratory_id AND p.price_key=pkey AND p.retired_at IS NULL
    AND p.catalog_item_id=CASE WHEN linekind='material' THEN l.material_item_id ELSE l.catalog_item_id END
    AND(p.price_list_id=cp.price_list_id OR p.price_list_id IN(SELECT id FROM public.price_lists WHERE laboratory_id=lab AND active AND is_default))
   WHERE w.laboratory_id=lab AND w.order_id=ord AND w.retired_at IS NULL AND l.line_key=linekey)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='PRECIO_DE_LISTA',MESSAGE='PRECIO_DE_LISTA';END IF;
 -- Tampoco con un precio conservado: concepto desactivado cuya última cotización lo tomó de la lista o de la lista del cliente.
 IF kind_='precio_rubro' AND NOT remove_ AND EXISTS(SELECT 1 FROM public.order_price_lines p
   JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(p.laboratory_id,p.catalog_item_id)
   JOIN public.catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
   WHERE p.laboratory_id=lab AND p.order_id=ord AND p.work_line_key=linekey AND p.line_kind=linekind AND p.price_key=pkey
    AND p.quote_revision=(SELECT max(quote_revision) FROM public.order_quotes WHERE laboratory_id=lab AND order_id=ord)
    AND p.unit_price IS NOT NULL AND p.price_origin IN('lista','especial') AND NOT cv.enabled)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='PRECIO_DE_LISTA',MESSAGE='PRECIO_DE_LISTA';END IF;
 next_rev:=current_rev+1;
 INSERT INTO public.capture_order_commercial_entries(laboratory_id,order_id,revision,entry_id,kind,removed,amount,reason,work_line_key,line_kind,price_key,actor_id,operation_id)
 VALUES(lab,ord,next_rev,entry,kind_,remove_,CASE WHEN remove_ THEN NULL ELSE amount_ END,CASE WHEN remove_ THEN coalesce(nullif(btrim(why),''),CASE kind_ WHEN 'cargo_manual' THEN 'Cargo quitado' ELSE 'Precio quitado' END) ELSE btrim(why) END,
  CASE WHEN kind_='precio_rubro' THEN linekey END,CASE WHEN kind_='precio_rubro' THEN linekind END,CASE WHEN kind_='precio_rubro' THEN pkey END,actor,operation);
 INSERT INTO public.capture_commercial_state(laboratory_id,order_id,revision) VALUES(lab,ord,next_rev)
 ON CONFLICT(laboratory_id,order_id) DO UPDATE SET revision=excluded.revision;
 RETURN next_rev;
END $$;
REVOKE ALL ON FUNCTION public.capture_guardar_asiento_comercial(uuid,uuid,uuid,text,uuid,bigint,text,uuid,boolean,numeric,text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_guardar_asiento_comercial(uuid,uuid,uuid,text,uuid,bigint,text,uuid,boolean,numeric,text,uuid,text,text) TO innovatech_api;

-- El cargo manual no se ancla en ningún renglón: la cotización guarda su suma aparte y el total de la orden es suma de trabajos
-- (que suman sus líneas) más ese monto. Solo cambia la comprobación del total; el resto es la función de la 257.
ALTER TABLE public.order_quotes ADD manual_charges_total numeric(14,2) NOT NULL DEFAULT 0 CHECK(manual_charges_total>=0);
-- Una cotización 'legado' (las del esquema anterior; el servidor no las crea y 260 las prohíbe en Captura) se salta las comprobaciones de
-- totales: por eso no puede llevar cargos.
ALTER TABLE public.order_quotes ADD CONSTRAINT order_quotes_legado_sin_cargos CHECK(kind<>'legado' OR manual_charges_total=0);
CREATE OR REPLACE FUNCTION public.capture_check_quote_total() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE q public.order_quotes;total_work numeric;missing boolean;cargos numeric;w record;line_total numeric;line_missing boolean;
BEGIN
 SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.quote_revision;
 IF q.kind='legado' THEN RETURN NULL;END IF;
 IF NOT public.captura_cotizacion_vigente(q.laboratory_id,q.order_id,q.quote_revision) THEN RAISE EXCEPTION 'COTIZACION_DESACTUALIZADA';END IF;
 IF EXISTS(SELECT 1 FROM public.order_price_lines p LEFT JOIN public.order_price_lines main
  ON(main.laboratory_id,main.order_id,main.quote_revision,main.line_no)=(p.laboratory_id,p.order_id,p.quote_revision,p.material_for_line_no)
  WHERE p.laboratory_id=q.laboratory_id AND p.order_id=q.order_id AND p.quote_revision=q.quote_revision AND p.line_kind='material'
   AND(main.line_no IS NULL OR main.line_kind<>'concepto' OR main.work_id<>p.work_id OR main.work_line_key<>p.work_line_key))
 THEN RAISE EXCEPTION 'MATERIAL_SIN_LINEA_PRINCIPAL';END IF;
 SELECT sum(total),bool_or(total IS NULL) INTO total_work,missing FROM public.order_quote_works
  WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id AND quote_revision=q.quote_revision;
 -- David, 2026-12-07: el cargo manual es de la orden, no de un renglón ni de un trabajo: total de la orden = suma de trabajos + cargos
 -- manuales vigentes, y la cotización guarda ese monto aparte (`manual_charges_total`), igual a la suma de los asientos vigentes.
 SELECT coalesce(sum(x.amount),0) INTO cargos FROM(SELECT DISTINCT ON(entry_id) kind,removed,amount FROM public.capture_order_commercial_entries
   WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id ORDER BY entry_id,revision DESC)x WHERE NOT x.removed AND x.kind='cargo_manual';
 IF q.manual_charges_total IS DISTINCT FROM cargos THEN RAISE EXCEPTION 'COTIZACION_CARGOS_INVALIDOS';END IF;
 IF (NOT coalesce(missing,false) AND q.total IS DISTINCT FROM coalesce(total_work,0)+q.manual_charges_total)
  OR (coalesce(missing,false) AND q.total IS NOT NULL)
 THEN RAISE EXCEPTION 'COTIZACION_TOTAL_INVALIDO';END IF;
 FOR w IN SELECT * FROM public.order_quote_works WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id AND quote_revision=q.quote_revision LOOP
  SELECT sum(line_amount),bool_or(line_amount IS NULL) INTO line_total,line_missing FROM public.order_price_lines
   WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id AND quote_revision=q.quote_revision AND work_id=w.work_id;
  IF (coalesce(line_missing,false) AND (w.subtotal IS NOT NULL OR w.total IS NOT NULL))
   OR (NOT coalesce(line_missing,false) AND w.subtotal IS DISTINCT FROM coalesce(line_total,0))
   OR (w.total IS NOT NULL AND w.total IS DISTINCT FROM w.subtotal)
  THEN RAISE EXCEPTION 'COTIZACION_TRABAJO_INVALIDO';END IF;
 END LOOP;
 RETURN NULL;
END $$;

-- La procedencia del precio de un rubro escrito en la orden se guarda en la línea de precio.
ALTER TABLE public.order_price_lines DROP CONSTRAINT order_price_lines_price_origin_check,
 ADD CONSTRAINT order_price_lines_price_origin_check CHECK(price_origin IN('lista','especial','segmento','segmento_excepcion','orden'));
