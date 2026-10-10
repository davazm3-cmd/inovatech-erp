-- Salud recorre todas las salidas: incorporar esta expresión al plan evita una
-- llamada por evento. Misma regla y precedencia de 062, SECURITY INVOKER y ACL
-- conservados por CREATE OR REPLACE. Operadores calificados: no depende del
-- search_path del llamador ni admite suplantación de operadores.
CREATE OR REPLACE FUNCTION public.origen_sin_destajo(data jsonb) RETURNS text
 LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT CASE WHEN data OPERATOR(pg_catalog.->>) 'origen' IN ('adelanto','correccion_ubicacion')
   THEN data OPERATOR(pg_catalog.->>) 'origen'
   WHEN data OPERATOR(pg_catalog.?) 'omitidos' THEN 'adelanto' END
$$;
