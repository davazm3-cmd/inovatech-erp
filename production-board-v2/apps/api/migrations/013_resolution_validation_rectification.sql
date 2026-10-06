-- 013: cierre de hallazgos de la Fase 2.8.
-- H1. authorize_and_resume (012) evaluaba jsonb_typeof(l->'quantity') <> 'string': con la propiedad
--     ausente la condición es NULL, el IF no dispara y la resolución sin cantidad se persistía. La
--     función se reemplaza (misma firma, privilegios y transacción) con comprobaciones que nunca
--     terminan en NULL: presencia con `?`, tipos con IS DISTINCT FROM, formato antes de convertir,
--     y validación completa del snapshot (ids, duplicados, correspondencia work_ids/demand,
--     pertenencia a la orden, categorías, líneas, SKUs y almacén). Sin Number ni redondeo.
-- H2. La 012 concatenó " [migrada de 011 como versión 1, sin seleccionar]" al motivo histórico. La
--     resolución es inmutable y la 012 ya está aplicada: se registra una rectificación append-only
--     vinculada a la fila, con el motivo almacenado, el motivo original recuperado, la alteración,
--     el método y la referencia de recuperación. El evento histórico no se reabre ni se selecciona.

-- 1. Validación de una línea de demanda {sku_id, quantity, unit}. Solo la invocan las funciones de
--    esta migración (como owner); el runtime no la ejecuta directamente.
CREATE FUNCTION public.validate_demand_line(lab uuid,l jsonb,code text,wid text) RETURNS text
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE sid text; q text; sku_unit text;
 uuid_pattern constant text:='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
 qty_pattern constant text:='^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$';
BEGIN
 IF l IS NULL OR jsonb_typeof(l) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION '%: línea no es un objeto (trabajo %)',code,wid; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(l) k WHERE k NOT IN ('sku_id','quantity','unit')) THEN RAISE EXCEPTION '%: cada línea admite solo sku_id, quantity y unit (trabajo %)',code,wid; END IF;
 IF NOT (l ? 'sku_id') OR jsonb_typeof(l->'sku_id') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION '%: sku_id ausente o no es texto (trabajo %)',code,wid; END IF;
 IF NOT (l ? 'quantity') OR jsonb_typeof(l->'quantity') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION '%: quantity ausente o no es texto (trabajo %)',code,wid; END IF;
 IF NOT (l ? 'unit') OR jsonb_typeof(l->'unit') IS DISTINCT FROM 'string' OR length(btrim(l->>'unit'))=0 THEN RAISE EXCEPTION '%: unit ausente o vacía (trabajo %)',code,wid; END IF;
 sid:=l->>'sku_id'; q:=l->>'quantity';
 IF sid !~ uuid_pattern THEN RAISE EXCEPTION '%: sku_id inválido % (trabajo %)',code,sid,wid; END IF;
 IF q !~ qty_pattern THEN RAISE EXCEPTION '%: cantidad inválida "%" (trabajo %, SKU %); hasta 10 enteros y 4 decimales, sin signo ni exponente',code,q,wid,sid; END IF;
 IF q !~ '[1-9]' THEN RAISE EXCEPTION '%: cantidad no positiva "%" (trabajo %, SKU %)',code,q,wid,sid; END IF;
 SELECT s.unit INTO sku_unit FROM public.skus s WHERE s.laboratory_id=lab AND s.id=sid::uuid AND s.active;
 IF sku_unit IS NULL THEN RAISE EXCEPTION '%: SKU % inexistente o inactivo (trabajo %)',code,sid,wid; END IF;
 IF sku_unit IS DISTINCT FROM (l->>'unit') THEN RAISE EXCEPTION '%: unidad "%" incompatible con SKU % (%)',code,l->>'unit',sid,sku_unit; END IF;
 RETURN sid;
END $$;
REVOKE ALL ON FUNCTION public.validate_demand_line(uuid,jsonb,text,text) FROM PUBLIC;

