-- 028: Logística (Centro, Flujo, Recepción/recolecciones, Consolidador, Empaque, Almacén de salida, Despacho,
-- Mensajero, Recepción final, Cadena de custodia, Caja y Alertas).
-- Reglas de este módulo (decisiones documentadas en el informe del módulo):
--  - La «liberación técnica» NO se marca aquí: es el estado `lista` de la UP (liberada por Calidad y en Entrega).
--    Solo una UP lista entra a un envío; la entrega se registra con dominio/flujo.js entregarUnidades (origen
--    'logistica'), igual que el tablero de Órdenes, y nunca dos veces la misma UP (order_delivery_units único).
--  - Envío (consolidación) = UP listas de un mismo cliente destino (N partidas → M bultos). Una UP pertenece a lo
--    sumo a un envío vigente; un bulto a lo sumo a una celda; una celda nunca excede su capacidad ni recibe
--    bultos si está bloqueada (comprobado por el comando bajo bloqueo y repetido por disparadores).
--  - La cadena de custodia de cada bulto es append-only (logistics_custody_events); el custodio vigente es el del
--    último evento. Ubicar un bulto en una celda NO mueve existencias de Inventarios.
--  - La recolección registra la entrada física de impresiones/modelos; NO crea órdenes (la captura vive en
--    /ordenes): se vincula a órdenes existentes del mismo cliente o queda pendiente de vincular.
--  - Caja = CUSTODIA DE EFECTIVO recibido por mensajeros, con entrega a Finanzas. No es un pago ni lo aplica: los
--    pagos los registra Finanzas (contexto payments.manual.record); aquí solo se puede vincular uno ya existente.
--    Quien entrega el efectivo nunca es quien confirma su recepción (segregación de funciones).
--  - Políticas (receta de empaque, capacidad de ruta, ventanas, evidencia, umbrales de alerta, tránsito por zona)
--    son configuración versionada `logistica.*`; sin versión vigente el comando responde CONFIGURACION_PENDIENTE.
--  - Rastreo GPS, mapas y mensajería externa: fuera de alcance (no existen en este entorno).

