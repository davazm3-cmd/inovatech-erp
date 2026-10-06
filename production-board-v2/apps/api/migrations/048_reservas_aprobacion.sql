-- 048 · Reservas al aprobar, cancelación de órdenes y faltantes por existencia insuficiente (decisiones de David del
-- 2026-10-04: D1, D2 (a) y (b) y D3; docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md y docs/ERP-PENDIENTES.md §11.16).
--  · D1: en el perfil ERP la reserva nace al aprobar la orden. El consumidor de reservas valida y publica el evento de una
--    orden aún sin aprobar sin reservar; la aprobación reserva la demanda vigente de cada trabajo (src/dominio/reservas.js).
--    La reserva sigue ligada al evento orden_enviada del que sale su demanda: no hay esquema nuevo para D1.
--  · D2 (a): Coordinación cancela una orden (ordenes.cancelar). La cancelación libera sus reservas con acción registrada, deja
--    por resolver el material entregado (causa «cancelacion») y avisa a Almacén en el momento. Nada se libera solo. En esta
--    fase solo se cancela una orden sin unidades de producción ni entregas: cancelar una en producción exige cerrar sus
--    unidades, y eso aún no existe.
--  · D2 (b): el plazo de días sin avance vive en Configuración (inventario.reservas); no requiere esquema.
--  · D3: una reserva protegida pasa a «faltante» cuando la existencia utilizable ya no la cubre (acción «degradada»).

-- 1. Cancelación de la orden: quién, cuándo, por qué y con qué operación. Una orden cancelada ya no cambia.
ALTER TABLE public.order_admin
 ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancelled_by uuid, ADD COLUMN cancel_reason text, ADD COLUMN cancel_operation_id uuid,
 ADD CONSTRAINT order_admin_cancelacion CHECK((cancelled_at IS NULL)=(cancelled_by IS NULL) AND (cancelled_at IS NULL)=(cancel_reason IS NULL)
  AND (cancelled_at IS NULL)=(cancel_operation_id IS NULL) AND (cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 1000)),
 ADD CONSTRAINT order_admin_cancelacion_sin_entrega CHECK(cancelled_at IS NULL OR delivered_at IS NULL),
 ADD CONSTRAINT order_admin_cancelacion_operacion FOREIGN KEY(laboratory_id,cancelled_by,cancel_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);

CREATE OR REPLACE FUNCTION public.guard_order_admin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.order_id,NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id,OLD.folio_number,OLD.folio)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  -- El importe congelado y la aprobación no cambian una vez fijados.
  OR (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by,NEW.amount,NEW.amount_source,NEW.price_list_id,NEW.discount_pct)
      IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by,OLD.amount,OLD.amount_source,OLD.price_list_id,OLD.discount_pct))
  OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
  OR (OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme')
  -- D2 (a): una orden cancelada ya no cambia; cancelar solo fija la cancelación (nada más cambia en esa misma escritura).
  OR OLD.cancelled_at IS NOT NULL
  OR (NEW.cancelled_at IS NOT NULL AND ROW(NEW.priority,NEW.site_id,NEW.committed_due_date,NEW.review_status,NEW.incorporation_status,NEW.amount,
      NEW.amount_source,NEW.price_list_id,NEW.discount_pct,NEW.approved_at,NEW.approved_by,NEW.delivered_at)
      IS DISTINCT FROM ROW(OLD.priority,OLD.site_id,OLD.committed_due_date,OLD.review_status,OLD.incorporation_status,OLD.amount,
      OLD.amount_source,OLD.price_list_id,OLD.discount_pct,OLD.approved_at,OLD.approved_by,OLD.delivered_at))
 THEN RAISE EXCEPTION 'order administration transition not allowed'; END IF;
 -- Solo se cancela una orden sin unidades de producción (en esta fase).
 IF NEW.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id) THEN
  RAISE EXCEPTION 'an order with production units cannot be cancelled';
 END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_admin() FROM PUBLIC;

-- Una orden cancelada no se incorpora: ninguna unidad de producción nueva para ella.
CREATE FUNCTION public.guard_production_unit_cancelled_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_admin oa WHERE oa.laboratory_id=NEW.laboratory_id AND oa.order_id=NEW.order_id AND oa.cancelled_at IS NOT NULL) THEN
  RAISE EXCEPTION 'cancelled order cannot be incorporated';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_production_unit_cancelled_order() FROM PUBLIC;
CREATE TRIGGER guard_production_unit_cancelled_order BEFORE INSERT ON public.production_units FOR EACH ROW
 EXECUTE FUNCTION public.guard_production_unit_cancelled_order();

-- 2. Material entregado de una orden cancelada: pasa a «por resolver» con su propia causa (no es un retiro de trabajo).
ALTER TABLE public.inventory_custody_entries DROP CONSTRAINT inventory_custody_entries_cause_check,
 ADD CONSTRAINT inventory_custody_entries_cause_check CHECK(cause IS NULL OR cause IN ('correccion','retiro','cancelacion'));

-- 3. D3: acción «degradada» (reservada → faltante) cuando la existencia utilizable ya no cubre lo protegido; motivo obligatorio.
ALTER TABLE public.inventory_reservation_actions DROP CONSTRAINT inventory_reservation_actions_action_check,
 ADD CONSTRAINT inventory_reservation_actions_action_check CHECK(action IN ('cancelada','protegida','degradada')),
 ADD CONSTRAINT inventory_reservation_actions_degradada CHECK(action<>'degradada' OR (previous_status='reservada' AND reason IS NOT NULL));

-- 4. Permiso, comandos y privilegios del runtime.
INSERT INTO public.permissions(code) VALUES ('ordenes.cancelar');
INSERT INTO public.commands(name) VALUES ('cancelarOrden'),('evaluarOrdenesSinAvance'),('revisarReservas');
GRANT UPDATE(cancelled_at,cancelled_by,cancel_reason,cancel_operation_id) ON public.order_admin TO innovatech_api;
CREATE INDEX order_admin_canceladas ON public.order_admin(laboratory_id,cancelled_at) WHERE cancelled_at IS NOT NULL;
