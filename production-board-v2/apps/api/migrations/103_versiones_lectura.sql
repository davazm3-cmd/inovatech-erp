-- 103 · Versiones de lectura compartidas por los cortes de Órdenes (P7, opción A, sprint 4b).
-- El corte de Órdenes ya se calcula una vez por generación, filtros y faceta de economía (caché `corte_ordenes`) y se
-- comprime en bloques de 50 filas; hasta ahora cada actor volvía a insertar esos mismos bloques (0,8–1,5 MB) en
-- read_query_items. Aquí se guardan UNA vez por versión y el corte de cada actor (read_queries.version_id, columna de la
-- 102) solo los referencia. Tablas de lectura DERIVADAS, como read_queries: sin los disparadores de marcas de la 086 y
-- excluidas en salud-cache.js. La limpieza borra versiones de más de seis minutos que ningún corte vigente referencia.
CREATE TABLE public.read_versions (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 id uuid NOT NULL,
 resource text NOT NULL CHECK (resource IN ('ordenes')),
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 items_total integer NOT NULL CHECK (items_total>=0),
 PRIMARY KEY(laboratory_id,id)
);
CREATE TABLE public.read_version_items (
 laboratory_id uuid NOT NULL,
 version_id uuid NOT NULL,
 position integer NOT NULL CHECK (position>=1),
 payload jsonb NOT NULL,
 PRIMARY KEY(laboratory_id,version_id,position),
 FOREIGN KEY(laboratory_id,version_id) REFERENCES public.read_versions(laboratory_id,id) ON DELETE CASCADE
);
GRANT SELECT,INSERT,DELETE ON public.read_versions,public.read_version_items TO innovatech_api;