-- 2. Ruta de escritura controlada, corregida.
CREATE OR REPLACE FUNCTION public.authorize_and_resume(lab uuid,event uuid,actor uuid,operation uuid,demand jsonb,reason text)
RETURNS TABLE(version integer,previous_selected_version integer,previous_attempt_count integer,previous_last_error text,previous_quarantined_at timestamptz,previous_next_attempt_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ev public.business_events; w jsonb; l jsonb; snap jsonb; wid text; sid text;
 listed_ids text[]:='{}'; snap_ids text[]:='{}'; seen_works text[]:='{}'; seen_skus text[]:='{}';
 owned integer; next_version integer;
 critical constant text[]:=ARRAY['fija','removible','implante'];
 categories constant text[]:=ARRAY['fija','removible','implante','ortodoncia','guardas','servicios'];
 uuid_pattern constant text:='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
 -- Argumentos y autoridad.
 IF lab IS NULL OR event IS NULL OR actor IS NULL OR operation IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: argumentos nulos'; END IF;
 IF reason IS NULL OR length(btrim(reason))=0 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: motivo obligatorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.laboratory_context c WHERE c.id=lab) THEN RAISE EXCEPTION 'NO_AUTORIZADO: laboratorio no configurado'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active) THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='inventario.resolver' AND g.scope='laboratorio')
  AND NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=actor AND p.permission='inventario.resolver' AND p.scope='laboratorio')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: requiere inventario.resolver con alcance laboratorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='autorizarYReanudar' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 -- Evento bajo bloqueo de fila.
 SELECT * INTO ev FROM public.business_events e WHERE e.laboratory_id=lab AND e.id=event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'EVENTO_INEXISTENTE: %',event; END IF;
 IF ev.published_at IS NOT NULL THEN RAISE EXCEPTION 'EVENTO_PUBLICADO: no admite resoluciones ni cambios de selección'; END IF;
 IF ev.type IS DISTINCT FROM 'orden_enviada' OR ev.schema_version IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'EVENTO_NO_ADMITIDO: tipo % schema %',ev.type,ev.schema_version; END IF;
 -- Snapshot: estructura, almacén, work_ids, demand, líneas, correspondencia y pertenencia.
 IF ev.content IS NULL OR jsonb_typeof(ev.content) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: contenido ausente'; END IF;
 IF NOT (ev.content ? 'work_ids') OR jsonb_typeof(ev.content->'work_ids') IS DISTINCT FROM 'array'
  OR NOT (ev.content ? 'demand') OR jsonb_typeof(ev.content->'demand') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: work_ids y demand deben ser listas'; END IF;
 IF NOT (ev.content ? 'warehouse_id') OR jsonb_typeof(ev.content->'warehouse_id') IS DISTINCT FROM 'string' OR (ev.content->>'warehouse_id') !~ uuid_pattern
 THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: warehouse_id ausente o inválido en el evento'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.warehouses wh WHERE wh.laboratory_id=lab AND wh.id=(ev.content->>'warehouse_id')::uuid AND wh.active)
 THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: almacén % inexistente o inactivo',ev.content->>'warehouse_id'; END IF;
 FOR w IN SELECT * FROM jsonb_array_elements(ev.content->'work_ids') LOOP
  IF jsonb_typeof(w) IS DISTINCT FROM 'string' OR (w#>>'{}') !~ uuid_pattern THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: work_id inválido en work_ids'; END IF;
  IF (w#>>'{}')=ANY(listed_ids) THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: work_id % repetido en work_ids',w#>>'{}'; END IF;
  listed_ids:=listed_ids||(w#>>'{}');
 END LOOP;
 FOR snap IN SELECT * FROM jsonb_array_elements(ev.content->'demand') LOOP
  IF jsonb_typeof(snap) IS DISTINCT FROM 'object' OR NOT (snap ? 'work_id') OR jsonb_typeof(snap->'work_id') IS DISTINCT FROM 'string' OR (snap->>'work_id') !~ uuid_pattern
  THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: trabajo sin work_id válido en demand'; END IF;
  wid:=snap->>'work_id';
  IF wid=ANY(snap_ids) THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: trabajo % repetido en demand',wid; END IF;
  snap_ids:=snap_ids||wid;
  IF NOT (wid=ANY(listed_ids)) THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: trabajo % en demand pero no en work_ids',wid; END IF;
  IF NOT (snap ? 'category') OR jsonb_typeof(snap->'category') IS DISTINCT FROM 'string' OR NOT ((snap->>'category')=ANY(categories))
  THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: categoría no admitida en trabajo %',wid; END IF;
  IF NOT (snap ? 'lines') OR jsonb_typeof(snap->'lines') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: lines ausente o no es lista en trabajo %',wid; END IF;
  seen_skus:='{}';
  FOR l IN SELECT * FROM jsonb_array_elements(snap->'lines') LOOP
   sid:=public.validate_demand_line(lab,l,'SNAPSHOT_INCONSISTENTE',wid);
   IF sid=ANY(seen_skus) THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: SKU % repetido en trabajo %',sid,wid; END IF;
   seen_skus:=seen_skus||sid;
  END LOOP;
 END LOOP;
 IF cardinality(listed_ids) IS DISTINCT FROM cardinality(snap_ids) THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: work_ids declara % trabajos y demand %',cardinality(listed_ids),cardinality(snap_ids); END IF;
 SELECT count(*) INTO owned FROM public.works wk WHERE wk.laboratory_id=lab AND wk.order_id=ev.order_id AND wk.id::text=ANY(snap_ids);
 IF owned IS DISTINCT FROM cardinality(snap_ids) THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: % trabajos en el evento, % pertenecen a la orden %',cardinality(snap_ids),owned,ev.order_id; END IF;
 -- Resolución: contenedor, trabajos, líneas.
 IF demand IS NULL OR jsonb_typeof(demand) IS DISTINCT FROM 'array' OR jsonb_array_length(demand)=0
 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: la demanda autorizada debe ser una lista no vacía'; END IF;
 FOR w IN SELECT * FROM jsonb_array_elements(demand) LOOP
  IF jsonb_typeof(w) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(w) k WHERE k NOT IN ('work_id','lines'))
   OR NOT (w ? 'work_id') OR NOT (w ? 'lines') OR jsonb_typeof(w->'work_id') IS DISTINCT FROM 'string' OR jsonb_typeof(w->'lines') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: cada trabajo admite solo work_id (texto) y lines (lista)'; END IF;
  wid:=w->>'work_id';
  IF wid !~ uuid_pattern THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: work_id inválido %',wid; END IF;
  IF wid=ANY(seen_works) THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: work_id repetido %',wid; END IF;
  seen_works:=seen_works||wid;
  IF NOT (wid=ANY(snap_ids)) THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: trabajo % ajeno al evento',wid; END IF;
  SELECT d INTO snap FROM jsonb_array_elements(ev.content->'demand') d WHERE d->>'work_id'=wid;
  IF (snap->>'category')=ANY(critical) AND jsonb_array_length(w->'lines')=0 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: trabajo crítico % (%) quedaría sin líneas',wid,snap->>'category'; END IF;
  seen_skus:='{}';
  FOR l IN SELECT * FROM jsonb_array_elements(w->'lines') LOOP
   sid:=public.validate_demand_line(lab,l,'RESOLUCION_INCONSISTENTE',wid);
   IF sid=ANY(seen_skus) THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: SKU % repetido en trabajo %',sid,wid; END IF;
   seen_skus:=seen_skus||sid;
  END LOOP;
 END LOOP;
 -- Cobertura efectiva: todo trabajo crítico no sustituido debe conservar líneas.
 FOR snap IN SELECT * FROM jsonb_array_elements(ev.content->'demand') LOOP
  IF NOT ((snap->>'work_id')=ANY(seen_works)) AND (snap->>'category')=ANY(critical) AND jsonb_array_length(snap->'lines')=0
  THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: trabajo crítico % (%) sigue sin demanda efectiva; la resolución debe cubrirlo',snap->>'work_id',snap->>'category'; END IF;
 END LOOP;
 -- Persistencia: versión siguiente bajo el bloqueo, resolución inmutable, auditoría, vinculación y reanudación.
 SELECT coalesce(max(r.version),0)+1 INTO next_version FROM public.event_resolutions r WHERE r.laboratory_id=lab AND r.event_id=event;
 INSERT INTO public.event_resolutions(laboratory_id,event_id,version,authorized_demand,authorized_by,reason) VALUES(lab,event,next_version,demand,actor,reason);
 INSERT INTO public.resume_audit(laboratory_id,event_id,actor_id,operation_id,reason,previous_selected_version,new_selected_version,
  previous_attempt_count,previous_last_error,previous_quarantined_at,previous_next_attempt_at)
 VALUES(lab,event,actor,operation,reason,ev.selected_resolution_version,next_version,ev.attempt_count,ev.last_error,ev.quarantined_at,ev.next_attempt_at);
 UPDATE public.business_events e SET selected_resolution_version=next_version,quarantined_at=NULL,next_attempt_at=NULL,last_error=NULL,attempt_count=0
 WHERE e.laboratory_id=lab AND e.id=event;
 RETURN QUERY SELECT next_version,ev.selected_resolution_version,ev.attempt_count,ev.last_error,ev.quarantined_at,ev.next_attempt_at;
END $$;
-- CREATE OR REPLACE conserva los privilegios de la 012 (sin PUBLIC, EXECUTE al runtime). Se reafirman.
REVOKE ALL ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) TO innovatech_api;

-- 3. H2. Rectificación append-only de la resolución histórica alterada por la 012.
CREATE TABLE resolution_rectifications (
 laboratory_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), event_id uuid NOT NULL, version integer NOT NULL,
 stored_reason text NOT NULL, original_reason text NOT NULL, alteration text NOT NULL,
 recovery_method text NOT NULL, recovery_reference text NOT NULL,
 rectified_by text NOT NULL, rectified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,event_id,version) REFERENCES event_resolutions(laboratory_id,event_id,version)
);
CREATE TRIGGER immutable_rectification BEFORE UPDATE OR DELETE ON resolution_rectifications FOR EACH ROW EXECUTE FUNCTION immutable_record();
GRANT SELECT ON resolution_rectifications TO innovatech_api;
INSERT INTO resolution_rectifications(laboratory_id,event_id,version,stored_reason,original_reason,alteration,recovery_method,recovery_reference,rectified_by)
SELECT laboratory_id,event_id,version,reason,
 left(reason,length(reason)-length(' [migrada de 011 como versión 1, sin seleccionar]')),
 'La migración 012 concatenó el sufijo " [migrada de 011 como versión 1, sin seleccionar]" al motivo al copiar la fila de event_resolutions (011) como versión 1. La fila es inmutable y no se corrige in situ.',
 'Inversión exacta de la transformación de la 012 (eliminación del sufijo literal). Contrastada con el script de sesión que insertó la fila original, no con un respaldo independiente de la base.',
 'migrations/012_authorized_resolutions.sql (INSERT ... reason||'' [migrada de 011 como versión 1, sin seleccionar]''); scratchpad evidencia-H2-run-resolution.mjs línea 12, sha256 ec6ecb9929a7add4e878e08ef3f4b4cf5383fed5f59140fe7dd1e8101fb31fa8',
 'Migración 013; sesión de ingeniería del 2026-09-26 sobre el entorno sintético de regresión, autorizada por el responsable del repositorio'
FROM event_resolutions WHERE reason LIKE '% [migrada de 011 como versión 1, sin seleccionar]';
