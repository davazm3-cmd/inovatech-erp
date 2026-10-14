-- Captura F4, SPEC §5.9 / R-124 a R-127: calendario explícito y compromisos por trabajo.
-- Archivo preparado fuera de migrations mientras corre la verificación 097-099.
ALTER TABLE public.work_versions ADD requested_due_date date, ADD urgent boolean;
CREATE TABLE public.work_admin (
 laboratory_id uuid NOT NULL,work_id uuid NOT NULL,order_id uuid NOT NULL,revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 urgency_pct numeric(5,2) CHECK(urgency_pct BETWEEN 0 AND 100),urgency_set_by uuid,urgency_set_at timestamptz,
 committed_due_date date,proposed_due_date date,proposal_base_date date,proposal_business_days integer CHECK(proposal_business_days>=0),
 proposal_item_id uuid,proposal_item_version bigint,proposal_calendar_revision bigint,
 frozen_quote_revision bigint,frozen_at timestamptz,
 PRIMARY KEY(laboratory_id,work_id),FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,urgency_set_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,proposal_item_id,proposal_item_version) REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 CHECK((urgency_pct IS NULL)=(urgency_set_by IS NULL) AND (urgency_pct IS NULL)=(urgency_set_at IS NULL)),
 CHECK((frozen_quote_revision IS NULL)=(frozen_at IS NULL))
);
CREATE TABLE public.work_commitment_changes (
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,
 previous_date date,new_date date NOT NULL,proposed_date date,reason_code text,reason_label text,reason text CHECK(length(reason)<=500),
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK(reason_code IS DISTINCT FROM 'otro' OR length(btrim(reason))>0)
);
CREATE TRIGGER immutable_work_commitment_change BEFORE UPDATE OR DELETE ON public.work_commitment_changes
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_captura_work_admin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.revision<>OLD.revision+1 OR (NEW.laboratory_id,NEW.work_id,NEW.order_id) IS DISTINCT FROM (OLD.laboratory_id,OLD.work_id,OLD.order_id)
   OR (OLD.frozen_at IS NOT NULL AND (NEW.frozen_at,NEW.frozen_quote_revision) IS DISTINCT FROM (OLD.frozen_at,OLD.frozen_quote_revision)))
 THEN RAISE EXCEPTION 'REVISION_CAMBIO'; END IF;
 IF NEW.urgency_pct IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.works w JOIN public.work_versions v
   ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id AND v.urgent IS TRUE)
 THEN RAISE EXCEPTION 'URGENCIA_NO_MARCADA'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_captura_work_admin() FROM PUBLIC;
CREATE TRIGGER guard_captura_work_admin BEFORE INSERT OR UPDATE ON public.work_admin FOR EACH ROW EXECUTE FUNCTION public.guard_captura_work_admin();

CREATE FUNCTION public.captura_calendario_valido(payload jsonb) RETURNS boolean
 LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE entry jsonb;fecha text;abiertos text[];cerrados text[];
BEGIN
 IF jsonb_typeof(payload->'dias_laborables') IS DISTINCT FROM 'array'
  OR jsonb_typeof(payload->'dias_no_laborables') IS DISTINCT FROM 'array'
  OR jsonb_typeof(payload->'dias_abiertos_extraordinarios') IS DISTINCT FROM 'array'
  OR coalesce(payload->>'vigente_desde','')!~'^\d{4}-\d{2}-\d{2}$'
  OR (payload->>'vigente_desde')::date::text<>(payload->>'vigente_desde')
 THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'dias_laborables') d WHERE jsonb_typeof(d)<>'number'
  OR d::text!~'^[1-7]$') OR (SELECT count(*)<>count(DISTINCT d) FROM jsonb_array_elements(payload->'dias_laborables') d)
 THEN RETURN false; END IF;
 FOR entry IN SELECT * FROM jsonb_array_elements(payload->'dias_no_laborables') UNION ALL SELECT * FROM jsonb_array_elements(payload->'dias_abiertos_extraordinarios') LOOP
  fecha:=entry->>'fecha';
  IF coalesce(fecha,'')!~'^\d{4}-\d{2}-\d{2}$' OR fecha::date::text<>fecha
   OR jsonb_typeof(entry->'descripcion') IS DISTINCT FROM 'string' OR length(btrim(entry->>'descripcion')) NOT BETWEEN 1 AND 120
  THEN RETURN false; END IF;
 END LOOP;
 SELECT array_agg(x->>'fecha') INTO cerrados FROM jsonb_array_elements(payload->'dias_no_laborables') x;
 SELECT array_agg(x->>'fecha') INTO abiertos FROM jsonb_array_elements(payload->'dias_abiertos_extraordinarios') x;
 IF cerrados&&abiertos OR (SELECT count(*)<>count(DISTINCT d) FROM unnest(cerrados) d)
  OR (SELECT count(*)<>count(DISTINCT d) FROM unnest(abiertos) d)
 THEN RETURN false; END IF;
 RETURN jsonb_array_length(payload->'dias_laborables')>0 OR jsonb_array_length(payload->'dias_abiertos_extraordinarios')>0;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.captura_calendario_valido(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_calendario_valido(jsonb) TO innovatech_api;
CREATE FUNCTION public.guard_captura_calendario() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.scope='laboratorio.calendario' AND NOT public.captura_calendario_valido(NEW.payload)
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: calendario laboral',ERRCODE='23514',CONSTRAINT='captura_calendario_invalido'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_captura_calendario() FROM PUBLIC;
CREATE TRIGGER guard_captura_calendario BEFORE INSERT ON public.settings_versions FOR EACH ROW EXECUTE FUNCTION public.guard_captura_calendario();
CREATE FUNCTION public.captura_dia_habil(base date,dias integer,calendar jsonb) RETURNS date
 LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE proposed date;left_days integer;open boolean;available date[];
BEGIN
 IF NOT public.captura_calendario_valido(calendar) OR dias IS NULL OR dias<0 THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE'; END IF;
 IF base IS NULL THEN RETURN NULL; END IF;
 IF jsonb_array_length(calendar->'dias_laborables')=0 THEN
  SELECT array_agg((x->>'fecha')::date ORDER BY (x->>'fecha')::date) INTO available
   FROM jsonb_array_elements(calendar->'dias_abiertos_extraordinarios') x
   WHERE CASE WHEN dias=0 THEN (x->>'fecha')::date>=base ELSE (x->>'fecha')::date>base END;
  proposed:=available[CASE WHEN dias=0 THEN 1 ELSE dias END];
  IF proposed IS NULL THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE'; END IF; RETURN proposed;
 END IF;
 proposed:=base;left_days:=dias;
 LOOP
  IF dias>0 THEN proposed:=proposed+1; END IF;
  open:=EXISTS(SELECT 1 FROM jsonb_array_elements(calendar->'dias_abiertos_extraordinarios') x WHERE x->>'fecha'=proposed::text)
   OR (EXISTS(SELECT 1 FROM jsonb_array_elements_text(calendar->'dias_laborables') d WHERE d::int=extract(isodow FROM proposed))
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(calendar->'dias_no_laborables') x WHERE x->>'fecha'=proposed::text));
  IF open THEN IF dias=0 THEN RETURN proposed; END IF; left_days:=left_days-1;IF left_days=0 THEN RETURN proposed;END IF;END IF;
  IF dias=0 THEN proposed:=proposed+1; END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.captura_dia_habil(date,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_dia_habil(date,integer,jsonb) TO innovatech_api;
GRANT SELECT ON public.work_admin,public.work_commitment_changes TO innovatech_api;
