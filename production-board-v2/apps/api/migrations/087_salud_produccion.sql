-- Proyección reconstruible de las coberturas de Producción de Salud.
-- Se actualiza en la misma transacción que los eventos/participaciones. Nunca
-- sustituye la historia. Sin tareas, antigüedad permitida ni valores de negocio.
CREATE TABLE public.health_production_facts (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 den integer NOT NULL DEFAULT 0 CHECK(den>=0), tecnico integer NOT NULL DEFAULT 0,
 participacion integer NOT NULL DEFAULT 0, inicio integer NOT NULL DEFAULT 0,
 salidas_sin_tecnico integer NOT NULL DEFAULT 0, salidas_sin_participacion integer NOT NULL DEFAULT 0,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,id) REFERENCES public.production_units(laboratory_id,id) ON DELETE CASCADE,
 CHECK(tecnico BETWEEN 0 AND den AND participacion BETWEEN 0 AND den AND inicio BETWEEN 0 AND den
   AND salidas_sin_tecnico BETWEEN 0 AND den AND salidas_sin_participacion BETWEEN 0 AND den)
);
CREATE TABLE public.health_production_state (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id text NOT NULL CHECK(id='salidas'),
 fingerprint text NOT NULL, PRIMARY KEY(laboratory_id,id)
);
GRANT SELECT ON public.health_production_facts,public.health_production_state TO innovatech_api;

-- Oráculo por conjuntos: la misma definición que el recorrido histórico. Al
-- refrescar una UP el índice único (laboratory_id,unit_id,seq) limita el trabajo.
CREATE FUNCTION public.health_production_canonical(lab uuid, units uuid[] DEFAULT NULL)
 RETURNS TABLE(id uuid,den integer,tecnico integer,participacion integer,inicio integer,
 salidas_sin_tecnico integer,salidas_sin_participacion integer)
 LANGUAGE sql STABLE PARALLEL SAFE AS $$
 SELECT e.unit_id,count(*) FILTER(WHERE e.type='salida')::int,
   count(*) FILTER(WHERE e.type='salida' AND e.technician_staff_id IS NOT NULL)::int,
   count(*) FILTER(WHERE e.type='salida' AND pp.source_event_id IS NOT NULL)::int,
   count(*) FILTER(WHERE e.type='salida' AND e.ult_inicio>coalesce(e.ult_entrada,0))::int,
   count(*) FILTER(WHERE e.type='salida' AND e.technician_staff_id IS NULL AND e.from_station_id IS NOT NULL)::int,
   count(*) FILTER(WHERE e.type='salida' AND pp.source_event_id IS NULL AND e.from_station_id IS NOT NULL
     AND public.origen_sin_destajo(e.data) IS NULL)::int
 FROM (SELECT e.*,max(e.seq) FILTER(WHERE e.type='inicio') OVER w AS ult_inicio,
     max(e.seq) FILTER(WHERE e.type='entrada') OVER w AS ult_entrada
   FROM public.production_unit_events e WHERE e.laboratory_id=lab AND e.type IN ('entrada','inicio','salida')
     AND (units IS NULL OR e.unit_id=ANY(units))
   WINDOW w AS (PARTITION BY e.unit_id ORDER BY e.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)) e
 LEFT JOIN public.piecework_participations pp ON (pp.laboratory_id,pp.source_event_id)=(lab,e.id)
 GROUP BY e.unit_id
