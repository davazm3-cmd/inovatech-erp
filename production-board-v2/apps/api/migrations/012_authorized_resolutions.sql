-- 012: resoluciones autorizadas versionadas, selección explícita por evento, auditoría de
-- reanudación append-only y ruta de escritura controlada en PostgreSQL.
--
-- Compatibilidad histórica: la tabla de la 011 tenía una fila por evento y trigger inmutable,
-- así que no se altera por UPDATE. Se renombra, se copia cada fila como versión 1 conservando
-- contenido, actor, motivo y fecha, y se elimina la tabla vieja. Ninguna resolución histórica
-- queda seleccionada: la vinculación exige autorización explícita. Los eventos ya publicados
-- no se reabren ni cambian sus efectos.
--
-- Garantías del rol runtime (innovatech_api): no puede insertar resoluciones ni auditorías, ni
-- cambiar selected_resolution_version, ni reiniciar contadores o cuarentena. Solo puede hacerlo
-- a través de authorize_and_resume(), que valida evento, actor, permiso, operación y demanda
-- bajo el bloqueo de la fila del evento. El propietario de la base (innovatech_owner, superusuario
-- local) NO está restringido por estas defensas; puede desactivar triggers y saltarse privilegios.

-- 1. event_resolutions versionada e inmutable.
ALTER TABLE event_resolutions RENAME TO event_resolutions_011;
ALTER TRIGGER immutable_resolution ON event_resolutions_011 RENAME TO immutable_resolution_011;
CREATE TABLE event_resolutions (
 laboratory_id uuid NOT NULL, event_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 authorized_demand jsonb NOT NULL CHECK(jsonb_typeof(authorized_demand)='array'),
 authorized_by uuid NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>0),
 authorized_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,event_id,version),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES business_events(laboratory_id,id),
 FOREIGN KEY(laboratory_id,authorized_by) REFERENCES users(laboratory_id,id)
);
INSERT INTO event_resolutions(laboratory_id,event_id,version,authorized_demand,authorized_by,reason,authorized_at)
SELECT laboratory_id,event_id,1,authorized_demand,authorized_by,reason||' [migrada de 011 como versión 1, sin seleccionar]',created_at
FROM event_resolutions_011;
DROP TABLE event_resolutions_011;
CREATE TRIGGER immutable_resolution BEFORE UPDATE OR DELETE ON event_resolutions FOR EACH ROW EXECUTE FUNCTION immutable_record();
GRANT SELECT ON event_resolutions TO innovatech_api;

-- 2. Selección explícita: la única resolución que el consumidor puede usar.
ALTER TABLE business_events ADD COLUMN selected_resolution_version integer;
ALTER TABLE business_events ADD CONSTRAINT business_events_selected_resolution_fkey
 FOREIGN KEY(laboratory_id,id,selected_resolution_version) REFERENCES event_resolutions(laboratory_id,event_id,version);

-- 3. Auditoría de reanudación, append-only, una por operación idempotente.
CREATE TABLE resume_audit (
 laboratory_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), event_id uuid NOT NULL,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>0),
 previous_selected_version integer, new_selected_version integer NOT NULL,
 previous_attempt_count integer NOT NULL, previous_last_error text,
 previous_quarantined_at timestamptz, previous_next_attempt_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES business_events(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,event_id,new_selected_version) REFERENCES event_resolutions(laboratory_id,event_id,version)
);
CREATE TRIGGER immutable_resume_audit BEFORE UPDATE OR DELETE ON resume_audit FOR EACH ROW EXECUTE FUNCTION immutable_record();
GRANT SELECT ON resume_audit TO innovatech_api;

-- 4. Comando y permiso administrativo. El permiso se declara; no se concede a nadie aquí.
INSERT INTO commands(name) VALUES ('autorizarYReanudar');
INSERT INTO permissions(code) VALUES ('inventario.resolver');

