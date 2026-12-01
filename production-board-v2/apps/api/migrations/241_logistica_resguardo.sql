-- LOG-03 + LOG-04 (David, 2026-12-01, DV-1201-07): el paquete que regresa sin entregar tiene su propio estado, «Resguardo», en lugar de
-- volver a «abierta». Guarda tres datos: la causa de la devolución (el motivo que ya captura devolverEnvio), el número de intentos
-- (cuántas veces el envío salió y regresó sin entregarse; se conserva mientras el envío viva) y desde cuándo está en resguardo. Convive
-- con la revisión de Calidad (238): un envío puede estar en resguardo y en revisión a la vez. El aviso de más de 48 horas sin sábados
-- ni domingos (LOG-07, PEND-12-001) se mide sobre `resguardo_since`.
-- Transiciones nuevas: en_ruta → resguardo (devolución) y resguardo → en_ruta | cancelada; desaparece en_ruta → abierta. Un envío en
-- resguardo se comporta como uno abierto para asignar, cargar, editar o cancelar (lo mismo que hacía al volver a «abierta»).
-- Aditiva: columnas con valor por omisión y sin datos de ejemplo.
ALTER TABLE public.logistics_shipments DROP CONSTRAINT logistics_shipments_status_check;
ALTER TABLE public.logistics_shipments
 ADD CONSTRAINT logistics_shipments_status_check CHECK(status IN ('abierta','en_ruta','entregada','cancelada','resguardo')),
 ADD COLUMN return_attempts integer NOT NULL DEFAULT 0 CHECK(return_attempts>=0),
 ADD COLUMN resguardo_reason text CHECK(resguardo_reason IS NULL OR length(btrim(resguardo_reason)) BETWEEN 1 AND 500),
 ADD COLUMN resguardo_since timestamptz,
 ADD CONSTRAINT logistics_shipments_resguardo CHECK((status='resguardo')=(resguardo_since IS NOT NULL AND resguardo_reason IS NOT NULL)
   AND (status<>'resguardo' OR return_attempts>=1));
DROP INDEX public.logistics_shipments_open;
CREATE INDEX logistics_shipments_open ON public.logistics_shipments(laboratory_id,status) WHERE status IN ('abierta','en_ruta','resguardo');

-- La guarda conserva todo lo de la 201 y suma el resguardo: solo se entra desde en_ruta (con un intento más) y se sale a en_ruta
-- (carga) o a cancelada; los intentos no cambian de otra forma; la causa y la fecha de entrada no cambian mientras sigue en resguardo; y
-- ni un envío abierto ni uno en resguardo sale a ruta ni se cancela con una revisión de devolución (238) pendiente o retenida sin liberar.
CREATE OR REPLACE FUNCTION public.guard_logistics_shipment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.shipment_number,NEW.code,NEW.customer_id,NEW.destination_name,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.shipment_number,OLD.code,OLD.customer_id,OLD.destination_name,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('entregada','cancelada')
  OR NOT (NEW.status=OLD.status OR (OLD.status IN ('abierta','resguardo') AND NEW.status IN ('en_ruta','cancelada'))
          OR (OLD.status='en_ruta' AND NEW.status IN ('entregada','resguardo'))
          OR (OLD.status='abierta' AND NEW.status='entregada' AND NEW.delivery_method<>'ruta'
              AND (NEW.delivery_method<>'paqueteria' OR NEW.handed_over_at IS NOT NULL)))
  OR (NEW.return_attempts IS DISTINCT FROM OLD.return_attempts
      AND NOT (OLD.status='en_ruta' AND NEW.status='resguardo' AND NEW.return_attempts=OLD.return_attempts+1))
  OR (OLD.status='en_ruta' AND NEW.status='resguardo' AND NEW.return_attempts IS DISTINCT FROM OLD.return_attempts+1)
  OR (OLD.status='resguardo' AND NEW.status='resguardo'
      AND ROW(NEW.resguardo_since,NEW.resguardo_reason) IS DISTINCT FROM ROW(OLD.resguardo_since,OLD.resguardo_reason))
  OR (OLD.status IN ('abierta','resguardo') AND NEW.status IN ('en_ruta','cancelada')
      AND EXISTS(SELECT 1 FROM public.logistics_return_reviews r WHERE r.laboratory_id=OLD.laboratory_id AND r.shipment_id=OLD.id
                  AND (r.status='pendiente' OR (r.outcome='retener' AND r.released_at IS NULL))))
  OR (OLD.status='en_ruta' AND ROW(NEW.delivery_address,NEW.zone_code,NEW.site_id,NEW.window_date,NEW.window_start,NEW.window_end,NEW.collect_on_delivery)
      IS DISTINCT FROM ROW(OLD.delivery_address,OLD.zone_code,OLD.site_id,OLD.window_date,OLD.window_start,OLD.window_end,OLD.collect_on_delivery))
  OR (ROW(NEW.delivery_method,NEW.carrier_code,NEW.tracking_number) IS DISTINCT FROM ROW(OLD.delivery_method,OLD.carrier_code,OLD.tracking_number)
      AND NOT (OLD.status IN ('abierta','resguardo') AND OLD.handed_over_at IS NULL))
  OR (OLD.handed_over_at IS NOT NULL AND ROW(NEW.handed_over_at,NEW.handed_over_by) IS DISTINCT FROM ROW(OLD.handed_over_at,OLD.handed_over_by))
  OR (NEW.received_by IS DISTINCT FROM OLD.received_by AND NOT (NEW.status='entregada' AND OLD.status<>'entregada'))
 THEN RAISE EXCEPTION 'logistics shipment transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_shipment() FROM PUBLIC;
GRANT UPDATE(return_attempts,resguardo_reason,resguardo_since) ON public.logistics_shipments TO innovatech_api;
