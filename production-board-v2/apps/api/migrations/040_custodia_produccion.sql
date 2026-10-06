-- 040 · Custodia de producción: el surtido entrega el material al trabajo y el consumo lo descarga.
-- Decisiones de David del 2026-10-04 (docs/ERP-PENDIENTES.md §9–§11):
--  · Surtir (movimiento 'surtido' del contrato H1) saca el material del almacén y lo deja en la custodia de producción del
--    trabajo: una fila por entrega, asignada al trabajo, valorada al costo de su salida y fuera del disponible de los demás.
--  · Consumir descarga esa custodia (registro de consumo sin movimiento de almacén) o, directo de un almacén, sale y se consume
--    en un paso (movimiento 'consumo'). Un consumo es siempre consumo y guarda la versión del trabajo con que se registró:
--    corregir el trabajo congela una demanda nueva que lo consumido antes no cubre.
--  · Lo asignado se devuelve (por UP, de inmediato, o registrado para que Almacén lo reciba con medición), se pierde, se
--    declara no apto (041) o, al corregir o retirar el trabajo, queda por resolver. Nunca se devuelve lo consumido.
--  · Un consumo inutilizado por un retrabajo conserva su historia y su costo, y deja de satisfacer la demanda.
--  · La custodia reparte lo entregado en estados que siempre lo suman; cada cambio deja su entrada en la bitácora y la base
--    comprueba al confirmar que custodia, bitácora, devoluciones, consumos y movimientos de devolución coinciden.
-- Orden de bloqueo común: trabajos → custodias (por entrega) → coberturas → claves de inventario → reservas.

-- 1. Una sola reserva pendiente por trabajo y artículo; la surtida o cancelada queda como historia.
DROP INDEX public.stock_reservations_work_sku_vigente;
CREATE UNIQUE INDEX stock_reservations_work_sku_pendiente ON public.stock_reservations(laboratory_id,work_id,sku_id) WHERE status IN ('reservada','faltante');

-- 2. Custodia por entrega ---------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_delivery_custody (
 laboratory_id uuid NOT NULL, delivery_movement_id uuid NOT NULL,
 order_id uuid NOT NULL, work_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL, unit text NOT NULL,
 delivered numeric(14,4) NOT NULL CHECK(delivered>0),
 assigned numeric(14,4) NOT NULL CHECK(assigned>=0),             -- con el trabajo (para consumirse)
 pending numeric(14,4) NOT NULL DEFAULT 0 CHECK(pending>=0),        -- por resolver tras corregir o retirar el trabajo
 in_return numeric(14,4) NOT NULL DEFAULT 0 CHECK(in_return>=0),    -- devolución registrada, sin recibir
 returned numeric(14,4) NOT NULL DEFAULT 0 CHECK(returned>=0),      -- devuelto al almacén
 consumed numeric(14,4) NOT NULL DEFAULT 0 CHECK(consumed>=0),
 lost numeric(14,4) NOT NULL DEFAULT 0 CHECK(lost>=0),
 rejected numeric(14,4) NOT NULL DEFAULT 0 CHECK(rejected>=0),      -- no apto, pendiente de baja
 written_off numeric(14,4) NOT NULL DEFAULT 0 CHECK(written_off>=0),-- no apto dado de baja
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT inventory_delivery_custody_balance CHECK(assigned+pending+in_return+returned+consumed+lost+rejected+written_off=delivered),
 PRIMARY KEY(laboratory_id,delivery_movement_id),
 FOREIGN KEY(laboratory_id,delivery_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id)
);
CREATE INDEX inventory_delivery_custody_work ON public.inventory_delivery_custody(laboratory_id,work_id,sku_id);
CREATE INDEX inventory_delivery_custody_lot ON public.inventory_delivery_custody(laboratory_id,lot_id);
CREATE INDEX inventory_delivery_custody_open ON public.inventory_delivery_custody(laboratory_id,order_id) WHERE assigned+pending+in_return+rejected>0;

