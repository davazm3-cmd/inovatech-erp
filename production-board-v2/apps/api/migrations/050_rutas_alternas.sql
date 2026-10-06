-- 050 · Rutas alternas por variante del catálogo y ajuste autorizado de la ruta de un trabajo (bloque D: IMP-03 y BRE-01).
-- Decisión de David del 2026-10-05: opción (c). Quien revisa puede cambiar la ruta efectiva de un trabajo antes de
-- incorporarlo, con permiso y motivo, pero solo hacia una ruta que el laboratorio declaró como alterna de esa variante
-- (SPEC-02 §9.4, «Ajuste autorizado»: la facultad de ajustar no permite inventar compatibilidad). Mientras el laboratorio no
-- declare alternas, cada trabajo se incorpora con la ruta propuesta del catálogo, como hasta ahora.
--  · catalog_item_route_alternates: alternas declaradas por variante en Producción › Rutas › Ruteo del catálogo, con motivo,
--    quién y cuándo. Se retiran con motivo y nunca se borran. A lo sumo una alterna vigente por variante y ruta. El comando
--    valida lo que depende de otras tablas: que la variante tenga ruta propuesta, que la alterna no sea esa ruta, y que esté
--    activa y publicada.
--  · work_route_adjustments: registro inmutable de cada ajuste aplicado al incorporar. Guarda la asignación original del
--    catálogo (línea y ruta) y la efectiva (línea, ruta y versión), la alterna usada, el motivo, quién, cuándo, la operación y
--    la UP creada. Un trabajo tiene una sola UP, así que a lo sumo un ajuste.
CREATE TABLE public.catalog_item_route_alternates (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 catalog_item_id uuid NOT NULL, route_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 declared_by uuid NOT NULL, declare_operation_id uuid NOT NULL, declared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 retired_at timestamptz, retired_by uuid, retire_reason text, retire_operation_id uuid,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES public.catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.production_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,declared_by,declare_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,retired_by,retire_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CONSTRAINT catalog_item_route_alternates_retiro CHECK((retired_at IS NULL)=(retired_by IS NULL) AND (retired_at IS NULL)=(retire_reason IS NULL)
  AND (retired_at IS NULL)=(retire_operation_id IS NULL)),
 CONSTRAINT catalog_item_route_alternates_retiro_motivo CHECK(retire_reason IS NULL OR length(btrim(retire_reason)) BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX catalog_item_route_alternates_vigente ON public.catalog_item_route_alternates(laboratory_id,catalog_item_id,route_id)
 WHERE retired_at IS NULL;

-- Una alterna solo cambia una vez: al retirarse. Nada se borra.
CREATE FUNCTION public.guard_route_alternate() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF OLD.retired_at IS NOT NULL OR NEW.retired_at IS NULL
   OR ROW(NEW.laboratory_id,NEW.id,NEW.catalog_item_id,NEW.route_id,NEW.reason,NEW.declared_by,NEW.declare_operation_id,NEW.declared_at)
    IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.catalog_item_id,OLD.route_id,OLD.reason,OLD.declared_by,OLD.declare_operation_id,OLD.declared_at) THEN
  RAISE EXCEPTION 'an alternate route only changes once, when it is retired';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_route_alternate() FROM PUBLIC;
CREATE TRIGGER guard_route_alternate BEFORE UPDATE OR DELETE ON public.catalog_item_route_alternates
 FOR EACH ROW EXECUTE FUNCTION public.guard_route_alternate();

CREATE TABLE public.work_route_adjustments (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 order_id uuid NOT NULL, work_id uuid NOT NULL, unit_id uuid NOT NULL, catalog_item_id uuid NOT NULL,
 catalog_line_id uuid NOT NULL, catalog_route_id uuid NOT NULL,
 effective_line_id uuid NOT NULL, effective_route_id uuid NOT NULL, effective_route_version integer NOT NULL,
 alternate_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,work_id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES public.catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_line_id) REFERENCES public.production_lines(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_route_id) REFERENCES public.production_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,effective_line_id) REFERENCES public.production_lines(laboratory_id,id),
 FOREIGN KEY(laboratory_id,effective_route_id,effective_route_version) REFERENCES public.route_versions(laboratory_id,route_id,version),
 FOREIGN KEY(laboratory_id,alternate_id) REFERENCES public.catalog_item_route_alternates(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CONSTRAINT work_route_adjustments_cambia CHECK(effective_route_id<>catalog_route_id)
);
CREATE INDEX work_route_adjustments_order ON public.work_route_adjustments(laboratory_id,order_id);

-- Al registrarse, el ajuste coincide con la UP creada (mismo trabajo, ruta, versión y línea) y con una alterna vigente de la
-- variante hacia esa ruta. Después no cambia ni se borra.
CREATE FUNCTION public.guard_work_route_adjustment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.id=NEW.unit_id AND pu.work_id=NEW.work_id
   AND pu.route_id=NEW.effective_route_id AND pu.route_version=NEW.effective_route_version AND pu.line_id=NEW.effective_line_id) THEN
  RAISE EXCEPTION 'a route adjustment matches the production unit it created';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.catalog_item_route_alternates a WHERE a.laboratory_id=NEW.laboratory_id AND a.id=NEW.alternate_id
   AND a.catalog_item_id=NEW.catalog_item_id AND a.route_id=NEW.effective_route_id AND a.retired_at IS NULL) THEN
  RAISE EXCEPTION 'a route adjustment uses an alternate route declared for the variant';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_work_route_adjustment() FROM PUBLIC;
CREATE TRIGGER guard_work_route_adjustment BEFORE INSERT OR UPDATE OR DELETE ON public.work_route_adjustments
 FOR EACH ROW EXECUTE FUNCTION public.guard_work_route_adjustment();

INSERT INTO public.commands(name) VALUES ('declararRutaAlterna'),('retirarRutaAlterna');

-- Privilegios del runtime (src/privilegios/050_rutas_alternas.js).
GRANT SELECT,INSERT ON public.catalog_item_route_alternates,public.work_route_adjustments TO innovatech_api;
GRANT UPDATE(retired_at,retired_by,retire_reason,retire_operation_id) ON public.catalog_item_route_alternates TO innovatech_api;
