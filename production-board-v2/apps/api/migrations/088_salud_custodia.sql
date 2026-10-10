-- Conciliación de custodia: sumas reconstruibles por entrega y por consumo.
-- Se mantienen con la bitácora, en la misma transacción. La API solo lee.
CREATE TABLE public.health_custody_delivery (
 laboratory_id uuid NOT NULL,id uuid NOT NULL,por_resolver numeric NOT NULL DEFAULT 0,
 conservado numeric NOT NULL DEFAULT 0,
 consumido numeric NOT NULL DEFAULT 0,
 perdido numeric NOT NULL DEFAULT 0,
 registrada numeric NOT NULL DEFAULT 0,
 recibida numeric NOT NULL DEFAULT 0,
 faltante numeric NOT NULL DEFAULT 0,
 no_apto numeric NOT NULL DEFAULT 0,
 baja numeric NOT NULL DEFAULT 0,
 devuelto_up numeric NOT NULL DEFAULT 0,
 de_asignado numeric NOT NULL DEFAULT 0,
 de_pendiente numeric NOT NULL DEFAULT 0,
 corregido numeric NOT NULL DEFAULT 0,
 a_asignado numeric NOT NULL DEFAULT 0,
 a_pendiente numeric NOT NULL DEFAULT 0,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,id) REFERENCES public.inventory_delivery_custody(laboratory_id,delivery_movement_id) ON DELETE CASCADE
);
CREATE TABLE public.health_custody_consumption (
 laboratory_id uuid NOT NULL,id uuid NOT NULL,quantity numeric NOT NULL DEFAULT 0,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,id) REFERENCES public.inventory_consumptions(laboratory_id,id) ON DELETE CASCADE
);
CREATE TABLE public.health_custody_state (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),id text NOT NULL CHECK(id='bitacora'),
 fingerprint text NOT NULL,PRIMARY KEY(laboratory_id,id)
);
GRANT SELECT ON public.health_custody_delivery,public.health_custody_consumption,public.health_custody_state TO innovatech_api;

CREATE FUNCTION public.health_custody_delivery_canonical(lab uuid,deliveries uuid[] DEFAULT NULL)
 RETURNS TABLE(delivery_movement_id uuid,por_resolver numeric, conservado numeric, consumido numeric, perdido numeric, registrada numeric, recibida numeric, faltante numeric, no_apto numeric, baja numeric, devuelto_up numeric, de_asignado numeric, de_pendiente numeric, corregido numeric, a_asignado numeric, a_pendiente numeric)
 LANGUAGE sql STABLE PARALLEL SAFE AS $$
 SELECT delivery_movement_id,
        coalesce(sum(quantity) FILTER (WHERE kind='por_resolver'),0) AS por_resolver,coalesce(sum(quantity) FILTER (WHERE kind='conservado'),0) AS conservado,
        coalesce(sum(quantity) FILTER (WHERE kind='consumido'),0) AS consumido,coalesce(sum(quantity) FILTER (WHERE kind='perdido'),0) AS perdido,
        coalesce(sum(quantity) FILTER (WHERE kind='devolucion_registrada'),0) AS registrada,coalesce(sum(quantity) FILTER (WHERE kind='devolucion_recibida'),0) AS recibida,
        coalesce(sum(quantity) FILTER (WHERE kind='devolucion_faltante'),0) AS faltante,coalesce(sum(quantity) FILTER (WHERE kind='no_apto'),0) AS no_apto,
        coalesce(sum(quantity) FILTER (WHERE kind='baja'),0) AS baja,coalesce(sum(quantity) FILTER (WHERE kind='devuelto_up'),0) AS devuelto_up,
        coalesce(sum(quantity) FILTER (WHERE source='asignado'),0) AS de_asignado,coalesce(sum(quantity) FILTER (WHERE source='pendiente'),0) AS de_pendiente,
        -- D15 (051): el consumo corregido sale de lo consumido y vuelve a lo asignado o a por resolver.
        coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido'),0) AS corregido,
        coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido' AND target='asignado'),0) AS a_asignado,
        coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido' AND target='pendiente'),0) AS a_pendiente
      FROM public.inventory_custody_entries WHERE laboratory_id=lab AND (deliveries IS NULL OR delivery_movement_id=ANY(deliveries)) GROUP BY delivery_movement_id
