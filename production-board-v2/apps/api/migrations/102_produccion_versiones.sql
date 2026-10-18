-- 102 · Versión compacta del tablero de Producción, persistida una vez por generación.
-- Es una tabla de lectura DERIVADA (como read_queries): guarda el JSON compacto del tablero, comprimido con
-- deflateRaw, y no es fuente de datos de negocio. Se escribe una sola vez por generación (UNIQUE por
-- laboratorio y clave de generación) para que todos los cortes de actor de esa generación la referencien en
-- vez de recalcularla y duplicarla; el corte de cada actor (read_queries.version_id) apunta a ella.
-- NO lleva los disparadores de marcas de Salud de la 086: escribirla no es un cambio de hechos del laboratorio,
-- así que se excluye en salud-cache.js junto a read_queries y read_query_items.
CREATE TABLE public.production_board_versions (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 id uuid NOT NULL,
 generation text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 rows_total integer NOT NULL CHECK(rows_total>=0),
 bytes integer NOT NULL CHECK(bytes>=0),
 payload bytea NOT NULL,
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,generation)
);
-- El corte de cada actor referencia su versión por id. Sin clave foránea a propósito: el primer corte de una
-- generación persiste la versión dentro de su transacción y los cortes simultáneos de la misma generación la
-- referencian sin esperar a que confirme (una FK los bloquearía o los haría fallar). La limpieza borra versiones de
-- más de seis minutos que ningún corte vigente referencia; una página cuya versión ya no está en memoria ni en la
-- tabla responde CONSULTA_VENCIDA.
ALTER TABLE public.read_queries ADD COLUMN version_id uuid NULL;
CREATE INDEX read_queries_version_idx ON public.read_queries(laboratory_id,version_id) WHERE version_id IS NOT NULL;
GRANT SELECT,INSERT,DELETE ON public.production_board_versions TO innovatech_api;
