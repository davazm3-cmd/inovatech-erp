-- A3 (auditoría a6d120d): rastro de las exportaciones que llevan nombres de pacientes. Por cada una: quién, cuándo, qué
-- exportación, con qué filtros y cuántas filas. Nunca copia los datos exportados. La API solo inserta y lee: el rastro no
-- se corrige ni se borra desde la aplicación.
CREATE TABLE public.patient_data_exports(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,
 actor_id uuid NOT NULL,
 export_name text NOT NULL CHECK(export_name IN('tablero_ordenes_csv')),
 filters jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(filters)='object' AND length(filters::text)<=2000),
 row_count integer NOT NULL CHECK(row_count>=0),
 request_id text CHECK(request_id IS NULL OR length(request_id) BETWEEN 1 AND 100),
 exported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX patient_data_exports_fecha ON public.patient_data_exports(laboratory_id,exported_at DESC);
CREATE INDEX patient_data_exports_actor ON public.patient_data_exports(laboratory_id,actor_id,exported_at DESC);
-- Salud reutiliza su foto solo si todas las tablas del laboratorio registran sus cambios (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.patient_data_exports
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.patient_data_exports ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.patient_data_exports
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.patient_data_exports ENABLE ALWAYS TRIGGER health_record_truncate;
GRANT SELECT,INSERT ON public.patient_data_exports TO innovatech_api;