-- Nace con su entrega (mismo trabajo, artículo, lote, almacén y cantidad), toda asignada; después solo cambian sus estados.
CREATE FUNCTION public.inventory_guard_custody() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m record;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'delivery custody is not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT x.movement_type,x.order_id,x.work_id,x.sku_id,x.lot_id,x.warehouse_id,x.unit,x.quantity INTO m
   FROM public.stock_movements x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.delivery_movement_id;
  IF m.movement_type IS DISTINCT FROM 'surtido' OR m.order_id IS DISTINCT FROM NEW.order_id OR m.work_id IS DISTINCT FROM NEW.work_id
   OR m.sku_id IS DISTINCT FROM NEW.sku_id OR m.lot_id IS DISTINCT FROM NEW.lot_id OR m.warehouse_id IS DISTINCT FROM NEW.warehouse_id
   OR m.unit IS DISTINCT FROM NEW.unit OR -m.quantity IS DISTINCT FROM NEW.delivered
  THEN RAISE EXCEPTION 'custody must mirror its delivery movement'; END IF;
  IF NEW.assigned<>NEW.delivered OR NEW.revision<>1 THEN RAISE EXCEPTION 'custody starts assigned to its work'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.delivery_movement_id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.unit,NEW.delivered,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.delivery_movement_id,OLD.order_id,OLD.work_id,OLD.sku_id,OLD.lot_id,OLD.warehouse_id,OLD.unit,OLD.delivered,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.consumed<OLD.consumed OR NEW.lost<OLD.lost OR NEW.returned<OLD.returned
  OR NEW.written_off<OLD.written_off
 THEN RAISE EXCEPTION 'custody transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_custody() FROM PUBLIC;
CREATE TRIGGER inventory_guard_custody BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_delivery_custody
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_custody();

-- 3. Consumos: siempre consumo, desde la custodia o directo de un almacén, con la versión del trabajo ----------------------
ALTER TABLE public.inventory_consumptions DROP COLUMN kind,
 ALTER COLUMN movement_id DROP NOT NULL,
 ADD COLUMN delivery_movement_id uuid,
 ADD COLUMN work_revision bigint NOT NULL CHECK(work_revision>0),
 ADD CONSTRAINT inventory_consumptions_origen CHECK((movement_id IS NULL)=(delivery_movement_id IS NOT NULL)),
 ADD CONSTRAINT inventory_consumptions_custodia CHECK(delivery_movement_id IS NULL
  OR (reservation_id IS NULL AND applied_to_reservation=0 AND open_unit_id IS NULL AND pieces IS NULL)),
 ADD FOREIGN KEY(laboratory_id,delivery_movement_id) REFERENCES public.inventory_delivery_custody(laboratory_id,delivery_movement_id);
