-- CA-091 / CA-100 (R-91, R-100): cuando un concepto cambia de unidad de cobro queda una marca «por revisar» sobre sus precios,
-- visible en Configuración › precios, hasta que se captura o confirma un precio de ese concepto. Sin datos de ejemplo.
CREATE TABLE public.catalog_price_reviews(
 laboratory_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),item_id uuid NOT NULL,version bigint NOT NULL CHECK(version>=1),
 from_unit text,to_unit text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),resolved_at timestamptz,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,item_id) REFERENCES public.catalog_items(laboratory_id,id),
 CHECK(from_unit IS DISTINCT FROM to_unit)
);
CREATE UNIQUE INDEX catalog_price_reviews_open ON public.catalog_price_reviews(laboratory_id,item_id) WHERE resolved_at IS NULL;
GRANT SELECT,INSERT ON public.catalog_price_reviews TO innovatech_api;
GRANT UPDATE(resolved_at) ON public.catalog_price_reviews TO innovatech_api;
-- Salud registra los cambios de toda tabla del laboratorio.
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.catalog_price_reviews
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.catalog_price_reviews ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.catalog_price_reviews
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.catalog_price_reviews ENABLE ALWAYS TRIGGER health_record_truncate;