-- 5. Trigger de business_events (sustituye al de 009). Reglas:
--    identidad y contenido inmutables; published_at solo NULL→valor; tras publicar nada operativo
--    cambia; al publicar no cambian contador, cuarentena ni selección; el runtime nunca baja el
--    contador, ni sale de cuarentena, ni cambia la selección (solo authorize_and_resume, que corre
--    como owner, puede).
CREATE OR REPLACE FUNCTION publish_event_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.actor_id,NEW.operation_id,NEW.type,NEW.revision,NEW.content,NEW.created_at,NEW.sequence,NEW.schema_version)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.actor_id,OLD.operation_id,OLD.type,OLD.revision,OLD.content,OLD.created_at,OLD.sequence,OLD.schema_version)
  OR (OLD.published_at IS NOT NULL AND ROW(NEW.published_at,NEW.attempt_count,NEW.last_error,NEW.quarantined_at,NEW.next_attempt_at,NEW.selected_resolution_version)
   IS DISTINCT FROM ROW(OLD.published_at,OLD.attempt_count,OLD.last_error,OLD.quarantined_at,OLD.next_attempt_at,OLD.selected_resolution_version))
  OR (NEW.published_at IS NOT NULL AND OLD.published_at IS NULL AND (NEW.attempt_count<>OLD.attempt_count
   OR NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at OR NEW.selected_resolution_version IS DISTINCT FROM OLD.selected_resolution_version))
 THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF current_user='innovatech_api' AND (NEW.attempt_count<OLD.attempt_count
  OR (OLD.quarantined_at IS NOT NULL AND NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at)
  OR NEW.selected_resolution_version IS DISTINCT FROM OLD.selected_resolution_version)
 THEN RAISE EXCEPTION 'runtime cannot requeue events'; END IF;
 RETURN NEW;
END $$;

