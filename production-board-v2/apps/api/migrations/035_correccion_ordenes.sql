-- 035: Corregir y reenviar una orden devuelta (SPEC-02 §9.5 (3) y §9.5.2 «Correcciones de trabajos»; SPEC-03 `corregirOrden`).
-- Reglas:
--  · Solo se corrige una orden devuelta («requiere_correccion»): ninguno de sus trabajos tiene UP, todos están pendientes.
--  · Corregir mantiene la identidad. El trabajo conserva su id y su posición: su contenido nuevo es otra fila de
--    work_versions (work_revision + 1) y la anterior queda intacta. La cabecera, igual (header_revision + 1).
--  · Cada corrección sube 1 la revisión de la orden (orders.revision); la de cabecera sube 0 o 1. El runtime no puede
--    hacer otra cosa con esas columnas (disparadores) ni cambiar la revisión de un trabajo que ya tiene UP.
--  · Reservas: si cambian producto o cantidad, se reemplaza la demanda congelada del trabajo:
--    - sus reservas vigentes se cancelan (con acción registrada);
--    - un evento orden_enviada nuevo (schema 2) congela la demanda corregida, y el despachador la reserva como en la
--      captura.
--    Por eso la unicidad trabajo + artículo se limita a las reservas no canceladas.

-- 1. Revisión de la orden y de la cabecera: solo avanzan, y la identidad no cambia (la propiedad comercial ya la protege 002).
CREATE FUNCTION public.guard_order_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.header_revision NOT IN (OLD.header_revision,OLD.header_revision+1)
  OR ROW(NEW.laboratory_id,NEW.id,NEW.captured_by,NEW.submitted_by,NEW.created_at,NEW.submitted_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.captured_by,OLD.submitted_by,OLD.created_at,OLD.submitted_at)
 THEN RAISE EXCEPTION 'order revision transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_revision() FROM PUBLIC;
CREATE TRIGGER guard_order_revision BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_order_revision();

-- 2. Revisión de un trabajo: avanza de uno en uno y nunca en un trabajo incorporado (con UP).
CREATE FUNCTION public.guard_work_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.work_revision IS DISTINCT FROM OLD.work_revision+1 OR NEW.position IS DISTINCT FROM OLD.position
 THEN RAISE EXCEPTION 'work revision transition not allowed'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.work_id=NEW.id)
 THEN RAISE EXCEPTION 'incorporated work content is immutable'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_work_revision() FROM PUBLIC;
CREATE TRIGGER guard_work_revision BEFORE UPDATE ON public.works FOR EACH ROW EXECUTE FUNCTION public.guard_work_revision();

-- 3. Una sola reserva VIGENTE por trabajo y artículo. Las canceladas quedan como historia.
ALTER TABLE public.stock_reservations DROP CONSTRAINT stock_reservations_laboratory_id_work_id_sku_id_key;
CREATE UNIQUE INDEX stock_reservations_work_sku_vigente ON public.stock_reservations(laboratory_id,work_id,sku_id) WHERE status<>'cancelada';

-- 4. Comando de la base (operations.command tiene FK a commands).
INSERT INTO public.commands(name) VALUES ('corregirOrden');

-- 5. Privilegios del runtime (src/privilegios/035_correccion_ordenes.js).
GRANT UPDATE(revision,header_revision) ON public.orders TO innovatech_api;
GRANT UPDATE(work_revision) ON public.works TO innovatech_api;
