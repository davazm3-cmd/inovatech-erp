-- 201 · Envío por paquetería o recogida por la clínica (hoja de ruta, paso 7). Hasta ahora un envío (consolidación) solo salía
-- por ruta propia con mensajero. Esta migración agrega el método de entrega al envío: «ruta» (lo que ya existía, es el valor por
-- omisión de lo ya registrado), «paqueteria» (el laboratorio entrega los bultos a una paquetería con número de guía) o
-- «recoge_cliente» (la clínica pasa por ellos). Un envío que no es por ruta no tiene ruta ni acuse de mensajero: queda
-- «abierta» hasta que se confirma la recepción y entonces pasa directo a «entregada» con quién recibió. La paquetería elegida
-- es el código de la configuración `logistica.paqueterias` (sin valor de fábrica): la base solo guarda el código, no la lista.
-- Una vez entregado a la paquetería (handed_over_at) el método, la paquetería y la guía ya no cambian.

ALTER TABLE public.logistics_shipments
 ADD COLUMN delivery_method text NOT NULL DEFAULT 'ruta' CHECK(delivery_method IN ('ruta','paqueteria','recoge_cliente')),
 ADD COLUMN carrier_code text CHECK(carrier_code IS NULL OR carrier_code ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
 ADD COLUMN tracking_number text CHECK(tracking_number IS NULL OR length(btrim(tracking_number)) BETWEEN 1 AND 80),
 ADD COLUMN handed_over_at timestamptz,
 ADD COLUMN handed_over_by uuid,
 ADD COLUMN received_by text CHECK(received_by IS NULL OR length(btrim(received_by)) BETWEEN 1 AND 160),
 ADD CONSTRAINT logistics_shipments_handed_over_by FOREIGN KEY(laboratory_id,handed_over_by) REFERENCES public.users(laboratory_id,id),
 ADD CONSTRAINT logistics_shipments_carrier CHECK((delivery_method='paqueteria')=(carrier_code IS NOT NULL)),
 ADD CONSTRAINT logistics_shipments_guia CHECK(tracking_number IS NULL OR delivery_method='paqueteria'),
 ADD CONSTRAINT logistics_shipments_metodo_ruta CHECK(route_id IS NULL OR delivery_method='ruta'),
 ADD CONSTRAINT logistics_shipments_handed_over CHECK((handed_over_at IS NULL)=(handed_over_by IS NULL)),
 ADD CONSTRAINT logistics_shipments_handed_over_metodo CHECK(handed_over_at IS NULL OR delivery_method='paqueteria'),
 ADD CONSTRAINT logistics_shipments_handed_over_guia CHECK(delivery_method<>'paqueteria' OR handed_over_at IS NULL OR tracking_number IS NOT NULL),
 ADD CONSTRAINT logistics_shipments_recibe CHECK(received_by IS NULL OR status='entregada'),
 ADD CONSTRAINT logistics_shipments_recibe_externa CHECK(status<>'entregada' OR delivery_method='ruta' OR received_by IS NOT NULL);
GRANT UPDATE(delivery_method,carrier_code,tracking_number,handed_over_at,handed_over_by,received_by) ON public.logistics_shipments TO innovatech_api;
CREATE INDEX logistics_shipments_handed_over_day ON public.logistics_shipments(laboratory_id,handed_over_at) WHERE handed_over_at IS NOT NULL;

-- La guarda conserva todo lo de la 028 y suma el método de entrega: un envío por ruta solo se entrega por el acuse del
-- mensajero (en_ruta → entregada); uno de paquetería o de recogida pasa de abierta a entregada (paquetería, solo después de
-- entregarlo a la paquetería); método, paquetería y guía solo cambian antes de la entrega a la paquetería; la entrega a la
-- paquetería se fija una vez; quien recibe solo se fija al pasar a entregada.
CREATE OR REPLACE FUNCTION public.guard_logistics_shipment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.shipment_number,NEW.code,NEW.customer_id,NEW.destination_name,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.shipment_number,OLD.code,OLD.customer_id,OLD.destination_name,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('entregada','cancelada')
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierta' AND NEW.status IN ('en_ruta','cancelada'))
          OR (OLD.status='en_ruta' AND NEW.status IN ('entregada','abierta'))
          OR (OLD.status='abierta' AND NEW.status='entregada' AND NEW.delivery_method<>'ruta'
              AND (NEW.delivery_method<>'paqueteria' OR NEW.handed_over_at IS NOT NULL)))
  OR (OLD.status='en_ruta' AND ROW(NEW.delivery_address,NEW.zone_code,NEW.site_id,NEW.window_date,NEW.window_start,NEW.window_end,NEW.collect_on_delivery)
      IS DISTINCT FROM ROW(OLD.delivery_address,OLD.zone_code,OLD.site_id,OLD.window_date,OLD.window_start,OLD.window_end,OLD.collect_on_delivery))
  OR (ROW(NEW.delivery_method,NEW.carrier_code,NEW.tracking_number) IS DISTINCT FROM ROW(OLD.delivery_method,OLD.carrier_code,OLD.tracking_number)
      AND NOT (OLD.status='abierta' AND OLD.handed_over_at IS NULL))
  OR (OLD.handed_over_at IS NOT NULL AND ROW(NEW.handed_over_at,NEW.handed_over_by) IS DISTINCT FROM ROW(OLD.handed_over_at,OLD.handed_over_by))
  OR (NEW.received_by IS DISTINCT FROM OLD.received_by AND NOT (NEW.status='entregada' AND OLD.status<>'entregada'))
 THEN RAISE EXCEPTION 'logistics shipment transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_shipment() FROM PUBLIC;

-- Comandos nuevos del envío externo (operations.command los referencia).
INSERT INTO public.commands(name) VALUES ('definirMetodoEnvio'),('salidaPaqueteria'),('entregarEnvioExterno') ON CONFLICT DO NOTHING;
