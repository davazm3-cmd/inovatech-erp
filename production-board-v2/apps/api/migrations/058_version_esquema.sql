-- 058: versión del esquema visible para la API (H-29, OPE-04).
-- La API se niega a arrancar si la base no tiene exactamente las migraciones que trae su código (ni menos: falta
-- `npm run migrar`; ni más: código anterior sobre un esquema nuevo). El runtime no puede leer schema_migrations
-- (001: ni metadatos de migración ni tablas ajenas); esta función le entrega solo el nombre y la huella de cada migración
-- aplicada, en orden, y nada más.
CREATE FUNCTION public.schema_migrations_applied() RETURNS TABLE(name text,sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT m.name,m.sha256 FROM public.schema_migrations m ORDER BY m.name
$$;
REVOKE ALL ON FUNCTION public.schema_migrations_applied() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schema_migrations_applied() TO innovatech_api;