$$;
REVOKE ALL ON FUNCTION public.health_production_canonical(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_production_canonical(uuid,uuid[]) TO innovatech_api;

CREATE FUNCTION public.health_production_refresh(lab uuid, unit uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.health_production_facts(laboratory_id,id)
   SELECT lab,id FROM public.production_units WHERE laboratory_id=lab AND id=unit ON CONFLICT DO NOTHING;
 -- Serializar ANTES de leer: dos cambios de la misma UP no publican una suma
 -- calculada antes del commit del otro. UP diferentes no comparten esta fila.
 PERFORM 1 FROM public.health_production_facts WHERE laboratory_id=lab AND id=unit FOR UPDATE;
 UPDATE public.health_production_facts f SET den=coalesce(x.den,0),tecnico=coalesce(x.tecnico,0),participacion=coalesce(x.participacion,0),
   inicio=coalesce(x.inicio,0),salidas_sin_tecnico=coalesce(x.salidas_sin_tecnico,0),salidas_sin_participacion=coalesce(x.salidas_sin_participacion,0)
 FROM (SELECT c.* FROM (SELECT unit AS id) u LEFT JOIN public.health_production_canonical(lab,ARRAY[unit]) c USING(id)) x
 WHERE f.laboratory_id=lab AND f.id=unit;
END $$;
REVOKE ALL ON FUNCTION public.health_production_refresh(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION public.health_production_changed() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE old_unit uuid; new_unit uuid;
BEGIN
 IF TG_OP='TRUNCATE' THEN
   -- Tras TRUNCATE la proyección previa pierde su prueba de validez. La lectura
   -- recurre a la historia hasta una reconstrucción explícita del propietario.
   DELETE FROM public.health_production_state; RETURN NULL;
 END IF;
 IF TG_OP IN ('UPDATE','DELETE') THEN
   IF TG_TABLE_NAME='production_unit_events' THEN old_unit:=OLD.unit_id;
   ELSE SELECT unit_id INTO old_unit FROM public.production_unit_events WHERE laboratory_id=OLD.laboratory_id AND id=OLD.source_event_id; END IF;
 END IF;
 IF TG_OP IN ('UPDATE','INSERT') THEN
   IF TG_TABLE_NAME='production_unit_events' THEN new_unit:=NEW.unit_id;
   ELSE SELECT unit_id INTO new_unit FROM public.production_unit_events WHERE laboratory_id=NEW.laboratory_id AND id=NEW.source_event_id; END IF;
 END IF;
 IF old_unit IS NOT NULL THEN PERFORM public.health_production_refresh(OLD.laboratory_id,old_unit); END IF;
 IF new_unit IS NOT NULL AND (TG_OP='INSERT' OR new_unit IS DISTINCT FROM old_unit OR NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id) THEN
   PERFORM public.health_production_refresh(NEW.laboratory_id,new_unit);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_production_changed() FROM PUBLIC;
CREATE TRIGGER health_production_changed AFTER INSERT OR UPDATE OR DELETE ON public.production_unit_events
 FOR EACH ROW EXECUTE FUNCTION public.health_production_changed();
CREATE TRIGGER health_production_changed AFTER INSERT OR UPDATE OF source_event_id,laboratory_id OR DELETE ON public.piecework_participations
 FOR EACH ROW EXECUTE FUNCTION public.health_production_changed();
CREATE TRIGGER health_production_truncated AFTER TRUNCATE ON public.production_unit_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_production_changed();
CREATE TRIGGER health_production_truncated AFTER TRUNCATE ON public.piecework_participations
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_production_changed();
ALTER TABLE public.production_unit_events ENABLE ALWAYS TRIGGER health_production_changed;
ALTER TABLE public.piecework_participations ENABLE ALWAYS TRIGGER health_production_changed;
ALTER TABLE public.production_unit_events ENABLE ALWAYS TRIGGER health_production_truncated;
ALTER TABLE public.piecework_participations ENABLE ALWAYS TRIGGER health_production_truncated;

-- La huella cambia si se alteran/desactivan/restauran los productores o la
-- definición del cálculo. ANALYZE no invalida los hechos; los OID protegen una
-- restauración o sustitución de tablas. Una huella ausente nunca prueba validez.
CREATE FUNCTION public.health_production_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c
   WHERE c.oid IN ('public.production_unit_events'::regclass,'public.piecework_participations'::regclass,
     'public.health_production_facts'::regclass,'public.health_production_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid FROM pg_trigger g
   WHERE g.tgrelid IN ('public.production_unit_events'::regclass,'public.piecework_participations'::regclass)
     AND g.tgname IN ('health_production_changed','health_production_truncated')),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_production_canonical(uuid,uuid[])'::regprocedure,'public.health_production_refresh(uuid,uuid)'::regprocedure,
    'public.health_production_changed()'::regprocedure,'public.origen_sin_destajo(jsonb)'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=4 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM t)
   AND (SELECT count(*)=4 AND bool_and(tgenabled='A' AND tgfoid='public.health_production_changed()'::regprocedure) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)) END
$$;
REVOKE ALL ON FUNCTION public.health_production_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_production_fingerprint() TO innovatech_api;
CREATE FUNCTION public.health_production_valid(lab uuid) RETURNS boolean
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT s.fingerprint=public.health_production_fingerprint()
   FROM public.health_production_state s WHERE s.laboratory_id=lab AND s.id='salidas'),false)
$$;
REVOKE ALL ON FUNCTION public.health_production_valid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_production_valid(uuid) TO innovatech_api;

-- Solo propietario, con escritores detenidos o esperando estos bloqueos. No es
-- una tarea programada ni se concede su ejecución al runtime.
CREATE FUNCTION public.health_production_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.production_unit_events,public.piecework_participations IN SHARE MODE;
 signature:=public.health_production_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Salud incompletos'; END IF;
 DELETE FROM public.health_production_facts;
 INSERT INTO public.health_production_facts(laboratory_id,id,den,tecnico,participacion,inicio,salidas_sin_tecnico,salidas_sin_participacion)
   SELECT l.id,c.* FROM public.laboratory_context l CROSS JOIN LATERAL public.health_production_canonical(l.id,NULL) c;
 INSERT INTO public.health_production_state(laboratory_id,id,fingerprint)
   SELECT id,'salidas',signature FROM public.laboratory_context
 ON CONFLICT(laboratory_id,id) DO UPDATE SET fingerprint=excluded.fingerprint;
END $$;
REVOKE ALL ON FUNCTION public.health_production_rebuild() FROM PUBLIC;

-- Una instalación sin ejemplos aún no tiene laboratory_context. Registrar su
-- huella al crearlo es válido: todavía no existen eventos de ese laboratorio.
CREATE FUNCTION public.health_production_initial() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.health_production_state(laboratory_id,id,fingerprint)
   VALUES(NEW.id,'salidas',public.health_production_fingerprint()); RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_production_initial() FROM PUBLIC;
CREATE TRIGGER health_production_initial AFTER INSERT ON public.laboratory_context FOR EACH ROW EXECUTE FUNCTION public.health_production_initial();
ALTER TABLE public.laboratory_context ENABLE ALWAYS TRIGGER health_production_initial;

-- Las proyecciones y su generación también invalidan la reutilización en memoria.
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['health_production_facts','health_production_state'] LOOP
   EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
   EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
END $$;
SELECT public.health_production_rebuild();
