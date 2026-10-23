-- 196 · Conectores mayores del removible, por arcada (decisión 10 de David, 2026-10-21; DEC-CAP-103, R-72, R-79).
-- Catálogo que da de alta el laboratorio y que nace vacío: ningún conector viene de fábrica. Cada conector declara su
-- arcada (no cambia después, para no mover los avisos V-160 y V-358 de las órdenes ya capturadas); el nombre y la
-- baja sí cambian. La línea de Removible lo elige con major_connector_id; no es obligatorio hasta que ORD-01 lo diga.
CREATE TABLE public.removable_major_connectors(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,
 arch text NOT NULL CHECK(arch IN('superior','inferior')),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,updated_by) REFERENCES public.users(laboratory_id,id));
CREATE UNIQUE INDEX removable_major_connectors_name ON public.removable_major_connectors(laboratory_id,arch,lower(btrim(name)));

-- La arcada, el alta y el laboratorio no cambian; tampoco se borra: se da de baja.
CREATE FUNCTION public.guard_removable_major_connector() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR (NEW.laboratory_id,NEW.id,NEW.arch,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM (OLD.laboratory_id,OLD.id,OLD.arch,OLD.created_by,OLD.created_at)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_removable_major_connector() FROM PUBLIC;
CREATE TRIGGER guard_removable_major_connector BEFORE UPDATE OR DELETE ON public.removable_major_connectors
 FOR EACH ROW EXECUTE FUNCTION public.guard_removable_major_connector();

GRANT SELECT,INSERT ON public.removable_major_connectors TO innovatech_api;
GRANT UPDATE(name,active,updated_by,updated_at) ON public.removable_major_connectors TO innovatech_api;
INSERT INTO public.commands(name) VALUES ('guardarConectorMayorRemovible') ON CONFLICT DO NOTHING;

-- La línea guarda el conector elegido; solo una línea de un concepto de Removible puede llevarlo.
ALTER TABLE public.work_lines ADD COLUMN major_connector_id uuid;
ALTER TABLE public.work_lines ADD FOREIGN KEY(laboratory_id,major_connector_id) REFERENCES public.removable_major_connectors(laboratory_id,id);

CREATE FUNCTION public.capture_check_major_connector()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.major_connector_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.catalog_items i WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.catalog_item_id AND i.category='removible') THEN RAISE EXCEPTION 'CONECTOR_NO_APLICA';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_major_connector()FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_major_connector_valid AFTER INSERT ON public.work_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_major_connector();

-- Salud (086/150): toda tabla del laboratorio registra sus cambios.
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.removable_major_connectors
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.removable_major_connectors ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.removable_major_connectors
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.removable_major_connectors ENABLE ALWAYS TRIGGER health_record_truncate;
