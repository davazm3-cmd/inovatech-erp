-- 081 · Demanda vigente guardada por trabajo (volumen en CI, 2026-10-09; ERP-PENDIENTES §13.17). Cambio técnico: nada de lo que
-- devuelven las lecturas cambia.
-- La línea de material D20 (inventory_material_line, 080) se evalúa por cada reserva del estado de materiales del tablero de
-- órdenes y de Producción, de la conciliación de Inventarios, de Salud del dato y de Diferencias de consumo. Su estimado era la
-- demanda vigente del trabajo (inventory_work_demand, 059): en CADA línea buscaba el último evento orden_enviada completo de la
-- orden que incluye al trabajo, desplegaba el JSON de su demanda y, si el evento tiene una resolución autorizada seleccionada, el
-- de la resolución. En el ejecutor de CI ese costo seguía llenando el pool en la ronda del tablero con 20 usuarios.
-- Aquí esa misma demanda se guarda ya desplegada, por trabajo, y se escribe en la MISMA transacción que la cambia:
--  · inventory_work_demand_current: una fila por trabajo con su evento vigente (o ninguno), la versión de resolución con que se
--    desplegó y si la resolución sustituyó sus líneas;
--  · inventory_work_demand_current_lines: las líneas de esa demanda en su orden (las del snapshot o las de la resolución, y la
--    cobertura aparte), con los mismos textos validados que la 059 (sku_id y quantity nulos si no cumplen el contrato).
-- La demanda vigente de un trabajo solo cambia cuando (lo que lee inventory_work_demand_event, 055/059, y la resolución):
--  · se registra un evento orden_enviada de su orden (captura, src/orders.js; corrección, src/modulos/correccion-ordenes.js;
--    material adicional, src/dominio/custodia.js; la semilla). business_events no se borra y su contenido no cambia
--    (publish_event_only, 012);
--  · cambia la resolución seleccionada del evento (authorize_and_resume, 012, redefinida en la 013 y la 014: la única que mueve
--    selected_resolution_version) o se registra una resolución (event_resolutions, solo de alta);
--  · se da de alta el trabajo (su orden no cambia: protect_work_parent).
-- Disparadores AFTER sobre esas tres altas y ese cambio recalculan la demanda de los trabajos afectados con
-- inventory_work_demand_refresh, que usa la MISMA definición (inventory_work_demand_event y el cuerpo de la 059). Al ser
-- disparadores, la tabla se escribe en la transacción del comando o del despachador que registra el cambio: un rollback no la deja
-- a medias, y ningún camino (código, semilla o función de la base) se la salta. Publicar o poner en cuarentena el evento (el
-- despachador) no cambia la demanda: published y quarantined se siguen leyendo del evento.
-- Guardas: el runtime solo lee las dos tablas (contrato en src/privilegios/081_demanda_vigente_por_trabajo.js); los disparadores
-- escriben como dueño (SECURITY DEFINER) y una guarda rechaza cualquier escritura que no venga de inventory_work_demand_refresh
-- (también la del dueño). Las filas no son registros históricos: se reemplazan al cambiar la demanda (por eso no immutable_record).
-- Relleno inicial: la demanda de cada trabajo existente, con la misma función. Sin datos de ejemplo.
-- inventory_work_demand_event no cambia (lo siguen usando el consumidor de reservas y la consulta de un trabajo).

