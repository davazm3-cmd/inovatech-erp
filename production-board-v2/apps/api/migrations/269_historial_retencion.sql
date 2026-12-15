-- 269 · Historial: retención de sus marcas (revisor-seguridad del pase a main del 2026-12-10; David 2026-12-12: «termina
-- el sprint»). history_changes (100) y history_change_days (264) solo admitían altas y crecían sin límite (2,6 M filas en la
-- copia anual, sobre todo del reanclaje). Una marca solo le sirve a quien compara contra una instantánea que no la ve:
-- historial-por-dias.js (marcas posteriores a su base) y la caché de Historial (salud-cache.js: la última marca de esta
-- instancia y las tardías de su instantánea). Todos filtran por la instancia actual del servidor. Por eso sobra:
--   · toda marca de una instancia anterior (pg_postmaster_start_time distinto);
--   · de esta instancia, la de una transacción anterior al xmin de la instantánea actual: ya terminó y su resultado lo ve
--     cualquier instantánea tomada desde ahora.
-- Una instantánea más vieja que la retención (una base de días o una entrada de caché) sí podría necesitarlas. Para ella,
-- cada tanda de retención deja su propia marca, como un TRUNCATE de una fuente: es la última marca de la instancia (la clave
-- de la caché cambia y se recalcula) y su día es -infinity (la base de días se vuelve a leer completa una vez). Así nada
-- se reutiliza con marcas borradas; el costo es un recálculo por tanda.
-- La guarda de solo altas deja borrar solo dentro de history_change_purge (su transacción se anota en
-- innovatech.history_purge); el runtime sigue sin DELETE sobre las dos tablas, y el TRUNCATE y el UPDATE siguen prohibidos.
-- La huella de Historial incluye la definición de la guarda: los certificados válidos se renuevan con el patrón de la 265.

DO $$
BEGIN
 PERFORM set_config('innovatech.m269_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m269_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m269_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m269_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m269_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m269_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

CREATE OR REPLACE FUNCTION public.history_changes_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 -- Solo la retención (history_change_purge, en su propia transacción) borra marcas.
 IF TG_OP='DELETE' AND current_setting('innovatech.history_purge',true)=pg_current_xact_id()::text THEN RETURN NULL; END IF;
 RAISE EXCEPTION 'Las marcas de Historial solo admiten altas';
END $$;
REVOKE ALL ON FUNCTION public.history_changes_immutable() FROM PUBLIC;

-- Una tanda: si hay al menos p_minimo marcas (el umbral lo fija quien llama: la API pide 50 000; la base solo acota el lote) que sobran (en cualquiera de las dos tablas), borra hasta p_lote de cada una y
-- deja la marca de la tanda. Devuelve cuántas filas borró (0: no había suficientes). Quien la llama repite mientras borre
-- p_lote de alguna tabla; cada tanda es una transacción corta.
CREATE FUNCTION public.history_change_purge(p_minimo integer,p_lote integer) RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.laboratorio_sesion(); instancia timestamptz:=pg_postmaster_start_time();
 horizonte xid8:=pg_snapshot_xmin(pg_current_snapshot()); n integer; borradas integer:=0;
BEGIN
 IF lab IS NULL THEN RAISE EXCEPTION 'Retención de Historial sin laboratorio de sesión'; END IF;
 IF p_minimo IS NULL OR p_minimo<1 OR p_lote IS NULL OR p_lote<1 OR p_lote>100000 THEN
   RAISE EXCEPTION 'Parámetros de retención de Historial inválidos';
 END IF;
 -- Las que sobran, por rangos de la clave primaria (laboratorio, instancia, transacción): instancias anteriores, posteriores
 -- (reloj movido) y, de esta instancia, las transacciones anteriores al horizonte. Así el conteo y la selección de cada tanda
 -- recorren el índice y no la tabla completa (statement_timeout de 10 s del runtime).
 IF (SELECT count(*) FROM (
       (SELECT 1 FROM public.history_changes WHERE laboratory_id=lab AND instance_started<instancia LIMIT p_minimo)
       UNION ALL (SELECT 1 FROM public.history_changes WHERE laboratory_id=lab AND instance_started>instancia LIMIT p_minimo)
       UNION ALL (SELECT 1 FROM public.history_changes WHERE laboratory_id=lab AND instance_started=instancia AND transaction_id<horizonte LIMIT p_minimo)
     ) x)<p_minimo
   AND (SELECT count(*) FROM (
       (SELECT 1 FROM public.history_change_days WHERE laboratory_id=lab AND instance_started<instancia LIMIT p_minimo)
       UNION ALL (SELECT 1 FROM public.history_change_days WHERE laboratory_id=lab AND instance_started>instancia LIMIT p_minimo)
       UNION ALL (SELECT 1 FROM public.history_change_days WHERE laboratory_id=lab AND instance_started=instancia AND transaction_id<horizonte LIMIT p_minimo)
     ) x)<p_minimo THEN
   RETURN 0;
 END IF;
 PERFORM set_config('innovatech.history_purge',pg_current_xact_id()::text,true);
 DELETE FROM public.history_change_days WHERE ctid=ANY(ARRAY(SELECT ctid FROM (
     (SELECT ctid FROM public.history_change_days WHERE laboratory_id=lab AND instance_started<instancia LIMIT p_lote)
     UNION ALL (SELECT ctid FROM public.history_change_days WHERE laboratory_id=lab AND instance_started>instancia LIMIT p_lote)
     UNION ALL (SELECT ctid FROM public.history_change_days WHERE laboratory_id=lab AND instance_started=instancia AND transaction_id<horizonte LIMIT p_lote)
   ) x LIMIT p_lote));
 GET DIAGNOSTICS n=ROW_COUNT; borradas:=n;
 DELETE FROM public.history_changes WHERE ctid=ANY(ARRAY(SELECT ctid FROM (
     (SELECT ctid FROM public.history_changes WHERE laboratory_id=lab AND instance_started<instancia LIMIT p_lote)
     UNION ALL (SELECT ctid FROM public.history_changes WHERE laboratory_id=lab AND instance_started>instancia LIMIT p_lote)
     UNION ALL (SELECT ctid FROM public.history_changes WHERE laboratory_id=lab AND instance_started=instancia AND transaction_id<horizonte LIMIT p_lote)
   ) x LIMIT p_lote));
 GET DIAGNOSTICS n=ROW_COUNT; borradas:=borradas+n;
 PERFORM set_config('innovatech.history_purge','',true);
 -- La marca de la tanda (como el TRUNCATE de una fuente en history_record_change).
 INSERT INTO public.history_changes(laboratory_id,instance_started,transaction_id)
   VALUES(lab,instancia,pg_current_xact_id()) ON CONFLICT DO NOTHING;
 INSERT INTO public.history_change_days(laboratory_id,instance_started,transaction_id,since)
   VALUES(lab,instancia,pg_current_xact_id(),'-infinity') ON CONFLICT DO NOTHING;
 RETURN borradas;
END $$;
REVOKE ALL ON FUNCTION public.history_change_purge(integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.history_change_purge(integer,integer) TO innovatech_api;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m269_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m269_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m269_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m269_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m269_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m269_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m269_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m269_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m269_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m269_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m269_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m269_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 269 quedó inválido tras renovarlo';
 END IF;
END $$;