$$;
REVOKE ALL ON FUNCTION public.health_custody_delivery_canonical(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_custody_delivery_canonical(uuid,uuid[]) TO innovatech_api;

CREATE FUNCTION public.health_custody_refresh(lab uuid,delivery uuid,consumption uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF delivery IS NOT NULL THEN
   INSERT INTO public.health_custody_delivery(laboratory_id,id)
     SELECT lab,delivery_movement_id FROM public.inventory_delivery_custody WHERE laboratory_id=lab AND delivery_movement_id=delivery ON CONFLICT DO NOTHING;
   PERFORM 1 FROM public.health_custody_delivery WHERE laboratory_id=lab AND id=delivery FOR UPDATE;
   UPDATE public.health_custody_delivery f SET por_resolver=coalesce(x.por_resolver,0),conservado=coalesce(x.conservado,0),consumido=coalesce(x.consumido,0),perdido=coalesce(x.perdido,0),registrada=coalesce(x.registrada,0),recibida=coalesce(x.recibida,0),faltante=coalesce(x.faltante,0),no_apto=coalesce(x.no_apto,0),baja=coalesce(x.baja,0),devuelto_up=coalesce(x.devuelto_up,0),de_asignado=coalesce(x.de_asignado,0),de_pendiente=coalesce(x.de_pendiente,0),corregido=coalesce(x.corregido,0),a_asignado=coalesce(x.a_asignado,0),a_pendiente=coalesce(x.a_pendiente,0)
   FROM (SELECT c.* FROM (SELECT delivery AS delivery_movement_id) u
     LEFT JOIN public.health_custody_delivery_canonical(lab,ARRAY[delivery]) c USING(delivery_movement_id)) x
   WHERE f.laboratory_id=lab AND f.id=delivery;
 END IF;
 IF consumption IS NOT NULL THEN
   INSERT INTO public.health_custody_consumption(laboratory_id,id)
     SELECT lab,id FROM public.inventory_consumptions WHERE laboratory_id=lab AND id=consumption ON CONFLICT DO NOTHING;
   PERFORM 1 FROM public.health_custody_consumption WHERE laboratory_id=lab AND id=consumption FOR UPDATE;
   UPDATE public.health_custody_consumption SET quantity=(SELECT coalesce(sum(quantity),0)
     FROM public.inventory_custody_entries WHERE laboratory_id=lab AND consumption_id=consumption AND kind='consumido')
   WHERE laboratory_id=lab AND id=consumption;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.health_custody_refresh(uuid,uuid,uuid) FROM PUBLIC;
CREATE FUNCTION public.health_custody_changed() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN DELETE FROM public.health_custody_state;RETURN NULL;END IF;
 IF TG_OP IN ('UPDATE','DELETE') THEN PERFORM public.health_custody_refresh(OLD.laboratory_id,OLD.delivery_movement_id,OLD.consumption_id);END IF;
 IF TG_OP='INSERT' THEN PERFORM public.health_custody_refresh(NEW.laboratory_id,NEW.delivery_movement_id,NEW.consumption_id);
 ELSIF TG_OP='UPDATE' AND (NEW.laboratory_id,NEW.delivery_movement_id,NEW.consumption_id) IS DISTINCT FROM (OLD.laboratory_id,OLD.delivery_movement_id,OLD.consumption_id) THEN
   PERFORM public.health_custody_refresh(NEW.laboratory_id,NEW.delivery_movement_id,NEW.consumption_id);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_custody_changed() FROM PUBLIC;
CREATE TRIGGER health_custody_changed AFTER INSERT OR UPDATE OR DELETE ON public.inventory_custody_entries FOR EACH ROW EXECUTE FUNCTION public.health_custody_changed();
CREATE TRIGGER health_custody_truncated AFTER TRUNCATE ON public.inventory_custody_entries FOR EACH STATEMENT EXECUTE FUNCTION public.health_custody_changed();
ALTER TABLE public.inventory_custody_entries ENABLE ALWAYS TRIGGER health_custody_changed;
ALTER TABLE public.inventory_custody_entries ENABLE ALWAYS TRIGGER health_custody_truncated;

CREATE FUNCTION public.health_custody_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c WHERE c.oid IN
   ('public.inventory_custody_entries'::regclass,'public.health_custody_delivery'::regclass,'public.health_custody_consumption'::regclass,'public.health_custody_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid FROM pg_trigger g
   WHERE g.tgrelid='public.inventory_custody_entries'::regclass AND g.tgname IN ('health_custody_changed','health_custody_truncated')),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_custody_delivery_canonical(uuid,uuid[])'::regprocedure,'public.health_custody_refresh(uuid,uuid,uuid)'::regprocedure,'public.health_custody_changed()'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=4 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM t)
   AND (SELECT count(*)=2 AND bool_and(tgenabled='A' AND tgfoid='public.health_custody_changed()'::regprocedure) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)) END
$$;
REVOKE ALL ON FUNCTION public.health_custody_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_custody_fingerprint() TO innovatech_api;
CREATE FUNCTION public.health_custody_valid(lab uuid) RETURNS boolean
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT s.fingerprint=public.health_custody_fingerprint() FROM public.health_custody_state s WHERE s.laboratory_id=lab AND s.id='bitacora'),false)
$$;
REVOKE ALL ON FUNCTION public.health_custody_valid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_custody_valid(uuid) TO innovatech_api;
CREATE FUNCTION public.health_custody_delivery_ledger(lab uuid)
 RETURNS TABLE(delivery_movement_id uuid,por_resolver numeric, conservado numeric, consumido numeric, perdido numeric, registrada numeric, recibida numeric, faltante numeric, no_apto numeric, baja numeric, devuelto_up numeric, de_asignado numeric, de_pendiente numeric, corregido numeric, a_asignado numeric, a_pendiente numeric)
 LANGUAGE sql STABLE PARALLEL SAFE AS $$
 WITH state AS MATERIALIZED (SELECT public.health_custody_valid(lab) AS valid)
 SELECT f.id,f.por_resolver,f.conservado,f.consumido,f.perdido,f.registrada,f.recibida,f.faltante,f.no_apto,f.baja,f.devuelto_up,f.de_asignado,f.de_pendiente,f.corregido,f.a_asignado,f.a_pendiente FROM public.health_custody_delivery f,state WHERE f.laboratory_id=lab AND state.valid
 UNION ALL SELECT c.* FROM public.health_custody_delivery_canonical(lab,NULL) c,state WHERE NOT state.valid