-- 1. Tablas -------------------------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_work_demand_current (
 laboratory_id uuid NOT NULL,
 work_id uuid NOT NULL,
 event_id uuid,
 resolution_version integer,
 replaced boolean NOT NULL DEFAULT false,
 PRIMARY KEY(laboratory_id,work_id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES public.business_events(laboratory_id,id),
 CHECK(event_id IS NOT NULL OR (resolution_version IS NULL AND NOT replaced))
);
COMMENT ON TABLE public.inventory_work_demand_current IS
 'Demanda vigente de cada trabajo (081): su evento orden_enviada vigente (nulo si no tiene), la resolución seleccionada con que se desplegó y si sustituyó sus líneas. Solo la escribe inventory_work_demand_refresh, desde los disparadores de la demanda.';
CREATE TABLE public.inventory_work_demand_current_lines (
 laboratory_id uuid NOT NULL,
 work_id uuid NOT NULL,
 position integer NOT NULL CHECK(position>0),
 kind text NOT NULL CHECK(kind IN ('linea','cobertura')),
 sku_id uuid,
 unit text,
 quantity numeric,
 PRIMARY KEY(laboratory_id,work_id,position),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.inventory_work_demand_current(laboratory_id,work_id)
);
COMMENT ON TABLE public.inventory_work_demand_current_lines IS
 'Líneas de la demanda vigente de cada trabajo (081), en orden: las del snapshot o de la resolución autorizada (linea) y la cobertura (cobertura). Mismos textos validados que inventory_work_demand (059). Solo la escribe inventory_work_demand_refresh.';

-- 2. Guarda: solo inventory_work_demand_refresh escribe (marca local de la transacción, que pone y quita la propia función) ------
CREATE FUNCTION public.guard_inventory_work_demand_current() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF coalesce(current_setting('innovatech.demanda_vigente',true),'')<>'refresco' THEN
  RAISE EXCEPTION 'la demanda vigente solo la escribe inventory_work_demand_refresh (%)',TG_TABLE_NAME;
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION public.guard_inventory_work_demand_current() FROM PUBLIC;
CREATE TRIGGER guard_inventory_work_demand_current BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_work_demand_current
 FOR EACH ROW EXECUTE FUNCTION public.guard_inventory_work_demand_current();
CREATE TRIGGER guard_inventory_work_demand_current_lines BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_work_demand_current_lines
 FOR EACH ROW EXECUTE FUNCTION public.guard_inventory_work_demand_current();
CREATE TRIGGER guard_inventory_work_demand_current_truncate BEFORE TRUNCATE ON public.inventory_work_demand_current
 FOR EACH STATEMENT EXECUTE FUNCTION public.guard_inventory_work_demand_current();
CREATE TRIGGER guard_inventory_work_demand_current_lines_truncate BEFORE TRUNCATE ON public.inventory_work_demand_current_lines
 FOR EACH STATEMENT EXECUTE FUNCTION public.guard_inventory_work_demand_current();

-- 3. Recalcular la demanda vigente de un trabajo con la definición de la 059 --------------------------------------------------
--    Primero bloquea la fila del trabajo (la crea si falta) y DESPUÉS lee los eventos: en READ COMMITTED, dos transacciones que
--    cambian la demanda del mismo trabajo se ordenan en ese bloqueo y la segunda recalcula viendo lo que confirmó la primera.
CREATE FUNCTION public.inventory_work_demand_refresh(lab uuid, work uuid) RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ev record; res jsonb; reemplazada boolean;
BEGIN
 PERFORM set_config('innovatech.demanda_vigente','refresco',true);
 INSERT INTO public.inventory_work_demand_current(laboratory_id,work_id) VALUES(lab,work) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.inventory_work_demand_current WHERE laboratory_id=lab AND work_id=work FOR UPDATE;
 DELETE FROM public.inventory_work_demand_current_lines WHERE laboratory_id=lab AND work_id=work;
 SELECT * INTO ev FROM public.inventory_work_demand_event(lab,work);
 IF ev.event_id IS NULL THEN
  UPDATE public.inventory_work_demand_current SET event_id=NULL,resolution_version=NULL,replaced=false WHERE laboratory_id=lab AND work_id=work;
  PERFORM set_config('innovatech.demanda_vigente','',true);
  RETURN;
 END IF;
 -- La resolución seleccionada del evento, si autoriza a este trabajo: sus líneas sustituyen por completo las del snapshot.
 SELECT CASE WHEN jsonb_typeof(x->'lines')='array' THEN x->'lines' ELSE '[]'::jsonb END INTO res
  FROM public.event_resolutions r
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.authorized_demand)='array' THEN r.authorized_demand ELSE '[]'::jsonb END) x
  WHERE r.laboratory_id=lab AND r.event_id=ev.event_id AND r.version=ev.resolution_version AND x->>'work_id'=work::text LIMIT 1;
 reemplazada:=FOUND;
 UPDATE public.inventory_work_demand_current SET event_id=ev.event_id,resolution_version=ev.resolution_version,replaced=reemplazada
  WHERE laboratory_id=lab AND work_id=work;
 INSERT INTO public.inventory_work_demand_current_lines(laboratory_id,work_id,position,kind,sku_id,unit,quantity)
 SELECT lab,work,row_number() OVER (ORDER BY l.g,l.n)::integer,l.kind,
  CASE WHEN (l.line->>'sku_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (l.line->>'sku_id')::uuid END,
  l.line->>'unit',
  CASE WHEN (l.line->>'quantity') ~ '^(0|[1-9][0-9]*)(\.[0-9]+)?$' THEN (l.line->>'quantity')::numeric END
 FROM (
  SELECT 0 AS g,x.n,'linea'::text AS kind,x.line FROM jsonb_array_elements(CASE WHEN reemplazada THEN res
    WHEN jsonb_typeof(ev.work_demand->'lines')='array' THEN ev.work_demand->'lines' ELSE '[]'::jsonb END) WITH ORDINALITY x(line,n)
  UNION ALL
  SELECT 1,x.n,'cobertura',x.line FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev.work_demand->'material_coverage')='array'
    THEN ev.work_demand->'material_coverage' ELSE '[]'::jsonb END) WITH ORDINALITY x(line,n)) l;
 PERFORM set_config('innovatech.demanda_vigente','',true);