-- 1. Celdas del almacén de salida (sububicaciones de producto terminado; no son existencias de Inventarios).
CREATE TABLE public.logistics_cells (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
 capacity integer NOT NULL DEFAULT 1 CHECK(capacity BETWEEN 1 AND 50),
 blocked boolean NOT NULL DEFAULT false,
 block_reason text CHECK(block_reason IS NULL OR length(btrim(block_reason)) BETWEEN 1 AND 500),
 active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(blocked=(block_reason IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.logistics_cells FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 2. Rutas de reparto (fecha, mensajero = personal con rol operativo «mensajero», zona, capacidad en bultos).
CREATE TABLE public.logistics_routes (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 route_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 route_date date NOT NULL, courier_staff_id uuid NOT NULL,
 zone_code text CHECK(zone_code IS NULL OR zone_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 site_id uuid,
 capacity_bultos integer NOT NULL CHECK(capacity_bultos BETWEEN 1 AND 500),
 window_start time, window_end time,
 notes text CHECK(notes IS NULL OR length(notes)<=1000),
 status text NOT NULL DEFAULT 'borrador' CHECK(status IN ('borrador','publicada','en_ruta','cerrada','cancelada')),
 published_at timestamptz, published_by uuid, started_at timestamptz,
 closed_at timestamptz, closed_by uuid,
 cancelled_at timestamptz, cancel_reason text CHECK(cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((window_start IS NULL)=(window_end IS NULL)), CHECK(window_start IS NULL OR window_start<window_end),
 CHECK((published_at IS NULL)=(published_by IS NULL)),
 CHECK(status NOT IN ('publicada','en_ruta','cerrada') OR published_at IS NOT NULL),
 CHECK(status NOT IN ('en_ruta','cerrada') OR started_at IS NOT NULL),
 CHECK((status='cerrada')=(closed_at IS NOT NULL AND closed_by IS NOT NULL)),
 CHECK((status='cancelada')=(cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,route_number),
 FOREIGN KEY(laboratory_id,courier_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id),
 FOREIGN KEY(laboratory_id,published_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,closed_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_routes_date ON public.logistics_routes(laboratory_id,route_date);
CREATE INDEX logistics_routes_courier ON public.logistics_routes(laboratory_id,courier_staff_id,route_date);
CREATE FUNCTION public.logistics_route_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE prefix text:=regexp_replace(upper(left(coalesce(NEW.zone_code,''),3)),'[^A-Z0-9]','','g');
BEGIN NEW.code:=CASE WHEN prefix='' THEN 'RUT' ELSE prefix END||'-'||lpad(NEW.route_number::text,greatest(4,length(NEW.route_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_route_code() FROM PUBLIC;
CREATE TRIGGER logistics_route_code BEFORE INSERT ON public.logistics_routes FOR EACH ROW EXECUTE FUNCTION public.logistics_route_code();
-- Transiciones: borrador → publicada | cancelada; publicada → en_ruta | cancelada; en_ruta → cerrada. Los datos de la
-- ruta (fecha, mensajero, zona, capacidad, ventana) solo cambian antes de salir; cerrada y cancelada son finales.
CREATE FUNCTION public.guard_logistics_route() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.route_number,NEW.code,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.route_number,OLD.code,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('cerrada','cancelada')
  OR NOT (NEW.status=OLD.status OR (OLD.status='borrador' AND NEW.status IN ('publicada','cancelada'))
          OR (OLD.status='publicada' AND NEW.status IN ('en_ruta','cancelada')) OR (OLD.status='en_ruta' AND NEW.status='cerrada'))
  OR (OLD.status='en_ruta' AND ROW(NEW.route_date,NEW.courier_staff_id,NEW.zone_code,NEW.site_id,NEW.capacity_bultos,NEW.window_start,NEW.window_end)
      IS DISTINCT FROM ROW(OLD.route_date,OLD.courier_staff_id,OLD.zone_code,OLD.site_id,OLD.capacity_bultos,OLD.window_start,OLD.window_end))
 THEN RAISE EXCEPTION 'logistics route transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_route() FROM PUBLIC;
CREATE TRIGGER guard_logistics_route BEFORE UPDATE ON public.logistics_routes FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_route();

-- 3. Envíos (consolidaciones): UP listas de un mismo cliente destino. Dirección, zona y sede se copian del perfil del
--    cliente al consolidar (la dirección puede corregirse para el envío sin tocar el maestro de Dentistas).
CREATE TABLE public.logistics_shipments (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 shipment_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 customer_id uuid NOT NULL,
 destination_name text NOT NULL CHECK(length(btrim(destination_name)) BETWEEN 1 AND 200),
 delivery_address text CHECK(delivery_address IS NULL OR length(btrim(delivery_address)) BETWEEN 1 AND 500),
 zone_code text CHECK(zone_code IS NULL OR zone_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 site_id uuid,
 window_date date, window_start time, window_end time,
 collect_on_delivery boolean NOT NULL DEFAULT false,
 notes text CHECK(notes IS NULL OR length(notes)<=1000),
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','en_ruta','entregada','cancelada')),
 route_id uuid, stop_sequence integer CHECK(stop_sequence IS NULL OR stop_sequence BETWEEN 1 AND 500),
 loaded_at timestamptz, delivered_at timestamptz,
 cancelled_at timestamptz, cancel_reason text CHECK(cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((window_start IS NULL)=(window_end IS NULL)), CHECK(window_start IS NULL OR (window_start<window_end AND window_date IS NOT NULL)),
 CHECK((route_id IS NULL)=(stop_sequence IS NULL)),
 CHECK(status<>'en_ruta' OR (route_id IS NOT NULL AND loaded_at IS NOT NULL)),
 CHECK((status='entregada')=(delivered_at IS NOT NULL)),
 CHECK((status='cancelada')=(cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,shipment_number),
 -- Secuencia de paradas única por ruta; diferida para poder reordenar en una sola transacción.
 CONSTRAINT logistics_shipments_stop UNIQUE(laboratory_id,route_id,stop_sequence) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.logistics_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_shipments_route ON public.logistics_shipments(laboratory_id,route_id) WHERE route_id IS NOT NULL;
CREATE INDEX logistics_shipments_customer ON public.logistics_shipments(laboratory_id,customer_id);
CREATE INDEX logistics_shipments_open ON public.logistics_shipments(laboratory_id,status) WHERE status IN ('abierta','en_ruta');
CREATE FUNCTION public.logistics_shipment_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='CONS-'||lpad(NEW.shipment_number::text,greatest(5,length(NEW.shipment_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_shipment_code() FROM PUBLIC;
CREATE TRIGGER logistics_shipment_code BEFORE INSERT ON public.logistics_shipments FOR EACH ROW EXECUTE FUNCTION public.logistics_shipment_code();
-- Transiciones: abierta → en_ruta | cancelada; en_ruta → entregada | abierta (devolución al laboratorio).
-- Destino y datos del envío solo cambian mientras está abierto; entregada y cancelada son finales.
CREATE FUNCTION public.guard_logistics_shipment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.shipment_number,NEW.code,NEW.customer_id,NEW.destination_name,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.shipment_number,OLD.code,OLD.customer_id,OLD.destination_name,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('entregada','cancelada')
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierta' AND NEW.status IN ('en_ruta','cancelada'))
          OR (OLD.status='en_ruta' AND NEW.status IN ('entregada','abierta')))
  OR (OLD.status='en_ruta' AND ROW(NEW.delivery_address,NEW.zone_code,NEW.site_id,NEW.window_date,NEW.window_start,NEW.window_end,NEW.collect_on_delivery)
      IS DISTINCT FROM ROW(OLD.delivery_address,OLD.zone_code,OLD.site_id,OLD.window_date,OLD.window_start,OLD.window_end,OLD.collect_on_delivery))
 THEN RAISE EXCEPTION 'logistics shipment transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_shipment() FROM PUBLIC;
CREATE TRIGGER guard_logistics_shipment BEFORE UPDATE ON public.logistics_shipments FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_shipment();

-- 4. Bultos del envío. La receta de empaque se copia de `logistica.empaque` al crear el bulto (versión anotada).
CREATE TABLE public.logistics_packages (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 package_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 shipment_id uuid NOT NULL,
 description text CHECK(description IS NULL OR length(btrim(description)) BETWEEN 1 AND 300),
 weight_kg numeric(8,3) CHECK(weight_kg IS NULL OR weight_kg>0),
 status text NOT NULL DEFAULT 'abierto' CHECK(status IN ('abierto','sellado','en_ruta','entregado','cancelado')),
 recipe_revision bigint NOT NULL CHECK(recipe_revision>0),
 checklist jsonb NOT NULL CHECK(jsonb_typeof(checklist)='array' AND pg_column_size(checklist)<=16384),
 seal_number text CHECK(seal_number IS NULL OR seal_number ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$'),
 sealed_at timestamptz, sealed_by uuid,
 cell_id uuid, located_at timestamptz,
 delivered_at timestamptz,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((sealed_at IS NULL)=(sealed_by IS NULL)),
 CHECK(status NOT IN ('sellado','en_ruta','entregado') OR sealed_at IS NOT NULL),
 CHECK(status<>'abierto' OR (sealed_at IS NULL AND seal_number IS NULL)),
 CHECK((cell_id IS NULL)=(located_at IS NULL)), CHECK(cell_id IS NULL OR status='sellado'),
 CHECK((status='entregado')=(delivered_at IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,package_number), UNIQUE(laboratory_id,shipment_id,id),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,cell_id) REFERENCES public.logistics_cells(laboratory_id,id),
 FOREIGN KEY(laboratory_id,sealed_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_packages_shipment ON public.logistics_packages(laboratory_id,shipment_id);
CREATE INDEX logistics_packages_cell ON public.logistics_packages(laboratory_id,cell_id) WHERE cell_id IS NOT NULL;
CREATE FUNCTION public.logistics_package_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='BULT-'||lpad(NEW.package_number::text,greatest(5,length(NEW.package_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_package_code() FROM PUBLIC;
CREATE TRIGGER logistics_package_code BEFORE INSERT ON public.logistics_packages FOR EACH ROW EXECUTE FUNCTION public.logistics_package_code();
-- Transiciones: abierto ⇄ sellado (reabrir con motivo), abierto|sellado → cancelado, sellado → en_ruta,
-- en_ruta → entregado | sellado (devuelto al laboratorio). Entregado y cancelado son finales; la receta solo cambia abierta.
CREATE FUNCTION public.guard_logistics_package() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.package_number,NEW.code,NEW.shipment_id,NEW.recipe_revision,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.package_number,OLD.code,OLD.shipment_id,OLD.recipe_revision,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('entregado','cancelado')
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierto' AND NEW.status IN ('sellado','cancelado'))
          OR (OLD.status='sellado' AND NEW.status IN ('abierto','en_ruta','cancelado')) OR (OLD.status='en_ruta' AND NEW.status IN ('entregado','sellado')))
  OR (OLD.status<>'abierto' AND NEW.status<>'abierto' AND NEW.checklist IS DISTINCT FROM OLD.checklist)
  OR (OLD.status<>'abierto' AND ROW(NEW.description,NEW.weight_kg) IS DISTINCT FROM ROW(OLD.description,OLD.weight_kg))
 THEN RAISE EXCEPTION 'logistics package transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_package() FROM PUBLIC;
CREATE TRIGGER guard_logistics_package BEFORE UPDATE ON public.logistics_packages FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_package();
-- Capacidad y bloqueo de la celda comprobados al cierre de la transacción (el comando ya lo validó bajo bloqueo).
CREATE FUNCTION public.check_logistics_cell_occupancy() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cell record; used integer;
BEGIN
 IF NEW.cell_id IS NULL THEN RETURN NULL; END IF;
 SELECT c.capacity,c.blocked,c.active INTO cell FROM public.logistics_cells c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.cell_id;
 SELECT count(*) INTO used FROM public.logistics_packages p WHERE p.laboratory_id=NEW.laboratory_id AND p.cell_id=NEW.cell_id;
 IF NOT cell.active OR cell.blocked OR used>cell.capacity THEN RAISE EXCEPTION 'CELDA_NO_DISPONIBLE: celda bloqueada, inactiva o sin capacidad'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_logistics_cell_occupancy() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_logistics_cell_occupancy AFTER INSERT OR UPDATE OF cell_id ON public.logistics_packages DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_logistics_cell_occupancy();
-- Una celda con bultos no se bloquea ni se desactiva (primero se reubican los bultos).
CREATE FUNCTION public.guard_logistics_cell_state() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF (NEW.blocked AND NOT OLD.blocked OR NOT NEW.active AND OLD.active OR NEW.capacity<OLD.capacity)
  AND (SELECT count(*) FROM public.logistics_packages p WHERE p.laboratory_id=NEW.laboratory_id AND p.cell_id=NEW.id)>
      (CASE WHEN NEW.blocked OR NOT NEW.active THEN 0 ELSE NEW.capacity END)
 THEN RAISE EXCEPTION 'CELDA_OCUPADA: la celda tiene bultos ubicados'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_cell_state() FROM PUBLIC;
CREATE TRIGGER guard_logistics_cell_state BEFORE UPDATE ON public.logistics_cells FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_cell_state();

-- 5. Partidas del envío: cada UP (lista) en a lo sumo un envío vigente y, ya empacada, en un bulto del mismo envío.
CREATE TABLE public.logistics_shipment_units (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 shipment_id uuid NOT NULL, unit_id uuid NOT NULL, package_id uuid,
 added_by uuid NOT NULL, added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 removed_by uuid, removed_at timestamptz,
 remove_reason text CHECK(remove_reason IS NULL OR length(btrim(remove_reason)) BETWEEN 1 AND 500),
 CHECK((removed_at IS NULL)=(removed_by IS NULL)), CHECK(removed_at IS NULL OR remove_reason IS NOT NULL),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,shipment_id,package_id) REFERENCES public.logistics_packages(laboratory_id,shipment_id,id),
 FOREIGN KEY(laboratory_id,added_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,removed_by) REFERENCES public.users(laboratory_id,id)
);
CREATE UNIQUE INDEX logistics_shipment_units_active ON public.logistics_shipment_units(laboratory_id,unit_id) WHERE removed_at IS NULL;
CREATE INDEX logistics_shipment_units_shipment ON public.logistics_shipment_units(laboratory_id,shipment_id);
CREATE INDEX logistics_shipment_units_package ON public.logistics_shipment_units(laboratory_id,package_id) WHERE package_id IS NOT NULL;
CREATE FUNCTION public.guard_logistics_shipment_unit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.removed_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.shipment_id,NEW.unit_id,NEW.added_by,NEW.added_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.shipment_id,OLD.unit_id,OLD.added_by,OLD.added_at)
 THEN RAISE EXCEPTION 'shipment units are append-only; a removed unit stays removed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_shipment_unit() FROM PUBLIC;
CREATE TRIGGER guard_logistics_shipment_unit BEFORE UPDATE OR DELETE ON public.logistics_shipment_units FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_shipment_unit();

-- 6. Despachos = acuse de entrega (Recepción final): una salida a ruta del envío con sus bultos cargados. Se cierra
--    solo cuando entregados + devueltos = cargados. A lo sumo un despacho en curso por envío.
CREATE TABLE public.logistics_dispatches (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 dispatch_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 shipment_id uuid NOT NULL, route_id uuid NOT NULL, courier_staff_id uuid NOT NULL,
 packages_count integer NOT NULL CHECK(packages_count>0),
 delivered_count integer NOT NULL DEFAULT 0 CHECK(delivered_count>=0),
 returned_count integer NOT NULL DEFAULT 0 CHECK(returned_count>=0),
 status text NOT NULL DEFAULT 'en_ruta' CHECK(status IN ('en_ruta','entregado','parcial','incidencia','devuelto')),
 received_by text CHECK(received_by IS NULL OR length(btrim(received_by)) BETWEEN 1 AND 160),
 evidence_summary text CHECK(evidence_summary IS NULL OR length(evidence_summary)<=500),
 delivered_at timestamptz,
 returned_at timestamptz, return_reason text CHECK(return_reason IS NULL OR length(btrim(return_reason)) BETWEEN 1 AND 500),
 loaded_by uuid NOT NULL, loaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 closed_at timestamptz, closed_by uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK(delivered_count+returned_count<=packages_count),
 CHECK(closed_at IS NULL OR delivered_count+returned_count=packages_count),
 CHECK((closed_at IS NULL)=(closed_by IS NULL)),
 CHECK(returned_count=0 OR (returned_at IS NOT NULL AND return_reason IS NOT NULL)),
 CHECK(delivered_count=0 OR (received_by IS NOT NULL AND delivered_at IS NOT NULL)),
 CHECK(status<>'entregado' OR delivered_count=packages_count),
 CHECK(status<>'devuelto' OR (returned_count>0 AND delivered_count=0)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,dispatch_number),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.logistics_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,courier_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,loaded_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,closed_by) REFERENCES public.users(laboratory_id,id)
);
CREATE UNIQUE INDEX logistics_dispatches_in_progress ON public.logistics_dispatches(laboratory_id,shipment_id) WHERE delivered_count+returned_count<packages_count;
CREATE INDEX logistics_dispatches_shipment ON public.logistics_dispatches(laboratory_id,shipment_id);
CREATE INDEX logistics_dispatches_route ON public.logistics_dispatches(laboratory_id,route_id);
CREATE INDEX logistics_dispatches_open ON public.logistics_dispatches(laboratory_id,loaded_at) WHERE closed_at IS NULL;
CREATE FUNCTION public.logistics_dispatch_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='ACU-'||lpad(NEW.dispatch_number::text,greatest(5,length(NEW.dispatch_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_dispatch_code() FROM PUBLIC;
CREATE TRIGGER logistics_dispatch_code BEFORE INSERT ON public.logistics_dispatches FOR EACH ROW EXECUTE FUNCTION public.logistics_dispatch_code();
-- Los contadores solo crecen; un acuse cerrado es final.
CREATE FUNCTION public.guard_logistics_dispatch() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.dispatch_number,NEW.code,NEW.shipment_id,NEW.route_id,NEW.courier_staff_id,NEW.packages_count,NEW.loaded_by,NEW.loaded_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.dispatch_number,OLD.code,OLD.shipment_id,OLD.route_id,OLD.courier_staff_id,OLD.packages_count,OLD.loaded_by,OLD.loaded_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.closed_at IS NOT NULL
  OR NEW.delivered_count<OLD.delivered_count OR NEW.returned_count<OLD.returned_count
 THEN RAISE EXCEPTION 'logistics dispatch transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_dispatch() FROM PUBLIC;
CREATE TRIGGER guard_logistics_dispatch BEFORE UPDATE ON public.logistics_dispatches FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_dispatch();
-- Entregas de órdenes (order_deliveries, origen 'logistica') registradas por cada despacho.
CREATE TABLE public.logistics_dispatch_deliveries (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), dispatch_id uuid NOT NULL, delivery_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,dispatch_id,delivery_id), UNIQUE(laboratory_id,delivery_id),
 FOREIGN KEY(laboratory_id,dispatch_id) REFERENCES public.logistics_dispatches(laboratory_id,id),
 FOREIGN KEY(laboratory_id,delivery_id) REFERENCES public.order_deliveries(laboratory_id,id)
);
CREATE TRIGGER immutable_logistics_dispatch_delivery BEFORE UPDATE OR DELETE ON public.logistics_dispatch_deliveries FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 7. Recolecciones: entrada física de impresiones/modelos desde la clínica. No crean órdenes; se vinculan.
CREATE TABLE public.logistics_pickups (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 pickup_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 customer_id uuid NOT NULL,
 origin_name text NOT NULL CHECK(length(btrim(origin_name)) BETWEEN 1 AND 200),
 address text CHECK(address IS NULL OR length(btrim(address)) BETWEEN 1 AND 500),
 zone_code text CHECK(zone_code IS NULL OR zone_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 pickup_date date NOT NULL, window_start time, window_end time,
 courier_staff_id uuid,
 expected_cases integer CHECK(expected_cases IS NULL OR expected_cases BETWEEN 1 AND 500),
 collected_cases integer CHECK(collected_cases IS NULL OR collected_cases BETWEEN 0 AND 500), collected_at timestamptz,
 received_cases integer CHECK(received_cases IS NULL OR received_cases BETWEEN 0 AND 500), received_at timestamptz, received_by uuid,
 status text NOT NULL DEFAULT 'programada' CHECK(status IN ('programada','en_ruta','recolectada','recibida','cancelada')),
 notes text CHECK(notes IS NULL OR length(notes)<=1000),
 cancelled_at timestamptz, cancel_reason text CHECK(cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((window_start IS NULL)=(window_end IS NULL)), CHECK(window_start IS NULL OR window_start<window_end),
 CHECK(status NOT IN ('en_ruta','recolectada') OR courier_staff_id IS NOT NULL),
 CHECK((collected_at IS NULL)=(collected_cases IS NULL)),
 CHECK(status NOT IN ('recolectada') OR collected_at IS NOT NULL),
 CHECK((status='recibida')=(received_at IS NOT NULL AND received_by IS NOT NULL AND received_cases IS NOT NULL)),
 CHECK((status='cancelada')=(cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,pickup_number),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,courier_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,received_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_pickups_date ON public.logistics_pickups(laboratory_id,pickup_date);
CREATE INDEX logistics_pickups_customer ON public.logistics_pickups(laboratory_id,customer_id);
CREATE INDEX logistics_pickups_courier ON public.logistics_pickups(laboratory_id,courier_staff_id,pickup_date) WHERE courier_staff_id IS NOT NULL;
CREATE FUNCTION public.logistics_pickup_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='RC-'||lpad(NEW.pickup_number::text,greatest(5,length(NEW.pickup_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_pickup_code() FROM PUBLIC;
CREATE TRIGGER logistics_pickup_code BEFORE INSERT ON public.logistics_pickups FOR EACH ROW EXECUTE FUNCTION public.logistics_pickup_code();
-- Transiciones: programada → en_ruta | recibida (entregada en mostrador) | cancelada; en_ruta → recolectada | cancelada;
-- recolectada → recibida. Recibida y cancelada son finales: solo admiten el avance de revisión que serializa los
-- vínculos con órdenes (tabla aparte) y las incidencias; ninguna otra columna cambia.
CREATE FUNCTION public.guard_logistics_pickup() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.pickup_number,NEW.code,NEW.customer_id,NEW.origin_name,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.pickup_number,OLD.code,OLD.customer_id,OLD.origin_name,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR (OLD.status IN ('recibida','cancelada') AND (to_jsonb(NEW)-'revision') IS DISTINCT FROM (to_jsonb(OLD)-'revision'))
  OR NOT (NEW.status=OLD.status OR (OLD.status='programada' AND NEW.status IN ('en_ruta','recibida','cancelada'))
          OR (OLD.status='en_ruta' AND NEW.status IN ('recolectada','cancelada')) OR (OLD.status='recolectada' AND NEW.status='recibida'))
 THEN RAISE EXCEPTION 'logistics pickup transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_pickup() FROM PUBLIC;
CREATE TRIGGER guard_logistics_pickup BEFORE UPDATE ON public.logistics_pickups FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_pickup();
CREATE TABLE public.logistics_pickup_orders (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 pickup_id uuid NOT NULL, order_id uuid NOT NULL,
 linked_by uuid NOT NULL, linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 unlinked_by uuid, unlinked_at timestamptz,
 unlink_reason text CHECK(unlink_reason IS NULL OR length(btrim(unlink_reason)) BETWEEN 1 AND 500),
 CHECK((unlinked_at IS NULL)=(unlinked_by IS NULL)), CHECK((unlinked_at IS NULL)=(unlink_reason IS NULL)),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,pickup_id) REFERENCES public.logistics_pickups(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,linked_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unlinked_by) REFERENCES public.users(laboratory_id,id)
);
CREATE UNIQUE INDEX logistics_pickup_orders_active ON public.logistics_pickup_orders(laboratory_id,pickup_id,order_id) WHERE unlinked_at IS NULL;
CREATE INDEX logistics_pickup_orders_order ON public.logistics_pickup_orders(laboratory_id,order_id);
CREATE FUNCTION public.guard_logistics_pickup_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.unlinked_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.pickup_id,NEW.order_id,NEW.linked_by,NEW.linked_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.pickup_id,OLD.order_id,OLD.linked_by,OLD.linked_at)
 THEN RAISE EXCEPTION 'pickup links are append-only; an unlinked row stays unlinked'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_pickup_order() FROM PUBLIC;
CREATE TRIGGER guard_logistics_pickup_order BEFORE UPDATE OR DELETE ON public.logistics_pickup_orders FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_pickup_order();

-- 8. Incidencias y excepciones (recolección, consolidación o entrega). Tipo = catálogo técnico `incidencias_logistica`.
CREATE TABLE public.logistics_incidents (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 incident_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 stage text NOT NULL CHECK(stage IN ('recoleccion','consolidacion','entrega')),
 shipment_id uuid, dispatch_id uuid, pickup_id uuid,
 type_code text NOT NULL CHECK(type_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 2000),
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','resuelta')),
 resolution text CHECK(resolution IS NULL OR length(btrim(resolution)) BETWEEN 1 AND 2000),
 resolved_at timestamptz, resolved_by uuid,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((stage='recoleccion')=(pickup_id IS NOT NULL)), CHECK(stage='recoleccion' OR shipment_id IS NOT NULL),
 CHECK((stage='entrega')=(dispatch_id IS NOT NULL)),
 CHECK((status='resuelta')=(resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND resolution IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,incident_number),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dispatch_id) REFERENCES public.logistics_dispatches(laboratory_id,id),
 FOREIGN KEY(laboratory_id,pickup_id) REFERENCES public.logistics_pickups(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,resolved_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_incidents_shipment ON public.logistics_incidents(laboratory_id,shipment_id) WHERE shipment_id IS NOT NULL;
CREATE INDEX logistics_incidents_pickup ON public.logistics_incidents(laboratory_id,pickup_id) WHERE pickup_id IS NOT NULL;
CREATE INDEX logistics_incidents_open ON public.logistics_incidents(laboratory_id,created_at) WHERE status='abierta';
CREATE FUNCTION public.logistics_incident_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='INC-'||lpad(NEW.incident_number::text,greatest(5,length(NEW.incident_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_incident_code() FROM PUBLIC;
CREATE TRIGGER logistics_incident_code BEFORE INSERT ON public.logistics_incidents FOR EACH ROW EXECUTE FUNCTION public.logistics_incident_code();
CREATE FUNCTION public.guard_logistics_incident() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.incident_number,NEW.code,NEW.stage,NEW.shipment_id,NEW.dispatch_id,NEW.pickup_id,NEW.type_code,NEW.description,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.incident_number,OLD.code,OLD.stage,OLD.shipment_id,OLD.dispatch_id,OLD.pickup_id,OLD.type_code,OLD.description,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='resuelta'
 THEN RAISE EXCEPTION 'logistics incidents are resolved once and never edited'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_incident() FROM PUBLIC;
CREATE TRIGGER guard_logistics_incident BEFORE UPDATE ON public.logistics_incidents FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_incident();

-- 9. Cadena de custodia de bultos (append-only). El custodio vigente es el del último evento.
CREATE TABLE public.logistics_custody_events (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 package_id uuid NOT NULL, seq integer NOT NULL CHECK(seq>0),
 type text NOT NULL CHECK(type IN ('creado','unidad_agregada','unidad_retirada','sellado','reabierto','ubicado','reubicado',
  'retirado_celda','cargado','entregado','devuelto','incidencia','cancelado')),
 custodian_kind text NOT NULL CHECK(custodian_kind IN ('laboratorio','almacen','mensajero','cliente','ninguno')),
 custodian_staff_id uuid, cell_id uuid, route_id uuid, dispatch_id uuid,
 received_by text CHECK(received_by IS NULL OR length(btrim(received_by)) BETWEEN 1 AND 160),
 detail text CHECK(detail IS NULL OR length(detail)<=500),
 actor_id uuid NOT NULL, operation_id uuid, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object' AND pg_column_size(data)<=4096),
 CHECK(custodian_kind<>'mensajero' OR custodian_staff_id IS NOT NULL),
 CHECK(custodian_kind<>'almacen' OR cell_id IS NOT NULL),
 CHECK(custodian_kind<>'cliente' OR received_by IS NOT NULL),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,package_id,seq),
 FOREIGN KEY(laboratory_id,package_id) REFERENCES public.logistics_packages(laboratory_id,id),
 FOREIGN KEY(laboratory_id,custodian_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,cell_id) REFERENCES public.logistics_cells(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.logistics_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dispatch_id) REFERENCES public.logistics_dispatches(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX logistics_custody_events_recent ON public.logistics_custody_events(laboratory_id,at DESC);
CREATE TRIGGER immutable_logistics_custody_event BEFORE UPDATE OR DELETE ON public.logistics_custody_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 10. Custodia de efectivo (Caja): dinero recibido por un mensajero y entregado a Finanzas. NO es un pago.
CREATE TABLE public.logistics_cash_custody (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 custody_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 customer_id uuid NOT NULL, order_id uuid, shipment_id uuid, dispatch_id uuid,
 courier_staff_id uuid NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 method text NOT NULL DEFAULT 'efectivo' CHECK(method='efectivo'),
 receipt_reference text CHECK(receipt_reference IS NULL OR length(btrim(receipt_reference)) BETWEEN 1 AND 60),
 note text CHECK(note IS NULL OR length(note)<=1000),
 collected_at timestamptz NOT NULL, recorded_by uuid NOT NULL, operation_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'en_custodia' CHECK(status IN ('en_custodia','entregado','recibido','diferencia','conciliado')),
 handed_over_at timestamptz, handed_over_by uuid,
 handover_note text CHECK(handover_note IS NULL OR length(handover_note)<=500),
 received_at timestamptz, received_by uuid, counted_amount numeric(14,2) CHECK(counted_amount IS NULL OR counted_amount>=0),
 difference_reason text CHECK(difference_reason IS NULL OR length(btrim(difference_reason)) BETWEEN 1 AND 500),
 payment_id uuid, reconciled_at timestamptz, reconciled_by uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((handed_over_at IS NULL)=(handed_over_by IS NULL)), CHECK((status='en_custodia')=(handed_over_at IS NULL)),
 CHECK((received_at IS NULL)=(received_by IS NULL)), CHECK((received_at IS NULL)=(counted_amount IS NULL)),
 CHECK((status IN ('en_custodia','entregado'))=(received_at IS NULL)),
 -- Segregación de funciones: quien entrega el efectivo no confirma su recepción.
 CHECK(received_by IS NULL OR received_by<>handed_over_by),
 CHECK(status<>'recibido' OR counted_amount=amount),
 CHECK(status<>'diferencia' OR (counted_amount<>amount AND difference_reason IS NOT NULL)),
 CHECK((payment_id IS NULL)=(reconciled_at IS NULL)), CHECK((reconciled_at IS NULL)=(reconciled_by IS NULL)),
 CHECK((status='conciliado')=(payment_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio), UNIQUE(laboratory_id,custody_number),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dispatch_id) REFERENCES public.logistics_dispatches(laboratory_id,id),
 FOREIGN KEY(laboratory_id,courier_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,handed_over_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,received_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,payment_id) REFERENCES public.payments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reconciled_by) REFERENCES public.users(laboratory_id,id)
);
CREATE UNIQUE INDEX logistics_cash_custody_payment ON public.logistics_cash_custody(laboratory_id,payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX logistics_cash_custody_status ON public.logistics_cash_custody(laboratory_id,status,collected_at);
CREATE INDEX logistics_cash_custody_customer ON public.logistics_cash_custody(laboratory_id,customer_id);
CREATE FUNCTION public.logistics_cash_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='CJ-'||lpad(NEW.custody_number::text,greatest(5,length(NEW.custody_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.logistics_cash_folio() FROM PUBLIC;
CREATE TRIGGER logistics_cash_folio BEFORE INSERT ON public.logistics_cash_custody FOR EACH ROW EXECUTE FUNCTION public.logistics_cash_folio();
-- Transiciones: en_custodia → entregado (a Finanzas) → recibido | diferencia → conciliado. Importe y origen inmutables.
CREATE FUNCTION public.guard_logistics_cash() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.custody_number,NEW.folio,NEW.customer_id,NEW.order_id,NEW.shipment_id,NEW.dispatch_id,NEW.courier_staff_id,
        NEW.amount,NEW.currency,NEW.method,NEW.receipt_reference,NEW.note,NEW.collected_at,NEW.recorded_by,NEW.operation_id)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.custody_number,OLD.folio,OLD.customer_id,OLD.order_id,OLD.shipment_id,OLD.dispatch_id,OLD.courier_staff_id,
        OLD.amount,OLD.currency,OLD.method,OLD.receipt_reference,OLD.note,OLD.collected_at,OLD.recorded_by,OLD.operation_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='conciliado'
  OR NOT ((OLD.status='en_custodia' AND NEW.status='entregado') OR (OLD.status='entregado' AND NEW.status IN ('recibido','diferencia'))
          OR (OLD.status IN ('recibido','diferencia') AND NEW.status='conciliado'))
  OR (OLD.received_at IS NOT NULL AND ROW(NEW.received_at,NEW.received_by,NEW.counted_amount,NEW.difference_reason)
      IS DISTINCT FROM ROW(OLD.received_at,OLD.received_by,OLD.counted_amount,OLD.difference_reason))
  OR (OLD.handed_over_at IS NOT NULL AND ROW(NEW.handed_over_at,NEW.handed_over_by,NEW.handover_note)
      IS DISTINCT FROM ROW(OLD.handed_over_at,OLD.handed_over_by,OLD.handover_note))
 THEN RAISE EXCEPTION 'cash custody transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_logistics_cash() FROM PUBLIC;
CREATE TRIGGER guard_logistics_cash BEFORE UPDATE ON public.logistics_cash_custody FOR EACH ROW EXECUTE FUNCTION public.guard_logistics_cash();
CREATE TABLE public.logistics_cash_events (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 custody_id uuid NOT NULL, seq integer NOT NULL CHECK(seq>0),
 type text NOT NULL CHECK(type IN ('registrado','entregado_finanzas','recibido','diferencia','conciliado')),
 amount numeric(14,2) CHECK(amount IS NULL OR amount>=0),
 note text CHECK(note IS NULL OR length(note)<=500),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,custody_id,seq),
 FOREIGN KEY(laboratory_id,custody_id) REFERENCES public.logistics_cash_custody(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_logistics_cash_event BEFORE UPDATE OR DELETE ON public.logistics_cash_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 11. Comandos del módulo.
INSERT INTO public.commands(name) VALUES
 ('crearRecoleccion'),('actualizarRecoleccion'),('cambiarEstadoRecoleccion'),('vincularRecoleccion'),
 ('crearEnvio'),('actualizarEnvio'),('modificarUnidadesEnvio'),('cancelarEnvio'),
 ('crearBulto'),('actualizarBulto'),('moverUnidadesBulto'),('descartarBulto'),('marcarRecetaBulto'),('sellarBulto'),('reabrirBulto'),
 ('crearCelda'),('bloquearCelda'),('ubicarBulto'),
 ('crearRutaReparto'),('actualizarRutaReparto'),('asignarEnvioRuta'),('ordenarParadas'),('publicarRutaReparto'),('cancelarRutaReparto'),('cerrarRutaReparto'),
 ('cargarEnvio'),('entregarEnvio'),('registrarIncidencia'),('resolverIncidencia'),('devolverEnvio'),('cerrarAcuse'),
 ('registrarEfectivo'),('entregarEfectivo'),('recibirEfectivo'),('conciliarEfectivo'),
 ('evaluarAlertasLogistica');

-- 12. Privilegios del runtime (src/privilegios/028_logistica.js). Sin DELETE: nada se borra.
GRANT SELECT,INSERT ON public.logistics_cells,public.logistics_routes,public.logistics_shipments,public.logistics_packages,
 public.logistics_shipment_units,public.logistics_dispatches,public.logistics_dispatch_deliveries,public.logistics_pickups,
 public.logistics_pickup_orders,public.logistics_incidents,public.logistics_custody_events,public.logistics_cash_custody,
 public.logistics_cash_events TO innovatech_api;
GRANT UPDATE(capacity,blocked,block_reason,active,revision) ON public.logistics_cells TO innovatech_api;
GRANT UPDATE(route_date,courier_staff_id,zone_code,site_id,capacity_bultos,window_start,window_end,notes,status,published_at,published_by,
 started_at,closed_at,closed_by,cancelled_at,cancel_reason,revision) ON public.logistics_routes TO innovatech_api;
GRANT UPDATE(delivery_address,zone_code,site_id,window_date,window_start,window_end,collect_on_delivery,notes,status,route_id,stop_sequence,
 loaded_at,delivered_at,cancelled_at,cancel_reason,revision) ON public.logistics_shipments TO innovatech_api;
GRANT UPDATE(description,weight_kg,status,checklist,seal_number,sealed_at,sealed_by,cell_id,located_at,delivered_at,revision) ON public.logistics_packages TO innovatech_api;
GRANT UPDATE(package_id,removed_by,removed_at,remove_reason) ON public.logistics_shipment_units TO innovatech_api;
GRANT UPDATE(delivered_count,returned_count,status,received_by,evidence_summary,delivered_at,returned_at,return_reason,closed_at,closed_by,revision)
 ON public.logistics_dispatches TO innovatech_api;
GRANT UPDATE(address,zone_code,pickup_date,window_start,window_end,courier_staff_id,expected_cases,collected_cases,collected_at,received_cases,
 received_at,received_by,status,notes,cancelled_at,cancel_reason,revision) ON public.logistics_pickups TO innovatech_api;
GRANT UPDATE(unlinked_by,unlinked_at,unlink_reason) ON public.logistics_pickup_orders TO innovatech_api;
GRANT UPDATE(status,resolution,resolved_at,resolved_by,revision) ON public.logistics_incidents TO innovatech_api;
GRANT UPDATE(status,handed_over_at,handed_over_by,handover_note,received_at,received_by,counted_amount,difference_reason,payment_id,
 reconciled_at,reconciled_by,revision) ON public.logistics_cash_custody TO innovatech_api;