$$;
REVOKE ALL ON FUNCTION public.health_custody_delivery_ledger(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_custody_delivery_ledger(uuid) TO innovatech_api;
CREATE FUNCTION public.health_custody_consumption_ledger(lab uuid)
 RETURNS TABLE(consumption_id uuid,q numeric) LANGUAGE sql STABLE PARALLEL SAFE AS $$
 WITH state AS MATERIALIZED (SELECT public.health_custody_valid(lab) AS valid)
 SELECT f.id,f.quantity FROM public.health_custody_consumption f,state WHERE f.laboratory_id=lab AND state.valid
 UNION ALL SELECT e.consumption_id,sum(e.quantity) FROM public.inventory_custody_entries e,state
   WHERE e.laboratory_id=lab AND e.kind='consumido' AND NOT state.valid GROUP BY e.consumption_id
$$;
REVOKE ALL ON FUNCTION public.health_custody_consumption_ledger(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_custody_consumption_ledger(uuid) TO innovatech_api;

CREATE FUNCTION public.health_custody_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.inventory_custody_entries IN SHARE MODE;
 signature:=public.health_custody_fingerprint();IF signature IS NULL THEN RAISE EXCEPTION 'Productores de custodia incompletos';END IF;
 DELETE FROM public.health_custody_delivery;DELETE FROM public.health_custody_consumption;
 INSERT INTO public.health_custody_delivery(laboratory_id,id,por_resolver,conservado,consumido,perdido,registrada,recibida,faltante,no_apto,baja,devuelto_up,de_asignado,de_pendiente,corregido,a_asignado,a_pendiente)
   SELECT l.id,c.* FROM public.laboratory_context l CROSS JOIN LATERAL public.health_custody_delivery_canonical(l.id,NULL) c;
 INSERT INTO public.health_custody_consumption(laboratory_id,id,quantity)
   SELECT e.laboratory_id,e.consumption_id,sum(e.quantity) FROM public.inventory_custody_entries e
   WHERE e.kind='consumido' AND e.consumption_id IS NOT NULL GROUP BY e.laboratory_id,e.consumption_id;
 INSERT INTO public.health_custody_state(laboratory_id,id,fingerprint) SELECT id,'bitacora',signature FROM public.laboratory_context
 ON CONFLICT(laboratory_id,id) DO UPDATE SET fingerprint=excluded.fingerprint;
END $$;
REVOKE ALL ON FUNCTION public.health_custody_rebuild() FROM PUBLIC;
CREATE FUNCTION public.health_custody_initial() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.health_custody_state(laboratory_id,id,fingerprint) VALUES(NEW.id,'bitacora',public.health_custody_fingerprint());RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_custody_initial() FROM PUBLIC;
CREATE TRIGGER health_custody_initial AFTER INSERT ON public.laboratory_context FOR EACH ROW EXECUTE FUNCTION public.health_custody_initial();
ALTER TABLE public.laboratory_context ENABLE ALWAYS TRIGGER health_custody_initial;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['health_custody_delivery','health_custody_consumption','health_custody_state'] LOOP
   EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
   EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
END $$;
SELECT public.health_custody_rebuild();
