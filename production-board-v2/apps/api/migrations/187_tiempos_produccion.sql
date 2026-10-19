-- Tiempos de producción por paso y por producto (Configuración → Tiempos de producción; decisión de David del 2026-10-18,
-- docs/ERP-TIEMPOS-PRODUCCION-PLAN.md).
--  · production_time_sets: un juego de tiempos por ruta (catalog_item_id NULL) o por ruta y producto (tiempos propios del
--    producto en los pasos que dependen del material). Su revisión ordena las escrituras concurrentes del juego.
--  · production_step_times: el tiempo de un paso dentro del juego, por node_code (identidad estable del nodo entre versiones,
--    la misma que usan las recetas). Mínimo y máximo con su unidad, marca «depende» y nota. Sin mínimo ni máximo y sin
--    «depende», el paso no se guarda: queda «sin dato». El cálculo usa el máximo; «día» vale una jornada (produccion.plazos).
-- Un tiempo no versiona la ruta: vale para las UP en curso. Mientras una ruta no tenga juego guardado, sus pasos conservan
-- los minutos de route_nodes.estimated_minutes; el primer guardado los reemplaza.
CREATE TABLE public.production_time_sets (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 route_id uuid NOT NULL, catalog_item_id uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by uuid, operation_id uuid, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.production_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES public.catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,updated_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CONSTRAINT production_time_sets_operacion CHECK((updated_by IS NULL)=(operation_id IS NULL))
);
CREATE UNIQUE INDEX production_time_sets_unico ON public.production_time_sets(laboratory_id,route_id,catalog_item_id) NULLS NOT DISTINCT;

CREATE TABLE public.production_step_times (
 laboratory_id uuid NOT NULL, set_id uuid NOT NULL,
 node_code text NOT NULL CHECK(node_code ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
 min_value numeric(7,2) CHECK(min_value>0 AND min_value<=100000), min_unit text CHECK(min_unit IN ('min','h','dia')),
 max_value numeric(7,2) CHECK(max_value>0 AND max_value<=100000), max_unit text CHECK(max_unit IN ('min','h','dia')),
 depends boolean NOT NULL DEFAULT false,
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 200),
 PRIMARY KEY(laboratory_id,set_id,node_code),
 FOREIGN KEY(laboratory_id,set_id) REFERENCES public.production_time_sets(laboratory_id,id) ON DELETE CASCADE,
 CONSTRAINT production_step_times_min CHECK((min_value IS NULL)=(min_unit IS NULL)),
 CONSTRAINT production_step_times_max CHECK((max_value IS NULL)=(max_unit IS NULL)),
 CONSTRAINT production_step_times_dato CHECK(min_value IS NOT NULL OR max_value IS NOT NULL OR depends)
);

INSERT INTO public.commands(name) VALUES ('guardarTiemposProduccion');

-- Salud (086/150): toda tabla del laboratorio registra sus cambios; así las cachés de estructura y tablero se invalidan
-- al cambiar un tiempo. No son fuente de Historial ni de Unidades.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['production_time_sets','production_step_times'] LOOP
   EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
   EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
END $$;

-- Privilegios del runtime (src/privilegios/187_tiempos_produccion.js).
GRANT SELECT,INSERT ON public.production_time_sets TO innovatech_api;
GRANT UPDATE(revision,updated_by,operation_id,updated_at) ON public.production_time_sets TO innovatech_api;
GRANT SELECT,INSERT,DELETE ON public.production_step_times TO innovatech_api;