END $$;
REVOKE ALL ON FUNCTION public.inventory_work_demand_refresh(uuid,uuid) FROM PUBLIC;

-- 4. Disparadores: alta de trabajo, alta de evento orden_enviada, cambio de resolución seleccionada y alta de resolución --------
--    Escriben como dueño (el runtime no tiene privilegios de escritura sobre las tablas). Los trabajos de la orden, en orden de
--    id: dos transacciones sobre la misma orden toman los bloqueos en el mismo orden.
CREATE FUNCTION public.inventory_work_demand_sync() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE orden uuid; w record;
BEGIN
 IF TG_TABLE_NAME='works' THEN
  PERFORM public.inventory_work_demand_refresh(NEW.laboratory_id,NEW.id);
  RETURN NULL;
 ELSIF TG_TABLE_NAME='event_resolutions' THEN
  SELECT e.order_id INTO orden FROM public.business_events e WHERE e.laboratory_id=NEW.laboratory_id AND e.id=NEW.event_id AND e.type='orden_enviada';
 ELSE
  orden:=NEW.order_id;
 END IF;
 IF orden IS NULL THEN RETURN NULL; END IF;
 FOR w IN SELECT x.id FROM public.works x WHERE x.laboratory_id=NEW.laboratory_id AND x.order_id=orden ORDER BY x.id LOOP
  PERFORM public.inventory_work_demand_refresh(NEW.laboratory_id,w.id);
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_work_demand_sync() FROM PUBLIC;
CREATE TRIGGER inventory_work_demand_on_work AFTER INSERT ON public.works
 FOR EACH ROW EXECUTE FUNCTION public.inventory_work_demand_sync();
CREATE TRIGGER inventory_work_demand_on_event AFTER INSERT ON public.business_events
 FOR EACH ROW WHEN (NEW.type='orden_enviada') EXECUTE FUNCTION public.inventory_work_demand_sync();
CREATE TRIGGER inventory_work_demand_on_resolution_choice AFTER UPDATE OF selected_resolution_version ON public.business_events
 FOR EACH ROW WHEN (NEW.type='orden_enviada' AND OLD.selected_resolution_version IS DISTINCT FROM NEW.selected_resolution_version)
 EXECUTE FUNCTION public.inventory_work_demand_sync();
