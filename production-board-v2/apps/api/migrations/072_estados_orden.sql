-- 072 · Estados de la orden: la orden que llegó a «Terminada» y el regreso a revisión (decisiones de David del 2026-10-06,
-- AUD-04 y AUD-06; auditoría técnica, hallazgos H-35 y H-37).
--  1. AUD-04: «una orden que llegó alguna vez a Terminada nunca se cancela, aunque vuelva a producción, y la base lo refuerza».
--     El estado «Terminada» es derivado (orden incorporada con todas sus unidades listas o entregadas, ESTADO_GENERAL_SQL de
--     src/dominio/ordenes.js) y deja de verse si una unidad lista regresa a producción. Aquí queda la marca de que llegó:
--     order_terminations, una fila por orden, solo de alta, que escribe la base y nunca se borra.
--      · La escribe el disparador de production_units (SECURITY DEFINER) cuando una unidad pasa a lista o entregada y con ese
--        cambio la orden queda terminada. No toca order_admin: el avance de una unidad la bloquea antes que la orden, y la
--        cancelación y la entrega bloquean la orden antes que sus unidades; escribir order_admin desde aquí los interbloquearía.
--        Dos unidades de la misma orden que quedan listas a la vez se serializan con un bloqueo consultivo por orden: la segunda
--        ve a la primera ya confirmada.
--      · La guarda de order_admin rechaza fijar cancelled_at si la orden tiene la marca (ORDEN_TERMINADA), venga de donde venga.
--      · Las órdenes de antes de la 072 que hoy están terminadas o entregadas reciben su marca a partir de su estado actual; una
--        base nueva no tiene órdenes y no inserta nada. Un regreso anterior a la 072 desde una orden terminada no se reconstruye.
--  2. AUD-06 (T19 de la SPEC): «si el laboratorio devolvió por error, Administración la regresa a revisión, con motivo». Permiso
--     propio `ordenes.administrar` (el de T17 a T19 en la SPEC). Aquí no se concede a ningún rol: de fábrica lo tiene solo
--     Administración, que recibe todos los permisos que no son protegidos ni de «Pagos y costos» (src/roles-propuestos.js). En
--     una instalación existente nadie lo tiene hasta que Administración lo asigne (Configuración › Roles y permisos). El comando
--     regresarRevisionOrden se registra para sus operaciones.
-- Privilegios del runtime: solo SELECT sobre order_terminations (la escribe el disparador).

-- 1. Marca de «llegó a Terminada» ----------------------------------------------------------------------------------------------
CREATE TABLE public.order_terminations (
 laboratory_id uuid NOT NULL, order_id uuid NOT NULL,
 terminated_at timestamptz NOT NULL,
 unit_id uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id)
);
COMMENT ON TABLE public.order_terminations IS
 'Orden que llegó alguna vez a Terminada (072, AUD-04): ya no se cancela aunque una unidad vuelva a producción. Solo de alta.';
COMMENT ON COLUMN public.order_terminations.unit_id IS 'Unidad cuyo cambio dejó la orden terminada; nula en las marcas de antes de la 072.';
CREATE TRIGGER immutable_order_termination BEFORE UPDATE OR DELETE ON public.order_terminations FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- terminated_at: el instante en que la última unidad entró a su estación de Entrega (entered_at de la más reciente).
CREATE FUNCTION public.order_termination_on_unit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('order_termination:'||NEW.laboratory_id::text||':'||NEW.order_id::text,0));
 IF EXISTS(SELECT 1 FROM public.order_terminations t WHERE t.laboratory_id=NEW.laboratory_id AND t.order_id=NEW.order_id) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.order_admin oa WHERE oa.laboratory_id=NEW.laboratory_id AND oa.order_id=NEW.order_id
     AND oa.incorporation_status='incorporada' AND oa.cancelled_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id
     AND pu.status NOT IN ('lista','entregada')) THEN
  INSERT INTO public.order_terminations(laboratory_id,order_id,terminated_at,unit_id)
  SELECT NEW.laboratory_id,NEW.order_id,max(pu.entered_at),NEW.id FROM public.production_units pu
   WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.order_termination_on_unit() FROM PUBLIC;
CREATE TRIGGER order_termination_on_unit AFTER UPDATE OF status ON public.production_units FOR EACH ROW
 WHEN (NEW.status IN ('lista','entregada') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.order_termination_on_unit();

-- La cancelación de una orden que llegó a Terminada se rechaza en la base (además de en el comando).
CREATE FUNCTION public.guard_order_terminated_cancel() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_terminations t WHERE t.laboratory_id=NEW.laboratory_id AND t.order_id=NEW.order_id) THEN
  RAISE EXCEPTION 'ORDEN_TERMINADA: una orden que llegó a terminada no se cancela, aunque haya vuelto a producción';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_terminated_cancel() FROM PUBLIC;
CREATE TRIGGER guard_order_terminated_cancel BEFORE UPDATE OF cancelled_at ON public.order_admin FOR EACH ROW
 WHEN (OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL) EXECUTE FUNCTION public.guard_order_terminated_cancel();

-- Órdenes de antes de la 072 que hoy están terminadas o entregadas (incorporadas, sin cancelar, con todas sus unidades listas o
-- entregadas).
INSERT INTO public.order_terminations(laboratory_id,order_id,terminated_at,unit_id)
SELECT oa.laboratory_id,oa.order_id,u.ultima,NULL FROM public.order_admin oa
 JOIN LATERAL (SELECT max(pu.entered_at) AS ultima,bool_and(pu.status IN ('lista','entregada')) AS todas FROM public.production_units pu
  WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id) u ON u.ultima IS NOT NULL
 WHERE oa.incorporation_status='incorporada' AND oa.cancelled_at IS NULL AND u.todas;

GRANT SELECT ON public.order_terminations TO innovatech_api;

-- 2. Regreso a revisión de una orden devuelta (T19) --------------------------------------------------------------------------
INSERT INTO public.permissions(code) VALUES ('ordenes.administrar');
INSERT INTO public.commands(name) VALUES ('regresarRevisionOrden');
