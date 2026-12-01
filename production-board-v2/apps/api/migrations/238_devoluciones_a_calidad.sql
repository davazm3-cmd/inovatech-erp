-- LOG-04 (David, 2026-11-30, DV-1130-07): todo paquete devuelto va siempre a Calidad para su revisión. Cada bulto que la
-- devolución desde ruta regresa al laboratorio abre aquí un pendiente de revisión, en la misma transacción y sin opción de
-- omitirlo. Mientras esté pendiente, o Calidad lo retenga, el envío no vuelve a rutearse ni a cargarse (David, 2026-12-01, DV-1201-01):
-- Calidad revisa con una nota y un resultado, «liberar» (vuelve a salir) o «retener» (no sale; la no conformidad se abre aparte,
-- a mano). El estado «Resguardo» sigue pendiente de David y no se modela. Aditiva: tabla nueva, sin datos.
CREATE TABLE public.logistics_return_reviews (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 package_id uuid NOT NULL, shipment_id uuid NOT NULL, dispatch_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','revisado')),
 outcome text CHECK(outcome IN('liberar','retener')),
 resolution text CHECK(resolution IS NULL OR length(btrim(resolution)) BETWEEN 1 AND 2000),
 reviewed_by uuid, reviewed_at timestamptz,
 release_note text CHECK(release_note IS NULL OR length(btrim(release_note)) BETWEEN 1 AND 2000),
 released_by uuid, released_at timestamptz,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='revisado')=(reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL AND resolution IS NOT NULL AND outcome IS NOT NULL)),
 CHECK((released_at IS NULL)=(released_by IS NULL) AND (released_at IS NULL)=(release_note IS NULL) AND (released_at IS NULL OR outcome='retener')),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,dispatch_id,package_id),
 FOREIGN KEY(laboratory_id,package_id) REFERENCES public.logistics_packages(laboratory_id,id),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dispatch_id) REFERENCES public.logistics_dispatches(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,reviewed_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,released_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_return_reviews_pendientes ON public.logistics_return_reviews(laboratory_id,created_at) WHERE status='pendiente';
CREATE INDEX logistics_return_reviews_shipment ON public.logistics_return_reviews(laboratory_id,shipment_id);

-- Se revisa una sola vez y solo un retenido se libera después, una sola vez (David, 2026-12-01; solo Calidad desde la API). Nada se
-- borra y lo demás no cambia.
CREATE FUNCTION public.guard_logistics_return_review() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.package_id,NEW.shipment_id,NEW.dispatch_id,NEW.reason,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.package_id,OLD.shipment_id,OLD.dispatch_id,OLD.reason,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'logistics return reviews are reviewed once and never edited'; END IF;
 IF OLD.status='pendiente' THEN
  IF NEW.status<>'revisado' OR NEW.released_at IS NOT NULL THEN RAISE EXCEPTION 'logistics return reviews are reviewed once and never edited'; END IF;
 ELSIF OLD.status='revisado' AND OLD.outcome='retener' AND OLD.released_at IS NULL THEN
  IF ROW(NEW.status,NEW.outcome,NEW.resolution,NEW.reviewed_by,NEW.reviewed_at) IS DISTINCT FROM ROW(OLD.status,OLD.outcome,OLD.resolution,OLD.reviewed_by,OLD.reviewed_at)
   OR NEW.released_at IS NULL THEN RAISE EXCEPTION 'a retained return review is only released, once'; END IF;
 ELSE RAISE EXCEPTION 'logistics return reviews are reviewed once and never edited'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_return_review() FROM PUBLIC;
CREATE TRIGGER guard_logistics_return_review BEFORE UPDATE ON public.logistics_return_reviews FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_return_review();

-- Salud reutiliza su foto solo si todas las tablas del laboratorio registran sus cambios (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.logistics_return_reviews
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.logistics_return_reviews ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.logistics_return_reviews
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.logistics_return_reviews ENABLE ALWAYS TRIGGER health_record_truncate;
GRANT SELECT,INSERT ON public.logistics_return_reviews TO innovatech_api;
GRANT UPDATE(status,outcome,resolution,reviewed_by,reviewed_at,release_note,released_by,released_at,revision) ON public.logistics_return_reviews TO innovatech_api;
INSERT INTO public.commands(name) VALUES ('revisarDevolucion'),('liberarDevolucionRetenida') ON CONFLICT DO NOTHING;
