-- 023: calidad sobre la unidad de producción (Producción → Inspección, No conformidades, Retrabajos;
-- Configuración → Calidad y checklist). Los criterios del checklist son configuración del laboratorio, versionada;
-- la semilla carga marcadores genéricos (no hay criterios clínicos confirmados, AGENTS.md:15).
-- Ciclo: cada inspección es un intento append-only; la decisión vigente es el último intento. Rechazar registra
-- una no conformidad (NC) y deja la UP rechazada; un retrabajo la devuelve a una estación y, al completarse, la UP
-- vuelve a pasar por Calidad. Salir de Calidad exige un intento aprobado posterior a su última entrada.

CREATE TABLE public.quality_checklists (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 line_id uuid, current_version integer NOT NULL DEFAULT 1 CHECK(current_version>0), active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,line_id) REFERENCES public.production_lines(laboratory_id,id)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.quality_checklists FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();
-- items: [{id, label, type: check|text, required: bool}] validado por la aplicación; versión inmutable.
CREATE TABLE public.quality_checklist_versions (
 laboratory_id uuid NOT NULL, checklist_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items) BETWEEN 1 AND 50),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,checklist_id,version),
 FOREIGN KEY(laboratory_id,checklist_id) REFERENCES public.quality_checklists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER immutable_checklist_version BEFORE UPDATE OR DELETE ON public.quality_checklist_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
ALTER TABLE public.quality_checklists ADD FOREIGN KEY(laboratory_id,id,current_version)
 REFERENCES public.quality_checklist_versions(laboratory_id,checklist_id,version) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.quality_inspections (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, attempt integer NOT NULL CHECK(attempt>0),
 checklist_id uuid NOT NULL, checklist_version integer NOT NULL,
 results jsonb NOT NULL CHECK(jsonb_typeof(results)='array'),
 extra_items jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(extra_items)='array'),
 outcome text NOT NULL CHECK(outcome IN ('aprobada','rechazada')),
 notes text CHECK(notes IS NULL OR length(notes)<=4000),
 materials_complete boolean, materials_justification text CHECK(materials_justification IS NULL OR length(btrim(materials_justification)) BETWEEN 1 AND 500),
 inspector_id uuid NOT NULL, operation_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,unit_id,attempt),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,checklist_id,checklist_version) REFERENCES public.quality_checklist_versions(laboratory_id,checklist_id,version),
 FOREIGN KEY(laboratory_id,inspector_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_inspection BEFORE UPDATE OR DELETE ON public.quality_inspections FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE TABLE public.nonconformities (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 nc_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 unit_id uuid NOT NULL, order_id uuid NOT NULL, inspection_id uuid,
 severity text NOT NULL CHECK(severity IN ('menor','mayor','critica')),
 category_code text CHECK(category_code IS NULL OR category_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 4000),
 station_id uuid NOT NULL, detected_by uuid NOT NULL,
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','en_revision','cerrada')),
 resolution text CHECK(resolution IS NULL OR length(btrim(resolution)) BETWEEN 1 AND 4000),
 closed_by uuid, closed_at timestamptz, operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='cerrada')=(closed_at IS NOT NULL AND closed_by IS NOT NULL AND resolution IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,inspection_id) REFERENCES public.quality_inspections(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,detected_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,closed_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX nonconformities_unit ON public.nonconformities(laboratory_id,unit_id);
CREATE FUNCTION public.nc_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='NC-'||to_char(NEW.created_at AT TIME ZONE 'UTC','YYYY')||'-'||lpad(NEW.nc_number::text,greatest(3,length(NEW.nc_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.nc_code() FROM PUBLIC;
CREATE TRIGGER nc_code BEFORE INSERT ON public.nonconformities FOR EACH ROW EXECUTE FUNCTION public.nc_code();
CREATE FUNCTION public.guard_nonconformity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.nc_number,NEW.code,NEW.unit_id,NEW.order_id,NEW.inspection_id,NEW.severity,NEW.description,NEW.station_id,NEW.detected_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.nc_number,OLD.code,OLD.unit_id,OLD.order_id,OLD.inspection_id,OLD.severity,OLD.description,OLD.station_id,OLD.detected_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='cerrada'
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierta' AND NEW.status IN ('en_revision','cerrada')) OR (OLD.status='en_revision' AND NEW.status IN ('abierta','cerrada')))
 THEN RAISE EXCEPTION 'nonconformity transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_nonconformity() FROM PUBLIC;
CREATE TRIGGER guard_nonconformity BEFORE UPDATE ON public.nonconformities FOR EACH ROW EXECUTE FUNCTION public.guard_nonconformity();

CREATE TABLE public.reworks (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 rework_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 unit_id uuid NOT NULL, order_id uuid NOT NULL, nonconformity_id uuid,
 origin text NOT NULL CHECK(origin IN ('no-conformidad','inspeccion','solicitud-clinica','regreso-tablero')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
 station_id uuid NOT NULL, assigned_staff_id uuid,
 status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_proceso','completado')),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 started_at timestamptz, completed_at timestamptz, completed_by uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='completado')=(completed_at IS NOT NULL)), CHECK(status='pendiente' OR started_at IS NOT NULL),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,nonconformity_id) REFERENCES public.nonconformities(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,assigned_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,completed_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX reworks_unit ON public.reworks(laboratory_id,unit_id);
CREATE FUNCTION public.rework_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='RT-'||to_char(NEW.created_at AT TIME ZONE 'UTC','YYYY')||'-'||lpad(NEW.rework_number::text,greatest(3,length(NEW.rework_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.rework_code() FROM PUBLIC;
CREATE TRIGGER rework_code BEFORE INSERT ON public.reworks FOR EACH ROW EXECUTE FUNCTION public.rework_code();
CREATE FUNCTION public.guard_rework() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.rework_number,NEW.code,NEW.unit_id,NEW.order_id,NEW.nonconformity_id,NEW.origin,NEW.reason,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.rework_number,OLD.code,OLD.unit_id,OLD.order_id,OLD.nonconformity_id,OLD.origin,OLD.reason,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='completado'
  OR NOT (NEW.status=OLD.status OR (OLD.status='pendiente' AND NEW.status IN ('en_proceso','completado')) OR (OLD.status='en_proceso' AND NEW.status='completado'))
 THEN RAISE EXCEPTION 'rework transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_rework() FROM PUBLIC;
CREATE TRIGGER guard_rework BEFORE UPDATE ON public.reworks FOR EACH ROW EXECUTE FUNCTION public.guard_rework();

INSERT INTO public.commands(name) VALUES ('inspeccionarUnidad'),('registrarNoConformidad'),('cambiarEstadoNoConformidad'),
 ('crearRetrabajo'),('cambiarEstadoRetrabajo'),('guardarChecklist');

GRANT SELECT,INSERT ON public.quality_checklists,public.quality_checklist_versions,public.quality_inspections,
 public.nonconformities,public.reworks TO innovatech_api;
GRANT UPDATE(name,line_id,current_version,active,revision) ON public.quality_checklists TO innovatech_api;
GRANT UPDATE(status,resolution,closed_by,closed_at,revision) ON public.nonconformities TO innovatech_api;
GRANT UPDATE(station_id,assigned_staff_id,status,started_at,completed_at,completed_by,revision) ON public.reworks TO innovatech_api;
