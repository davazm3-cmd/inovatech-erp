-- Líneas D20 reconstruibles para Salud, con su motivo de exceso vigente.
-- No se cambia la fórmula: la proyección usa inventory_material_lines (085).
-- Productores por trabajo, atómicos con sus fuentes. Sin cron ni datos de ejemplo.
CREATE TABLE public.health_material_keys (
 laboratory_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,id) REFERENCES public.works(laboratory_id,id) ON DELETE CASCADE
);
CREATE TABLE public.health_material_facts (
 laboratory_id uuid NOT NULL,work_id uuid NOT NULL,sku_id uuid NOT NULL,
 estimated numeric NOT NULL,consumed numeric NOT NULL,accepted numeric NOT NULL,accepted_effective numeric NOT NULL,
 duplicated numeric NOT NULL,pending numeric NOT NULL,excess numeric NOT NULL,open_unit boolean NOT NULL,
 motivated numeric NOT NULL,has_consumption boolean NOT NULL,
 PRIMARY KEY(laboratory_id,work_id,sku_id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id) ON DELETE CASCADE
);
CREATE TABLE public.health_material_state (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),id text NOT NULL CHECK(id='d20'),
 fingerprint text NOT NULL,PRIMARY KEY(laboratory_id,id)
);
GRANT SELECT ON public.health_material_keys,public.health_material_facts,public.health_material_state TO innovatech_api;
CREATE INDEX health_material_pending ON public.health_material_facts(laboratory_id,work_id,sku_id) WHERE pending<>0;
CREATE INDEX health_material_unmotivated ON public.health_material_facts(laboratory_id,work_id,sku_id)
 WHERE has_consumption AND NOT open_unit AND excess>motivated;
CREATE INDEX production_units_health_work ON public.production_units(laboratory_id,work_id,status);

CREATE FUNCTION public.health_material_canonical(lab uuid,work_ids uuid[] DEFAULT NULL)
 RETURNS TABLE(work_id uuid,sku_id uuid,estimated numeric,consumed numeric,accepted numeric,accepted_effective numeric,
 duplicated numeric,pending numeric,excess numeric,open_unit boolean,motivated numeric,has_consumption boolean)
 LANGUAGE sql STABLE AS $$
 WITH motivos AS (SELECT co.work_id,co.sku_id,sum(co.excess_quantity) AS motivated FROM public.inventory_consumptions co
   JOIN public.works w ON (w.laboratory_id,w.id,w.work_revision)=(co.laboratory_id,co.work_id,co.work_revision)
   WHERE co.laboratory_id=lab AND (work_ids IS NULL OR co.work_id=ANY(work_ids)) GROUP BY co.work_id,co.sku_id)
 SELECT m.*,coalesce(c.motivated,0),c.work_id IS NOT NULL FROM public.inventory_material_lines(lab,work_ids) m
 LEFT JOIN motivos c ON (c.work_id,c.sku_id)=(m.work_id,m.sku_id)
