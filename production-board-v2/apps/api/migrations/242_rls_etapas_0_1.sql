-- RLS, etapas 0 y 1 (DV-1130-04 y DV-1201-05, David, 2026-12-01). No enciende RLS en ninguna tabla.
--
-- Etapa 0: la 088 definió health_custody_fingerprint() con `NOT relrowsecurity` sobre las cuatro tablas de la bitácora de
-- custodia (la huella devolvía NULL, y Salud dejaba de dar por válida la bitácora, si alguna tenía RLS encendido). Esa regla
-- quedó superada al adoptarse RLS. Aquí se redefine la función idéntica a la de la 088, sin esa condición: la huella
-- (md5 de estructura, disparadores y definiciones) no cambia, así que health_custody_state sigue vigente. La 088 no se edita.
-- Las funciones de huella de 087, 090, 099, 100 y 101 conservan la misma condición: se redefinen al encender RLS en sus
-- tablas (etapa 2), cada una con su tanda.
CREATE OR REPLACE FUNCTION public.health_custody_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c WHERE c.oid IN
   ('public.inventory_custody_entries'::regclass,'public.health_custody_delivery'::regclass,'public.health_custody_consumption'::regclass,'public.health_custody_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid FROM pg_trigger g
   WHERE g.tgrelid='public.inventory_custody_entries'::regclass AND g.tgname IN ('health_custody_changed','health_custody_truncated')),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_custody_delivery_canonical(uuid,uuid[])'::regprocedure,'public.health_custody_refresh(uuid,uuid,uuid)'::regprocedure,'public.health_custody_changed()'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=4 AND bool_and(relkind='r') FROM t)
   AND (SELECT count(*)=2 AND bool_and(tgenabled='A' AND tgfoid='public.health_custody_changed()'::regprocedure) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)) END
$$;
REVOKE ALL ON FUNCTION public.health_custody_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_custody_fingerprint() TO innovatech_api;

-- Etapa 1: el laboratorio de la sesión. La API fija `innovatech.laboratory_id` en cada conexión del rol runtime
-- (apps/api/src/conexiones.js, dbConLaboratorio: opción -c al conectar) con el laboratorio que el servidor resolvió de laboratory_context; las
-- políticas de la etapa 2 comparan `laboratory_id = public.laboratorio_sesion()`.
-- Falla cerrado: sin variable, vacía o que no sea un UUID válido devuelve NULL, y `laboratory_id = NULL` no es verdadero para
-- ninguna fila: nunca devuelve «todos». Sin SET search_path para que se pueda expandir en línea dentro de la política; todo
-- va calificado con pg_catalog.
CREATE FUNCTION public.laboratorio_sesion() RETURNS uuid
 LANGUAGE sql STABLE PARALLEL SAFE AS $$
 SELECT CASE WHEN pg_catalog.current_setting('innovatech.laboratory_id',true) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN pg_catalog.current_setting('innovatech.laboratory_id',true)::uuid END
$$;
REVOKE ALL ON FUNCTION public.laboratorio_sesion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.laboratorio_sesion() TO innovatech_api;