CREATE TRIGGER inventory_work_demand_on_resolution AFTER INSERT ON public.event_resolutions
 FOR EACH ROW EXECUTE FUNCTION public.inventory_work_demand_sync();

-- 5. Relleno inicial: la demanda vigente de cada trabajo existente --------------------------------------------------------------
SELECT public.inventory_work_demand_refresh(w.laboratory_id,w.id) FROM public.works w ORDER BY w.laboratory_id,w.id;
ANALYZE public.inventory_work_demand_current, public.inventory_work_demand_current_lines;

-- 6. Lecturas sobre la tabla (mismas firmas y mismos resultados) --------------------------------------------------------------
--    Como en la 054 y la 059: sin SET (se expanden en quien las usa), cada nombre calificado con public., SECURITY INVOKER;
--    CREATE OR REPLACE conserva sus privilegios. published y quarantined se leen del evento (los mueve el despachador).
CREATE OR REPLACE FUNCTION public.inventory_work_demand(lab uuid, work uuid)
 RETURNS TABLE(event_id uuid, published boolean, quarantined boolean, resolution_version integer, replaced boolean, kind text, sku_id uuid, unit text,
  quantity numeric)
 LANGUAGE sql STABLE AS $$
 SELECT h.event_id,e.published_at IS NOT NULL,e.quarantined_at IS NOT NULL,h.resolution_version,h.replaced,l.kind,l.sku_id,l.unit,l.quantity
 FROM public.inventory_work_demand_current h
 JOIN public.business_events e ON e.laboratory_id=h.laboratory_id AND e.id=h.event_id
 JOIN public.inventory_work_demand_current_lines l ON l.laboratory_id=h.laboratory_id AND l.work_id=h.work_id
 WHERE h.laboratory_id=lab AND h.work_id=work
 ORDER BY l.position
$$;

-- Estimado D20 (045, 053, 055): la suma de la demanda vigente del artículo. Las líneas solo existen con su evento vigente.
CREATE OR REPLACE FUNCTION public.inventory_estimated_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE AS $$
 SELECT coalesce(sum(l.quantity),0)::numeric(14,4) FROM public.inventory_work_demand_current_lines l
 WHERE l.laboratory_id=lab AND l.work_id=work AND l.sku_id=sku
$$;

-- Línea de material (080) con el estimado leído de la tabla; el resto, igual que en la 080.
CREATE OR REPLACE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric,
  open_unit boolean)
 LANGUAGE sql STABLE AS $$
 SELECT b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o
 FROM (SELECT
   (SELECT coalesce(sum(l.quantity),0)::numeric(14,4) FROM public.inventory_work_demand_current_lines l
     WHERE l.laboratory_id=lab AND l.work_id=work AND l.sku_id=sku) AS e,
   coalesce((SELECT coalesce((SELECT sum(co.quantity) FROM public.inventory_consumptions_net co WHERE co.laboratory_id=lab AND co.work_id=work
       AND co.sku_id=sku AND co.work_revision=w.work_revision),0)
     -coalesce((SELECT sum(i.quantity) FROM public.inventory_consumption_inutilizations i WHERE i.laboratory_id=lab AND i.work_id=work AND i.sku_id=sku
       AND i.work_revision=w.work_revision),0)
    FROM public.works w WHERE w.laboratory_id=lab AND w.id=work),0) AS r,
   (SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_demand_differences d
    JOIN public.works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    WHERE d.laboratory_id=lab AND d.work_id=work AND d.sku_id=sku AND d.status='aceptada' AND d.work_revision=w.work_revision) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o
   OFFSET 0) b
$$;

-- 7. Privilegios del runtime: solo lectura de las dos tablas.
GRANT SELECT ON public.inventory_work_demand_current, public.inventory_work_demand_current_lines TO innovatech_api;