$$;
REVOKE ALL ON FUNCTION public.health_material_canonical(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_material_canonical(uuid,uuid[]) TO innovatech_api;
-- Refresco acotado a un trabajo: el oráculo por línea usa el índice de
-- correcciones del consumo. No agrupa las correcciones de todo el laboratorio
-- cada vez que alguien escribe. Reconstrucción masiva mantiene la versión bulk.
CREATE FUNCTION public.health_material_work_canonical(lab uuid,work uuid)
 RETURNS TABLE(work_id uuid,sku_id uuid,estimated numeric,consumed numeric,accepted numeric,accepted_effective numeric,
 duplicated numeric,pending numeric,excess numeric,open_unit boolean,motivated numeric,has_consumption boolean)
 LANGUAGE sql STABLE AS $$
 WITH w AS (SELECT work_revision FROM public.works WHERE laboratory_id=lab AND id=work),
 keys AS (SELECT sku_id FROM public.inventory_work_demand_current_lines WHERE laboratory_id=lab AND work_id=work AND sku_id IS NOT NULL
   UNION SELECT sku_id FROM public.inventory_consumptions WHERE laboratory_id=lab AND work_id=work
   UNION SELECT sku_id FROM public.stock_reservations WHERE laboratory_id=lab AND work_id=work
   UNION SELECT sku_id FROM public.inventory_demand_differences WHERE laboratory_id=lab AND work_id=work
   UNION SELECT n.sku_id FROM public.inventory_consumption_inutilizations n JOIN w ON w.work_revision=n.work_revision WHERE n.laboratory_id=lab AND n.work_id=work),
 motivos AS (SELECT co.sku_id,sum(co.excess_quantity) AS motivated FROM public.inventory_consumptions co
   JOIN w ON w.work_revision=co.work_revision WHERE co.laboratory_id=lab AND co.work_id=work GROUP BY co.sku_id)
 SELECT work,k.sku_id,m.*,coalesce(c.motivated,0),c.sku_id IS NOT NULL FROM keys k
 CROSS JOIN w CROSS JOIN LATERAL public.inventory_material_line(lab,work,k.sku_id) m LEFT JOIN motivos c USING(sku_id)
$$;
REVOKE ALL ON FUNCTION public.health_material_work_canonical(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_material_work_canonical(uuid,uuid) TO innovatech_api;
CREATE FUNCTION public.health_material_refresh(lab uuid,work uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.health_material_keys(laboratory_id,id) SELECT lab,id FROM public.works WHERE laboratory_id=lab AND id=work ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.health_material_keys WHERE laboratory_id=lab AND id=work FOR UPDATE;
 DELETE FROM public.health_material_facts WHERE laboratory_id=lab AND work_id=work;
 INSERT INTO public.health_material_facts SELECT lab,c.* FROM public.health_material_work_canonical(lab,work) c;
END $$;
REVOKE ALL ON FUNCTION public.health_material_refresh(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION public.health_material_changed() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE old_work uuid;new_work uuid;
BEGIN
 IF TG_OP='TRUNCATE' THEN DELETE FROM public.health_material_state;RETURN NULL;END IF;
 IF TG_OP IN ('UPDATE','DELETE') THEN
   IF TG_TABLE_NAME='inventory_capture_corrections' THEN
     SELECT work_id INTO old_work FROM public.inventory_consumptions WHERE laboratory_id=OLD.laboratory_id AND id=OLD.consumption_id;
   ELSIF TG_TABLE_NAME='works' THEN old_work:=OLD.id;
   ELSE old_work:=OLD.work_id;END IF;
 END IF;
 IF TG_OP IN ('UPDATE','INSERT') THEN
   IF TG_TABLE_NAME='inventory_capture_corrections' THEN
     SELECT work_id INTO new_work FROM public.inventory_consumptions WHERE laboratory_id=NEW.laboratory_id AND id=NEW.consumption_id;
   ELSIF TG_TABLE_NAME='works' THEN new_work:=NEW.id;
   ELSE new_work:=NEW.work_id;END IF;
 END IF;
 IF old_work IS NOT NULL THEN PERFORM public.health_material_refresh(OLD.laboratory_id,old_work);END IF;
 IF new_work IS NOT NULL AND (TG_OP='INSERT' OR new_work IS DISTINCT FROM old_work OR NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id) THEN
   PERFORM public.health_material_refresh(NEW.laboratory_id,new_work);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_material_changed() FROM PUBLIC;
-- La demanda vigente sustituye todas las líneas de un trabajo por conjuntos.
-- Recalcularlo por cada fila multiplica el costo por el número de artículos y
-- hace que una captura grande agote el plazo del runtime. Las tablas de
-- transición reúnen las claves antiguas/nuevas; cada trabajo se refresca una
-- vez por sentencia, dentro de la misma transacción y con el mismo bloqueo.
CREATE FUNCTION public.health_material_demand_changed() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w record;
BEGIN
 IF TG_OP='INSERT' THEN
   FOR w IN SELECT DISTINCT laboratory_id,work_id FROM health_material_new ORDER BY laboratory_id,work_id LOOP
     PERFORM public.health_material_refresh(w.laboratory_id,w.work_id);
   END LOOP;
 ELSIF TG_OP='DELETE' THEN
   FOR w IN SELECT DISTINCT laboratory_id,work_id FROM health_material_old ORDER BY laboratory_id,work_id LOOP
     PERFORM public.health_material_refresh(w.laboratory_id,w.work_id);
   END LOOP;
 ELSE
   FOR w IN SELECT laboratory_id,work_id FROM health_material_old UNION SELECT laboratory_id,work_id FROM health_material_new ORDER BY laboratory_id,work_id LOOP
     PERFORM public.health_material_refresh(w.laboratory_id,w.work_id);
   END LOOP;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_material_demand_changed() FROM PUBLIC;
CREATE TRIGGER health_material_demand_insert AFTER INSERT ON public.inventory_work_demand_current_lines
 REFERENCING NEW TABLE AS health_material_new FOR EACH STATEMENT EXECUTE FUNCTION public.health_material_demand_changed();
CREATE TRIGGER health_material_demand_delete AFTER DELETE ON public.inventory_work_demand_current_lines
 REFERENCING OLD TABLE AS health_material_old FOR EACH STATEMENT EXECUTE FUNCTION public.health_material_demand_changed();
CREATE TRIGGER health_material_demand_update AFTER UPDATE ON public.inventory_work_demand_current_lines
 REFERENCING OLD TABLE AS health_material_old NEW TABLE AS health_material_new FOR EACH STATEMENT EXECUTE FUNCTION public.health_material_demand_changed();
ALTER TABLE public.inventory_work_demand_current_lines ENABLE ALWAYS TRIGGER health_material_demand_insert;
ALTER TABLE public.inventory_work_demand_current_lines ENABLE ALWAYS TRIGGER health_material_demand_delete;
ALTER TABLE public.inventory_work_demand_current_lines ENABLE ALWAYS TRIGGER health_material_demand_update;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['inventory_consumptions','inventory_consumption_inutilizations','inventory_demand_differences','inventory_capture_corrections'] LOOP
   EXECUTE format('CREATE TRIGGER health_material_changed AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_material_changed()',t);
 END LOOP;
 CREATE TRIGGER health_material_changed AFTER INSERT OR UPDATE OF laboratory_id,work_id,sku_id OR DELETE ON public.stock_reservations
   FOR EACH ROW EXECUTE FUNCTION public.health_material_changed();
 CREATE TRIGGER health_material_changed AFTER INSERT OR UPDATE OF laboratory_id,id,work_revision ON public.works
   FOR EACH ROW EXECUTE FUNCTION public.health_material_changed();
 FOREACH t IN ARRAY ARRAY['inventory_work_demand_current_lines','inventory_consumptions','inventory_consumption_inutilizations','inventory_demand_differences','inventory_capture_corrections','stock_reservations','works'] LOOP
   IF t<>'inventory_work_demand_current_lines' THEN EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_material_changed',t); END IF;
   EXECUTE format('CREATE TRIGGER health_material_truncated AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_material_changed()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_material_truncated',t);
 END LOOP;
END $$;
CREATE FUNCTION public.health_material_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c WHERE c.oid IN
   ('public.inventory_work_demand_current_lines'::regclass,'public.inventory_consumptions'::regclass,'public.inventory_consumption_inutilizations'::regclass,
    'public.inventory_demand_differences'::regclass,'public.inventory_capture_corrections'::regclass,'public.stock_reservations'::regclass,'public.works'::regclass,
    'public.health_material_facts'::regclass,'public.health_material_keys'::regclass,'public.health_material_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid,g.tgname FROM pg_trigger g WHERE g.tgname IN ('health_material_changed','health_material_truncated','health_material_demand_insert','health_material_demand_delete','health_material_demand_update')
   AND g.tgrelid IN ('public.inventory_work_demand_current_lines'::regclass,'public.inventory_consumptions'::regclass,'public.inventory_consumption_inutilizations'::regclass,
    'public.inventory_demand_differences'::regclass,'public.inventory_capture_corrections'::regclass,'public.stock_reservations'::regclass,'public.works'::regclass)),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_material_canonical(uuid,uuid[])'::regprocedure,'public.health_material_refresh(uuid,uuid)'::regprocedure,
    'public.health_material_changed()'::regprocedure,'public.health_material_demand_changed()'::regprocedure,'public.inventory_material_lines(uuid,uuid[])'::regprocedure,'public.inventory_consumptions_net_bulk(uuid)'::regprocedure,
    'public.health_material_work_canonical(uuid,uuid)'::regprocedure,'public.inventory_material_line(uuid,uuid,uuid)'::regprocedure,'public.inventory_estimated_quantity(uuid,uuid,uuid)'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=10 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM t)
   AND (SELECT count(*)=16 AND bool_and(tgenabled='A' AND tgfoid=CASE WHEN tgname IN ('health_material_demand_insert','health_material_demand_delete','health_material_demand_update')
     THEN 'public.health_material_demand_changed()'::regprocedure ELSE 'public.health_material_changed()'::regprocedure END) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||pg_get_viewdef('public.inventory_consumptions_net'::regclass,true)) END
$$;
REVOKE ALL ON FUNCTION public.health_material_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_material_fingerprint() TO innovatech_api;
CREATE FUNCTION public.health_material_valid(lab uuid) RETURNS boolean
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT s.fingerprint=public.health_material_fingerprint() FROM public.health_material_state s WHERE s.laboratory_id=lab AND s.id='d20'),false)
$$;
REVOKE ALL ON FUNCTION public.health_material_valid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_material_valid(uuid) TO innovatech_api;
CREATE FUNCTION public.health_material_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.works,public.stock_reservations,public.inventory_consumptions,public.inventory_capture_corrections,
   public.inventory_consumption_inutilizations,public.inventory_demand_differences,public.inventory_work_demand_current_lines IN SHARE MODE;
 signature:=public.health_material_fingerprint();IF signature IS NULL THEN RAISE EXCEPTION 'Productores D20 incompletos';END IF;
 DELETE FROM public.health_material_facts;
 INSERT INTO public.health_material_keys SELECT laboratory_id,id FROM public.works ON CONFLICT DO NOTHING;
 INSERT INTO public.health_material_facts SELECT l.id,c.* FROM public.laboratory_context l CROSS JOIN LATERAL public.health_material_canonical(l.id,NULL) c;
 INSERT INTO public.health_material_state(laboratory_id,id,fingerprint) SELECT id,'d20',signature FROM public.laboratory_context
 ON CONFLICT(laboratory_id,id) DO UPDATE SET fingerprint=excluded.fingerprint;
END $$;
REVOKE ALL ON FUNCTION public.health_material_rebuild() FROM PUBLIC;
CREATE FUNCTION public.health_material_initial() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.health_material_state(laboratory_id,id,fingerprint) VALUES(NEW.id,'d20',public.health_material_fingerprint());RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_material_initial() FROM PUBLIC;
CREATE TRIGGER health_material_initial AFTER INSERT ON public.laboratory_context FOR EACH ROW EXECUTE FUNCTION public.health_material_initial();
ALTER TABLE public.laboratory_context ENABLE ALWAYS TRIGGER health_material_initial;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['health_material_facts','health_material_keys','health_material_state'] LOOP
   EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
   EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
END $$;
SELECT public.health_material_rebuild();
