-- Cortes temporales de listas: proyecciones autorizadas, nunca fuente de datos de negocio.
-- Cada consulta pertenece al actor y laboratorio, expira y se invalida si cambia su autorización.
CREATE TABLE public.read_queries (
 laboratory_id uuid NOT NULL,
 id uuid NOT NULL,
 actor_id uuid NOT NULL,
 resource text NOT NULL,
 authorization_hash text NOT NULL,
 filters jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 expires_at timestamptz NOT NULL,
 summary jsonb NOT NULL,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 CHECK(expires_at>created_at)
);
CREATE INDEX read_queries_actor ON public.read_queries(laboratory_id,actor_id,resource,created_at DESC);
CREATE INDEX read_queries_expiry ON public.read_queries(expires_at);
CREATE TABLE public.read_query_items (
 laboratory_id uuid NOT NULL,
 query_id uuid NOT NULL,
 position bigint NOT NULL CHECK(position>0),
 payload jsonb NOT NULL,
 PRIMARY KEY(laboratory_id,query_id,position),
 FOREIGN KEY(laboratory_id,query_id) REFERENCES public.read_queries(laboratory_id,id) ON DELETE CASCADE
);
INSERT INTO public.commands(name) VALUES ('consultarOrdenes');
GRANT SELECT,INSERT,DELETE ON public.read_queries,public.read_query_items TO innovatech_api;
