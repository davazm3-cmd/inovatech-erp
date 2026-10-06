-- 039: Agregar y retirar trabajos al corregir una orden devuelta (SPEC-03 `corregirOrden`: «lista explícita de
-- altas/correcciones/retiros de pendientes»; SPEC-03 §6 y SPEC-02 §9.5.2). Reglas:
--  · Alta: un trabajo nuevo de la misma orden, con la siguiente posición libre (las posiciones no se reutilizan), su versión 1 y
--    sin revisión. Su demanda de material se congela como en la captura.
--  · Retiro: el trabajo deja de ser vigente pero conserva su fila, sus versiones y su historia. Registra quién lo retiró,
--    cuándo, por qué y con qué operación. Sus reservas vigentes se cancelan, con su acción registrada.
--  · Límites: no se retira un trabajo con UP, un retiro no se deshace ni se corrige y la orden nunca queda sin trabajos
--    vigentes. Un trabajo retirado no se incorpora.
ALTER TABLE public.works ADD COLUMN retired_at timestamptz, ADD COLUMN retired_by uuid, ADD COLUMN retire_reason text,
 ADD COLUMN retire_operation_id uuid,
 ADD CONSTRAINT works_retiro CHECK((retired_at IS NULL)=(retired_by IS NULL) AND (retired_at IS NULL)=(retire_reason IS NULL)
  AND (retired_at IS NULL)=(retire_operation_id IS NULL)),
 ADD CONSTRAINT works_retiro_motivo CHECK(retire_reason IS NULL OR length(btrim(retire_reason)) BETWEEN 1 AND 2000),
 ADD CONSTRAINT works_retiro_operacion FOREIGN KEY(laboratory_id,retired_by,retire_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);

-- 1. Un trabajo cambia por versión nueva (035) o por retiro, nunca ambas a la vez ni con UP; el retiro no se deshace.
CREATE OR REPLACE FUNCTION public.guard_work_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.position IS DISTINCT FROM OLD.position THEN RAISE EXCEPTION 'work revision transition not allowed'; END IF;
 IF OLD.retired_at IS NOT NULL THEN RAISE EXCEPTION 'retired work is immutable'; END IF;
 IF NEW.retired_at IS NULL THEN
  IF NEW.work_revision IS DISTINCT FROM OLD.work_revision+1 THEN RAISE EXCEPTION 'work revision transition not allowed'; END IF;
 ELSIF NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN
  RAISE EXCEPTION 'work revision transition not allowed';
 END IF;
 IF EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.work_id=NEW.id)
 THEN RAISE EXCEPTION 'incorporated work content is immutable'; END IF;
 RETURN NEW;
END $$;

-- 2. La orden conserva al menos un trabajo vigente (se comprueba al confirmar la transacción).
CREATE FUNCTION public.check_order_current_work() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=NEW.order_id AND w.retired_at IS NULL)
 THEN RAISE EXCEPTION 'order requires a current work'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_order_current_work() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_order_current_work AFTER UPDATE OF retired_at ON public.works DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_order_current_work();

-- 3. Un trabajo retirado no se incorpora.
CREATE FUNCTION public.guard_unit_current_work() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id AND w.retired_at IS NOT NULL)
 THEN RAISE EXCEPTION 'retired work cannot be incorporated'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_unit_current_work() FROM PUBLIC;
CREATE TRIGGER guard_unit_current_work BEFORE INSERT ON public.production_units FOR EACH ROW EXECUTE FUNCTION public.guard_unit_current_work();

-- 4. La cobertura de un cambio de cabecera (036) es la de los trabajos VIGENTES: un retirado ni se exige ni se admite.
CREATE OR REPLACE FUNCTION public.check_header_change_coverage() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE faltan bigint; sobran bigint;
BEGIN
 SELECT count(*) INTO faltan FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=NEW.order_id AND w.retired_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM public.order_header_change_works x WHERE x.laboratory_id=w.laboratory_id AND x.change_id=NEW.id
   AND x.work_id=w.id AND x.work_revision=w.work_revision);
 SELECT count(*) INTO sobran FROM public.order_header_change_works x WHERE x.laboratory_id=NEW.laboratory_id AND x.change_id=NEW.id
  AND NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=x.laboratory_id AND w.id=x.work_id AND w.order_id=NEW.order_id AND w.retired_at IS NULL);
 IF faltan>0 OR sobran>0 THEN RAISE EXCEPTION 'header change coverage incomplete'; END IF;
 RETURN NULL;
END $$;

-- 5. Privilegios del runtime (src/privilegios/039_altas_retiros_trabajos.js).
GRANT UPDATE(retired_at,retired_by,retire_reason,retire_operation_id) ON public.works TO innovatech_api;