-- 6. Ruta de escritura controlada. Valida y persiste en una sola transacción, bajo FOR UPDATE del
--    evento. Los errores llevan código estable al inicio del mensaje. SECURITY DEFINER con
--    search_path fijo, objetos cualificados y EXECUTE restringido al runtime.
CREATE FUNCTION public.authorize_and_resume(lab uuid,event uuid,actor uuid,operation uuid,demand jsonb,reason text)
RETURNS TABLE(version integer,previous_selected_version integer,previous_attempt_count integer,previous_last_error text,previous_quarantined_at timestamptz,previous_next_attempt_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ev public.business_events; w jsonb; l jsonb; wid text; sid text; seen_works text[]:='{}'; seen_skus text[]:='{}';
 category text; snap jsonb; sku_unit text; next_version integer; covered text[]:='{}';
 critical constant text[]:=ARRAY['fija','removible','implante'];
 qty_pattern constant text:='^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$';
BEGIN
 IF reason IS NULL OR length(btrim(reason))=0 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: motivo obligatorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.laboratory_context c WHERE c.id=lab) THEN RAISE EXCEPTION 'NO_AUTORIZADO: laboratorio no configurado'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active) THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='inventario.resolver' AND g.scope='laboratorio')
  AND NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=actor AND p.permission='inventario.resolver' AND p.scope='laboratorio')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: requiere inventario.resolver con alcance laboratorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='autorizarYReanudar' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 SELECT * INTO ev FROM public.business_events e WHERE e.laboratory_id=lab AND e.id=event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'EVENTO_INEXISTENTE: %',event; END IF;
 IF ev.published_at IS NOT NULL THEN RAISE EXCEPTION 'EVENTO_PUBLICADO: no admite resoluciones ni cambios de selección'; END IF;
 IF ev.type<>'orden_enviada' OR ev.schema_version<>'2' THEN RAISE EXCEPTION 'EVENTO_NO_ADMITIDO: tipo % schema %',ev.type,ev.schema_version; END IF;
 IF jsonb_typeof(ev.content->'demand')<>'array' OR jsonb_typeof(ev.content->'work_ids')<>'array' THEN RAISE EXCEPTION 'SNAPSHOT_INCONSISTENTE: sin demand o work_ids'; END IF;
 IF jsonb_typeof(demand)<>'array' OR jsonb_array_length(demand)=0 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: la demanda autorizada debe ser una lista no vacía'; END IF;
 FOR w IN SELECT * FROM jsonb_array_elements(demand) LOOP
  IF jsonb_typeof(w)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(w) k WHERE k NOT IN ('work_id','lines')) OR NOT (w ? 'work_id') OR NOT (w ? 'lines')
   OR jsonb_typeof(w->'work_id')<>'string' OR jsonb_typeof(w->'lines')<>'array'
  THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: cada trabajo admite solo work_id y lines'; END IF;
  wid:=w->>'work_id';
  IF wid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: work_id inválido %',wid; END IF;
  IF wid=ANY(seen_works) THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: work_id repetido %',wid; END IF;
  seen_works:=seen_works||wid;
  SELECT d INTO snap FROM jsonb_array_elements(ev.content->'demand') d WHERE d->>'work_id'=wid;
  IF snap IS NULL THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: trabajo % ajeno al evento',wid; END IF;
  category:=snap->>'category';
  IF category=ANY(critical) AND jsonb_array_length(w->'lines')=0 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: trabajo crítico % (%) quedaría sin líneas',wid,category; END IF;
  seen_skus:='{}';
  FOR l IN SELECT * FROM jsonb_array_elements(w->'lines') LOOP
   IF jsonb_typeof(l)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(l) k WHERE k NOT IN ('sku_id','quantity','unit'))
    OR jsonb_typeof(l->'sku_id')<>'string' OR jsonb_typeof(l->'quantity')<>'string' OR jsonb_typeof(l->'unit')<>'string'
   THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: cada línea admite solo sku_id, quantity y unit como texto (trabajo %)',wid; END IF;
   sid:=l->>'sku_id';
   IF sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: sku_id inválido % (trabajo %)',sid,wid; END IF;
   IF sid=ANY(seen_skus) THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: SKU % repetido en trabajo %',sid,wid; END IF;
   seen_skus:=seen_skus||sid;
   IF (l->>'quantity') !~ qty_pattern OR (l->>'quantity')::numeric<=0 THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: cantidad inválida "%" (trabajo %, SKU %)',l->>'quantity',wid,sid; END IF;
   SELECT s.unit INTO sku_unit FROM public.skus s WHERE s.laboratory_id=lab AND s.id=sid::uuid AND s.active;
   IF sku_unit IS NULL THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: SKU % inexistente o inactivo (trabajo %)',sid,wid; END IF;
   IF sku_unit<>(l->>'unit') THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: unidad "%" incompatible con SKU % (%)',l->>'unit',sid,sku_unit; END IF;
  END LOOP;
 END LOOP;
 -- Cobertura efectiva: todo trabajo crítico del snapshot NO sustituido debe conservar líneas.
 FOR snap IN SELECT * FROM jsonb_array_elements(ev.content->'demand') LOOP
  IF NOT ((snap->>'work_id')=ANY(seen_works)) AND (snap->>'category')=ANY(critical)
   AND (jsonb_typeof(snap->'lines')<>'array' OR jsonb_array_length(snap->'lines')=0)
  THEN RAISE EXCEPTION 'RESOLUCION_INCONSISTENTE: trabajo crítico % (%) sigue sin demanda efectiva; la resolución debe cubrirlo',snap->>'work_id',snap->>'category'; END IF;
 END LOOP;
 SELECT coalesce(max(r.version),0)+1 INTO next_version FROM public.event_resolutions r WHERE r.laboratory_id=lab AND r.event_id=event;
 INSERT INTO public.event_resolutions(laboratory_id,event_id,version,authorized_demand,authorized_by,reason)
 VALUES(lab,event,next_version,demand,actor,reason);
 INSERT INTO public.resume_audit(laboratory_id,event_id,actor_id,operation_id,reason,previous_selected_version,new_selected_version,
  previous_attempt_count,previous_last_error,previous_quarantined_at,previous_next_attempt_at)
 VALUES(lab,event,actor,operation,reason,ev.selected_resolution_version,next_version,ev.attempt_count,ev.last_error,ev.quarantined_at,ev.next_attempt_at);
 UPDATE public.business_events e SET selected_resolution_version=next_version,quarantined_at=NULL,next_attempt_at=NULL,last_error=NULL,attempt_count=0
 WHERE e.laboratory_id=lab AND e.id=event;
 RETURN QUERY SELECT next_version,ev.selected_resolution_version,ev.attempt_count,ev.last_error,ev.quarantined_at,ev.next_attempt_at;
END $$;
REVOKE ALL ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) TO innovatech_api;