CREATE INDEX inventory_consumptions_delivery ON public.inventory_consumptions(laboratory_id,delivery_movement_id) WHERE delivery_movement_id IS NOT NULL;
-- La versión la fija la base al insertar (los comandos ya bloquearon el trabajo).
CREATE FUNCTION public.inventory_stamp_work_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 NEW.work_revision := (SELECT w.work_revision FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_stamp_work_revision() FROM PUBLIC;
CREATE TRIGGER inventory_consumption_work_revision BEFORE INSERT ON public.inventory_consumptions
 FOR EACH ROW EXECUTE FUNCTION public.inventory_stamp_work_revision();

-- 4. Devoluciones registradas contra una entrega ------------------------------------------------------------------------
--    Registrada → recibida con medición, o → recibida «sin cuantificar» (sin movimiento ni existencia) y cuantificada después.
--    Cuantificar una parte divide la devolución: la madre queda recibida con lo medido y el resto pasa a una hija sin
--    cuantificar con la misma recepción física. La última cuantificación deja como faltante lo que no apareció.
CREATE TABLE public.inventory_delivery_returns (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 delivery_movement_id uuid NOT NULL, order_id uuid NOT NULL, work_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL, unit text NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 status text NOT NULL DEFAULT 'registrada' CHECK(status IN ('registrada','sin_cuantificar','recibida')),
 note text,
 registered_by uuid NOT NULL, operation_id uuid NOT NULL, registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 parent_return_id uuid,
 received_quantity numeric(14,4), warehouse_id uuid, movement_id uuid,
 received_by uuid, reception_operation_id uuid, received_at timestamptz, reception_note text,
 criterion jsonb,
 measured_quantity numeric(14,4), measured_unit text, measure_factor numeric(18,6), measure_method text, measured_by uuid,
 quantified_by uuid, quantification_operation_id uuid, quantified_at timestamptz,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CONSTRAINT inventory_delivery_returns_textos CHECK((note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000)
  AND (reception_note IS NULL OR length(btrim(reception_note)) BETWEEN 1 AND 1000)),
 CONSTRAINT inventory_delivery_returns_recibido CHECK(received_quantity IS NULL OR (received_quantity>0 AND received_quantity<=quantity)),
 CONSTRAINT inventory_delivery_returns_criterio CHECK(criterion IS NULL OR jsonb_typeof(criterion)='object'),
 CONSTRAINT inventory_delivery_returns_medicion CHECK(measured_quantity IS NULL OR (measured_quantity>0 AND measure_factor>0
  AND length(btrim(measured_unit)) BETWEEN 1 AND 40 AND measure_method IN ('conteo','pesaje','volumen') AND measured_by IS NOT NULL
  AND received_quantity=round(measured_quantity*measure_factor,4))),
 CONSTRAINT inventory_delivery_returns_estado CHECK(
  (status='registrada' AND received_by IS NULL AND reception_operation_id IS NULL AND received_at IS NULL AND reception_note IS NULL
    AND movement_id IS NULL AND received_quantity IS NULL AND warehouse_id IS NULL AND measured_quantity IS NULL AND criterion IS NULL AND quantified_by IS NULL)
  OR (status='sin_cuantificar' AND received_by IS NOT NULL AND reception_operation_id IS NOT NULL AND received_at IS NOT NULL AND reception_note IS NOT NULL
    AND movement_id IS NULL AND received_quantity IS NULL AND warehouse_id IS NULL AND measured_quantity IS NULL AND quantified_by IS NULL)
  OR (status='recibida' AND received_by IS NOT NULL AND reception_operation_id IS NOT NULL AND received_at IS NOT NULL AND movement_id IS NOT NULL
    AND received_quantity IS NOT NULL AND warehouse_id IS NOT NULL AND measured_quantity IS NOT NULL)),
 CONSTRAINT inventory_delivery_returns_cuantificacion CHECK((quantified_by IS NULL)=(quantification_operation_id IS NULL)
  AND (quantified_by IS NULL)=(quantified_at IS NULL)),
 CONSTRAINT inventory_delivery_returns_resto CHECK(parent_return_id IS NULL OR parent_return_id<>id),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,movement_id),
 FOREIGN KEY(laboratory_id,delivery_movement_id) REFERENCES public.inventory_delivery_custody(laboratory_id,delivery_movement_id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,parent_return_id) REFERENCES public.inventory_delivery_returns(laboratory_id,id),
 FOREIGN KEY(laboratory_id,measured_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,registered_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,received_by,reception_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,quantified_by,quantification_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_delivery_returns_delivery ON public.inventory_delivery_returns(laboratory_id,delivery_movement_id);
CREATE INDEX inventory_delivery_returns_parent ON public.inventory_delivery_returns(laboratory_id,parent_return_id) WHERE parent_return_id IS NOT NULL;

CREATE FUNCTION public.inventory_guard_delivery_return() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m record; p record;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'delivery returns are not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.parent_return_id IS NULL THEN
   IF NEW.status<>'registrada' OR NEW.revision<>1 THEN RAISE EXCEPTION 'a return starts registered'; END IF;
  ELSE
   -- Resto de una cuantificación parcial: ya se recibió físicamente con su madre y sigue sin cuantificar.
   SELECT * INTO p FROM public.inventory_delivery_returns x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.parent_return_id;
   IF p.status IS DISTINCT FROM 'sin_cuantificar' OR NEW.status<>'sin_cuantificar' OR NEW.revision<>1 OR NEW.quantity>=p.quantity
    OR ROW(NEW.delivery_movement_id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.unit)
     IS DISTINCT FROM ROW(p.delivery_movement_id,p.order_id,p.work_id,p.sku_id,p.lot_id,p.unit)
    OR ROW(NEW.received_by,NEW.reception_operation_id,NEW.received_at,NEW.reception_note)
     IS DISTINCT FROM ROW(p.received_by,p.reception_operation_id,p.received_at,p.reception_note)
   THEN RAISE EXCEPTION 'a partial quantification remainder mirrors its return'; END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.inventory_delivery_custody c WHERE c.laboratory_id=NEW.laboratory_id AND c.delivery_movement_id=NEW.delivery_movement_id
    AND (c.order_id,c.work_id,c.sku_id,c.lot_id,c.unit)=(NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.unit))
  THEN RAISE EXCEPTION 'a return mirrors its delivery'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.delivery_movement_id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.lot_id,NEW.unit,NEW.quantity,NEW.note,
   NEW.registered_by,NEW.operation_id,NEW.registered_at,NEW.parent_return_id)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.delivery_movement_id,OLD.order_id,OLD.work_id,OLD.sku_id,OLD.lot_id,OLD.unit,OLD.quantity,OLD.note,
   OLD.registered_by,OLD.operation_id,OLD.registered_at,OLD.parent_return_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='recibida'
  OR NOT ((OLD.status='registrada' AND NEW.status IN ('recibida','sin_cuantificar')) OR (OLD.status='sin_cuantificar' AND NEW.status='recibida'))
 THEN RAISE EXCEPTION 'return transition not allowed'; END IF;
 IF OLD.status='sin_cuantificar' AND (ROW(NEW.received_by,NEW.reception_operation_id,NEW.received_at,NEW.reception_note)
   IS DISTINCT FROM ROW(OLD.received_by,OLD.reception_operation_id,OLD.received_at,OLD.reception_note) OR NEW.quantified_by IS NULL)
 THEN RAISE EXCEPTION 'quantifying keeps the physical reception'; END IF;
 IF NEW.status='recibida' THEN
  SELECT x.movement_type,x.quantity,x.sku_id,x.lot_id,x.warehouse_id,x.work_id,x.order_id INTO m
   FROM public.stock_movements x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.movement_id;
  IF m.movement_type IS DISTINCT FROM 'devolucion' OR m.quantity IS DISTINCT FROM NEW.received_quantity OR m.sku_id IS DISTINCT FROM NEW.sku_id
   OR m.lot_id IS DISTINCT FROM NEW.lot_id OR m.warehouse_id IS DISTINCT FROM NEW.warehouse_id OR m.work_id IS DISTINCT FROM NEW.work_id
   OR m.order_id IS DISTINCT FROM NEW.order_id
  THEN RAISE EXCEPTION 'a reception mirrors its movement'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_delivery_return() FROM PUBLIC;
CREATE TRIGGER inventory_guard_delivery_return BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_delivery_returns
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_delivery_return();

-- Al confirmar: una devolución con restos quedó recibida y lo medido más sus restos suman lo que registró.
CREATE FUNCTION public.inventory_return_split_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE madre uuid; p record; restos numeric;
BEGIN
 madre:=coalesce(NEW.parent_return_id,NEW.id);
 SELECT * INTO p FROM public.inventory_delivery_returns x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=madre;
 SELECT sum(h.quantity) INTO restos FROM public.inventory_delivery_returns h WHERE h.laboratory_id=NEW.laboratory_id AND h.parent_return_id=madre;
 IF restos IS NOT NULL AND (p.status<>'recibida' OR p.received_quantity+restos<>p.quantity) THEN
  RAISE EXCEPTION 'a partial quantification splits its return exactly (%)',madre;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_return_split_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_return_split_consistency AFTER INSERT OR UPDATE ON public.inventory_delivery_returns
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_return_split_consistency();

-- 5. Bitácora de la custodia (append-only): cada cambio de estado con su cantidad, su origen, su causa y su autor -----------
--    · por_resolver: asignado → pendiente al corregir o retirar el trabajo (cause);
--    · conservado: pendiente → asignado por una evaluación apta (041);
--    · consumido, perdido, devolucion_registrada, no_apto: salen de lo asignado o de lo pendiente (source). El consumido
--      asignado es un consumo registrado (consumption_id); el pendiente, lo usado en la versión anterior del trabajo;
--    · devolucion_recibida / devolucion_faltante: la devolución registrada se recibe o no aparece (vuelve a pendiente);
--    · devuelto_up: asignado → devuelto, con su movimiento de devolución (movement_id), por la devolución por UP;
--    · baja: no apto dado de baja (041).
CREATE TABLE public.inventory_custody_entries (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 delivery_movement_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('por_resolver','conservado','consumido','perdido','devolucion_registrada','devolucion_recibida',
  'devolucion_faltante','no_apto','baja','devuelto_up')),
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 source text CHECK(source IS NULL OR source IN ('asignado','pendiente')),
 cause text CHECK(cause IS NULL OR cause IN ('correccion','retiro')),
 work_revision bigint,
 return_id uuid, movement_id uuid, consumption_id uuid, evaluation_id uuid, disposal_id uuid,
 reason_catalog text NOT NULL DEFAULT 'motivos_merma' CHECK(reason_catalog='motivos_merma'), reason_code text,
 criterion jsonb CHECK(criterion IS NULL OR jsonb_typeof(criterion)='object'),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT inventory_custody_entries_causa CHECK((kind='por_resolver')=(cause IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_origen CHECK((kind IN ('consumido','perdido','devolucion_registrada','no_apto'))=(source IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_motivo CHECK((kind IN ('perdido','baja'))=(reason_code IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_devolucion CHECK((kind IN ('devolucion_registrada','devolucion_recibida','devolucion_faltante'))=(return_id IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_devuelto_up CHECK((kind='devuelto_up')=(movement_id IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_consumo CHECK(consumption_id IS NULL OR kind='consumido'),
 CONSTRAINT inventory_custody_entries_consumo_asignado CHECK(kind<>'consumido' OR (source='asignado')=(consumption_id IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_evaluacion CHECK((kind IN ('conservado','no_apto'))=(evaluation_id IS NOT NULL)),
 CONSTRAINT inventory_custody_entries_baja CHECK((kind='baja')=(disposal_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,delivery_movement_id) REFERENCES public.inventory_delivery_custody(laboratory_id,delivery_movement_id),
 FOREIGN KEY(laboratory_id,return_id) REFERENCES public.inventory_delivery_returns(laboratory_id,id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,consumption_id) REFERENCES public.inventory_consumptions(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reason_catalog,reason_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_custody_entries_delivery ON public.inventory_custody_entries(laboratory_id,delivery_movement_id,created_at);
CREATE INDEX inventory_custody_entries_consumption ON public.inventory_custody_entries(laboratory_id,consumption_id) WHERE consumption_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_custody_entries_movement ON public.inventory_custody_entries(laboratory_id,movement_id) WHERE movement_id IS NOT NULL;
CREATE TRIGGER immutable_inventory_custody_entry BEFORE UPDATE OR DELETE ON public.inventory_custody_entries FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Un «consumido» con registro de consumo refleja ese consumo desde la custodia: misma entrega, trabajo y lote, sin excederlo.
CREATE FUNCTION public.inventory_guard_custody_consumption() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE k record; x record; usado numeric;
BEGIN
 SELECT work_id,lot_id INTO k FROM public.inventory_delivery_custody WHERE laboratory_id=NEW.laboratory_id AND delivery_movement_id=NEW.delivery_movement_id;
 SELECT work_id,lot_id,quantity,delivery_movement_id INTO x FROM public.inventory_consumptions WHERE laboratory_id=NEW.laboratory_id AND id=NEW.consumption_id;
 IF x.work_id IS DISTINCT FROM k.work_id OR x.lot_id IS DISTINCT FROM k.lot_id OR x.delivery_movement_id IS DISTINCT FROM NEW.delivery_movement_id THEN
  RAISE EXCEPTION 'a consumed custody entry must reference a custody consumption of the same delivery';
 END IF;
 SELECT coalesce(sum(quantity),0) INTO usado FROM public.inventory_custody_entries WHERE laboratory_id=NEW.laboratory_id AND consumption_id=NEW.consumption_id;
 IF usado+NEW.quantity>x.quantity THEN RAISE EXCEPTION 'consumed custody entries cannot exceed their consumption'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_custody_consumption() FROM PUBLIC;
CREATE TRIGGER inventory_guard_custody_consumption BEFORE INSERT ON public.inventory_custody_entries
 FOR EACH ROW WHEN (NEW.consumption_id IS NOT NULL) EXECUTE FUNCTION public.inventory_guard_custody_consumption();

-- Un «devuelto por UP» refleja su movimiento de devolución: mismo trabajo y lote, la misma cantidad.
CREATE FUNCTION public.inventory_guard_custody_return() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE k record; m record;
BEGIN
 SELECT order_id,work_id,sku_id,lot_id INTO k FROM public.inventory_delivery_custody WHERE laboratory_id=NEW.laboratory_id AND delivery_movement_id=NEW.delivery_movement_id;
 SELECT movement_type,order_id,work_id,sku_id,lot_id,quantity INTO m FROM public.stock_movements WHERE laboratory_id=NEW.laboratory_id AND id=NEW.movement_id;
 IF m.movement_type IS DISTINCT FROM 'devolucion' OR ROW(m.order_id,m.work_id,m.sku_id,m.lot_id) IS DISTINCT FROM ROW(k.order_id,k.work_id,k.sku_id,k.lot_id)
  OR m.quantity IS DISTINCT FROM NEW.quantity
 THEN RAISE EXCEPTION 'a return by unit mirrors its return movement'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_custody_return() FROM PUBLIC;
CREATE TRIGGER inventory_guard_custody_return BEFORE INSERT ON public.inventory_custody_entries
 FOR EACH ROW WHEN (NEW.movement_id IS NOT NULL) EXECUTE FUNCTION public.inventory_guard_custody_return();

-- Un consumo desde la custodia queda reflejado por completo en su custodia al confirmar (sin consumos sueltos).
CREATE FUNCTION public.inventory_custody_consumption_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE n numeric;
BEGIN
 IF NEW.delivery_movement_id IS NULL THEN RETURN NULL; END IF;
 SELECT coalesce(sum(quantity),0) INTO n FROM public.inventory_custody_entries WHERE laboratory_id=NEW.laboratory_id AND consumption_id=NEW.id;
 IF n<>NEW.quantity THEN RAISE EXCEPTION 'custody consumption disagrees with its custody entries (%)',NEW.id; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_custody_consumption_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_custody_consumption_consistency AFTER INSERT ON public.inventory_consumptions
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_custody_consumption_consistency();

-- Toda devolución al almacén viene de una entrega: de una devolución registrada (recibida) o de una devolución por UP. Así
-- ninguna devolución crea existencia sin material entregado detrás.
CREATE FUNCTION public.inventory_return_movement_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF (SELECT count(*) FROM public.inventory_delivery_returns r WHERE r.laboratory_id=NEW.laboratory_id AND r.movement_id=NEW.id)
   +(SELECT count(*) FROM public.inventory_custody_entries e WHERE e.laboratory_id=NEW.laboratory_id AND e.movement_id=NEW.id)<>1
 THEN RAISE EXCEPTION 'a return movement comes from exactly one delivered material return (%)',NEW.id; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_return_movement_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_return_movement_consistency AFTER INSERT ON public.stock_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.movement_type='devolucion') EXECUTE FUNCTION public.inventory_return_movement_consistency();

-- 6. Cobertura provisional al corregir: parte de la demanda corregida que cubre material por resolver todavía con el trabajo
--    (no se reserva otra vez). Baja al conservarlo (se confirma) o al no conservarlo (se reserva lo que falte).
CREATE TABLE public.inventory_work_material_coverage (
 laboratory_id uuid NOT NULL, work_id uuid NOT NULL, sku_id uuid NOT NULL, order_id uuid NOT NULL,
 work_revision bigint NOT NULL CHECK(work_revision>0),
 demand numeric(14,4) NOT NULL CHECK(demand>=0),
 provisional numeric(14,4) NOT NULL CHECK(provisional>=0 AND provisional<=demand),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,work_id,sku_id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,sku_id) REFERENCES public.skus(laboratory_id,id)
);
CREATE FUNCTION public.inventory_guard_coverage() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'material coverage is not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.revision<>1 THEN RAISE EXCEPTION 'coverage starts at revision 1'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.work_id,NEW.sku_id,NEW.order_id) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.work_id,OLD.sku_id,OLD.order_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.work_revision<OLD.work_revision
 THEN RAISE EXCEPTION 'coverage transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_coverage() FROM PUBLIC;
CREATE TRIGGER inventory_guard_coverage BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_work_material_coverage
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_coverage();

-- 7. Coherencia al confirmar: la custodia es la suma de su bitácora, coincide con sus devoluciones, y la cobertura provisional
--    no excede lo que sigue por resolver.
CREATE FUNCTION public.inventory_custody_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d uuid; w uuid; s uuid; c record; e record; x record;
BEGIN
 IF TG_TABLE_NAME='inventory_delivery_custody' THEN d:=NEW.delivery_movement_id; w:=NEW.work_id; s:=NEW.sku_id;
 ELSIF TG_TABLE_NAME='inventory_delivery_returns' THEN d:=NEW.delivery_movement_id;
 ELSIF TG_TABLE_NAME='inventory_work_material_coverage' THEN w:=NEW.work_id; s:=NEW.sku_id;
 ELSE RETURN NULL;
 END IF;
 IF d IS NOT NULL THEN
  SELECT * INTO c FROM public.inventory_delivery_custody k WHERE k.laboratory_id=NEW.laboratory_id AND k.delivery_movement_id=d;
  SELECT coalesce(sum(quantity) FILTER (WHERE kind='por_resolver'),0) AS por_resolver,coalesce(sum(quantity) FILTER (WHERE kind='conservado'),0) AS conservado,
    coalesce(sum(quantity) FILTER (WHERE kind='consumido'),0) AS consumido,coalesce(sum(quantity) FILTER (WHERE kind='perdido'),0) AS perdido,
    coalesce(sum(quantity) FILTER (WHERE kind='devolucion_registrada'),0) AS registrada,coalesce(sum(quantity) FILTER (WHERE kind='devolucion_recibida'),0) AS recibida,
    coalesce(sum(quantity) FILTER (WHERE kind='devolucion_faltante'),0) AS faltante,coalesce(sum(quantity) FILTER (WHERE kind='no_apto'),0) AS no_apto,
    coalesce(sum(quantity) FILTER (WHERE kind='baja'),0) AS baja,coalesce(sum(quantity) FILTER (WHERE kind='devuelto_up'),0) AS devuelto_up,
    coalesce(sum(quantity) FILTER (WHERE source='asignado'),0) AS de_asignado,coalesce(sum(quantity) FILTER (WHERE source='pendiente'),0) AS de_pendiente
   INTO e FROM public.inventory_custody_entries y WHERE y.laboratory_id=NEW.laboratory_id AND y.delivery_movement_id=d;
  IF c.assigned<>c.delivered-e.por_resolver+e.conservado-e.devuelto_up-e.de_asignado
   OR c.pending<>e.por_resolver-e.conservado-e.de_pendiente+e.faltante
   OR c.in_return<>e.registrada-e.recibida-e.faltante OR c.returned<>e.recibida+e.devuelto_up OR c.consumed<>e.consumido OR c.lost<>e.perdido
   OR c.rejected<>e.no_apto-e.baja OR c.written_off<>e.baja
  THEN RAISE EXCEPTION 'delivery custody disagrees with its entries (%)',d; END IF;
  SELECT coalesce(sum(r.quantity) FILTER (WHERE r.status IN ('registrada','sin_cuantificar')),0) AS en_curso,
    coalesce(sum(r.received_quantity) FILTER (WHERE r.status='recibida'),0) AS recibida
   INTO x FROM public.inventory_delivery_returns r WHERE r.laboratory_id=NEW.laboratory_id AND r.delivery_movement_id=d;
  IF c.in_return<>x.en_curso OR c.returned<>x.recibida+e.devuelto_up THEN RAISE EXCEPTION 'delivery custody disagrees with its returns (%)',d; END IF;
 END IF;
 IF w IS NOT NULL AND EXISTS(SELECT 1 FROM public.inventory_work_material_coverage cv WHERE cv.laboratory_id=NEW.laboratory_id AND cv.work_id=w AND cv.sku_id=s
   AND cv.provisional>(SELECT coalesce(sum(k.pending),0) FROM public.inventory_delivery_custody k WHERE k.laboratory_id=cv.laboratory_id AND k.work_id=cv.work_id AND k.sku_id=cv.sku_id))
 THEN RAISE EXCEPTION 'provisional coverage exceeds the material still to resolve (%)',w; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_custody_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_custody_consistency AFTER INSERT OR UPDATE ON public.inventory_delivery_custody
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_custody_consistency();
CREATE CONSTRAINT TRIGGER inventory_custody_consistency AFTER INSERT OR UPDATE ON public.inventory_delivery_returns
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_custody_consistency();
CREATE CONSTRAINT TRIGGER inventory_custody_consistency AFTER INSERT OR UPDATE ON public.inventory_work_material_coverage
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_custody_consistency();

-- 8. Consumo inutilizado por un retrabajo que obliga a rehacer: conserva el consumo (historia y costo) y deja de satisfacer
--    la demanda. Solo sobre lo consumido en la versión vigente del trabajo (la fija la base), nunca más que eso.
CREATE TABLE public.inventory_consumption_inutilizations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 order_id uuid NOT NULL, work_id uuid NOT NULL, sku_id uuid NOT NULL, unit text NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 work_revision bigint NOT NULL CHECK(work_revision>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 rework_id uuid,
 additional_quantity numeric(14,4) CHECK(additional_quantity IS NULL OR additional_quantity>=0),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,rework_id) REFERENCES public.reworks(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_consumption_inutilizations_work ON public.inventory_consumption_inutilizations(laboratory_id,work_id,sku_id);
CREATE TRIGGER immutable_inventory_consumption_inutilization BEFORE UPDATE OR DELETE ON public.inventory_consumption_inutilizations
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.inventory_guard_inutilization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE consumido numeric; previo numeric;
BEGIN
 NEW.work_revision := (SELECT w.work_revision FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id);
 SELECT coalesce(sum(quantity),0) INTO consumido FROM public.inventory_consumptions
  WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND sku_id=NEW.sku_id AND work_revision=NEW.work_revision;
 SELECT coalesce(sum(quantity),0) INTO previo FROM public.inventory_consumption_inutilizations
  WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND sku_id=NEW.sku_id AND work_revision=NEW.work_revision;
 IF previo+NEW.quantity>consumido THEN RAISE EXCEPTION 'cannot inutilize more than the work consumed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_inutilization() FROM PUBLIC;
CREATE TRIGGER inventory_guard_inutilization BEFORE INSERT ON public.inventory_consumption_inutilizations
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_inutilization();

-- 9. Consumo que satisface la demanda vigente de un artículo en un trabajo: lo consumido en la versión vigente del trabajo
--    menos lo inutilizado en ella. Lo perdido, lo dado de baja y lo consumido en una versión anterior conservan su costo
--    (042, cargos de material) sin cubrirla.
CREATE FUNCTION public.inventory_satisfied_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT sum(co.quantity) FROM public.inventory_consumptions co WHERE co.laboratory_id=lab AND co.work_id=work AND co.sku_id=sku
     AND co.work_revision=w.work_revision),0)
   -coalesce((SELECT sum(i.quantity) FROM public.inventory_consumption_inutilizations i WHERE i.laboratory_id=lab AND i.work_id=work AND i.sku_id=sku
     AND i.work_revision=w.work_revision),0)
 FROM public.works w WHERE w.laboratory_id=lab AND w.id=work
$$;

-- 10. Comandos y privilegios del runtime (src/privilegios/040_custodia_produccion.js).
INSERT INTO public.commands(name) VALUES ('resolverMaterialEntregado'),('recibirDevolucion'),('cuantificarDevolucion'),('inutilizarConsumo');
GRANT SELECT,INSERT ON public.inventory_delivery_custody,public.inventory_delivery_returns,public.inventory_custody_entries,
 public.inventory_work_material_coverage,public.inventory_consumption_inutilizations TO innovatech_api;
GRANT UPDATE(assigned,pending,in_return,returned,consumed,lost,rejected,written_off,revision,updated_at) ON public.inventory_delivery_custody TO innovatech_api;
GRANT UPDATE(status,received_quantity,warehouse_id,movement_id,received_by,reception_operation_id,received_at,reception_note,criterion,
 measured_quantity,measured_unit,measure_factor,measure_method,measured_by,quantified_by,quantification_operation_id,quantified_at,revision)
 ON public.inventory_delivery_returns TO innovatech_api;
GRANT UPDATE(work_revision,demand,provisional,revision,updated_at) ON public.inventory_work_material_coverage TO innovatech_api;
