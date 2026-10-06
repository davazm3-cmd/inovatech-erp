-- 026: módulo Inventarios del tablero (almacenes, catálogo, existencias por estado, movimientos trazables,
-- merma, conteos, retenciones y recall de lote, consumo por unidad de producción, unidades abiertas,
-- reorden, proveedores, compras y costeo).
--
-- Principios (además de los de 019):
--  (1) El libro mayor heredado (stock_movements, 006) sigue siendo la ÚNICA fuente de los saldos: toda existencia cambia
--      por un movimiento. Las tablas de este módulo NO alteran el esquema heredado: lo amplían con hechos que referencian
--      cada movimiento (transferencias, mermas, consumos, ajustes de conteo y recepciones contra OC). Los tipos heredados
--      bastan: una transferencia es un par de movimientos 'ajuste' (salida y entrada) ligados por inventory_transfers; una
--      baja es un movimiento 'merma'; el consumo y la devolución por UP usan 'consumo'/'devolucion' con orden y trabajo.
--  (2) La recepción, el surtido y la cuarentena de eventos heredados no se duplican. La recepción contra OC escribe la
--      misma cabecera (stock_receptions) y los mismos movimientos 'recepcion' que la recepción general, con las mismas
--      reglas de lote (016), y se liga a la OC con tablas nuevas.
--  (3) El estado de una existencia se DERIVA: caducado por fecha (zona del laboratorio), retenido por una retención
--      activa (cuarentena, bloqueo, dañado) o disponible. Una retención no mueve stock; impide surtir o consumir el lote,
--      también desde el surtido heredado (disparador inventory_guard_held_issue sobre stock_movements).
--  (4) Políticas no confirmadas (método de costeo, ventana de caducidad, umbrales de reorden, aprobación de conteos y
--      compras) son configuración versionada (src/ajustes/inventarios.js). Sin configuración vigente: 409
--      CONFIGURACION_PENDIENTE en los comandos y el indicador como no disponible en las consultas.
--  (5) warehouses y skus siguen protegidos (el runtime solo los lee): su alta, edición y desactivación pasan por las
--      funciones SECURITY DEFINER de esta migración, que comprueban en la base la operación reservada y el permiso.

-- 1. Autoridad común de las funciones controladas del módulo: operación reservada por uno de los comandos admitidos,
--    actor activo y alguno de los permisos con alcance laboratorio (directo o por rol).
CREATE FUNCTION public.inventory_require_authority(lab uuid,actor uuid,operation uuid,commands text[],permissions text[]) RETURNS text
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cmd text;
BEGIN
 IF lab IS NULL OR actor IS NULL OR operation IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: argumentos nulos'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active FOR SHARE)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 SELECT o.command INTO cmd FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.status IS NULL;
 IF cmd IS NULL OR NOT (cmd=ANY(commands)) THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission=ANY(permissions) AND g.scope='laboratorio')
  AND NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=actor AND p.permission=ANY(permissions) AND p.scope='laboratorio')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: requiere % con alcance laboratorio',array_to_string(permissions,' o '); END IF;
 RETURN cmd;
END $$;
REVOKE ALL ON FUNCTION public.inventory_require_authority(uuid,uuid,uuid,text[],text[]) FROM PUBLIC;

-- Disparador genérico de datos editables del módulo: columnas de identidad (TG_ARGV) inmutables y revisión +1.
CREATE FUNCTION public.inventory_guard_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE k text; n jsonb:=to_jsonb(NEW); o jsonb:=to_jsonb(OLD);
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'inventory records are not deleted'; END IF;
 FOREACH k IN ARRAY TG_ARGV LOOP
  IF n->k IS DISTINCT FROM o->k THEN RAISE EXCEPTION 'inventory identity is immutable (%)',k; END IF;
 END LOOP;
 IF (n->>'revision')::bigint IS DISTINCT FROM (o->>'revision')::bigint+1 THEN RAISE EXCEPTION 'inventory revision must increase by one'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_revision() FROM PUBLIC;

-- 2. Almacenes: perfil editable (tipo, sede, dirección) y ubicaciones internas. La fila de warehouses sigue protegida.
CREATE TABLE public.inventory_warehouse_profiles (
 laboratory_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('materiales','produccion','salida','cuarentena','otro')),
 site_id uuid,
 address text CHECK(address IS NULL OR length(btrim(address)) BETWEEN 1 AND 300),
 description text CHECK(description IS NULL OR length(btrim(description)) BETWEEN 1 AND 500),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,warehouse_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id)
);
CREATE TRIGGER inventory_guard_revision BEFORE UPDATE OR DELETE ON public.inventory_warehouse_profiles
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_revision('laboratory_id','warehouse_id');

CREATE TABLE public.inventory_locations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, warehouse_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$'),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 120),
 active boolean NOT NULL DEFAULT true, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,warehouse_id,code), UNIQUE(laboratory_id,warehouse_id,id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id)
);
CREATE TRIGGER inventory_guard_revision BEFORE UPDATE OR DELETE ON public.inventory_locations
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_revision('laboratory_id','id','warehouse_id','code','created_at');

-- Ubicación asignada a un lote dentro de un almacén. Es un puntero informativo: no es stock ni cambia saldos.
CREATE TABLE public.inventory_lot_locations (
 laboratory_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL, location_id uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,lot_id,warehouse_id),
 FOREIGN KEY(laboratory_id,lot_id) REFERENCES public.stock_lots(laboratory_id,id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,warehouse_id,location_id) REFERENCES public.inventory_locations(laboratory_id,warehouse_id,id),
 FOREIGN KEY(laboratory_id,updated_by) REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER inventory_guard_revision BEFORE UPDATE OR DELETE ON public.inventory_lot_locations
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_revision('laboratory_id','lot_id','warehouse_id');

-- 3. Proveedores (datos maestros). El tiempo de entrega es un dato del proveedor, no una regla de negocio.
CREATE TABLE public.inventory_suppliers (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
 category_catalog text NOT NULL DEFAULT 'categorias_inventario' CHECK(category_catalog='categorias_inventario'),
 category_code text,
 contact_name text CHECK(contact_name IS NULL OR length(btrim(contact_name)) BETWEEN 1 AND 160),
 email text CHECK(email IS NULL OR email ~ '^[^@\s]{1,64}@[^@\s]{1,190}$'),
 phone text CHECK(phone IS NULL OR length(btrim(phone)) BETWEEN 1 AND 40),
 lead_time_days integer CHECK(lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365),
 rating text CHECK(rating IS NULL OR rating IN ('A','B','C')),
 notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 1000),
 active boolean NOT NULL DEFAULT true, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,category_catalog,category_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code)
);
CREATE TRIGGER inventory_guard_revision BEFORE UPDATE OR DELETE ON public.inventory_suppliers
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_revision('laboratory_id','id','code','created_at');

-- 4. Perfil del artículo (1:1 con skus): categoría, presentación de compra con factor a la unidad de existencia,
--    almacenamiento, costo de referencia (estándar), proveedor habitual y rendimiento por unidad física.
CREATE TABLE public.inventory_sku_profiles (
 laboratory_id uuid NOT NULL, sku_id uuid NOT NULL,
 category_catalog text NOT NULL DEFAULT 'categorias_inventario' CHECK(category_catalog='categorias_inventario'),
 category_code text,
 presentation text CHECK(presentation IS NULL OR length(btrim(presentation)) BETWEEN 1 AND 160),
 storage text CHECK(storage IS NULL OR length(btrim(storage)) BETWEEN 1 AND 160),
 purchase_unit text CHECK(purchase_unit IS NULL OR length(btrim(purchase_unit)) BETWEEN 1 AND 40),
 purchase_factor numeric(14,4) CHECK(purchase_factor IS NULL OR purchase_factor>0),
 reference_cost numeric(14,4) CHECK(reference_cost IS NULL OR reference_cost>=0),
 default_supplier_id uuid,
 yield_per_unit numeric(14,4) CHECK(yield_per_unit IS NULL OR yield_per_unit>0),
 yield_label text CHECK(yield_label IS NULL OR length(btrim(yield_label)) BETWEEN 1 AND 60),
 photo_key text CHECK(photo_key IS NULL OR photo_key ~ '^[a-z]{1,20}$'),
 notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 1000),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((purchase_unit IS NULL)=(purchase_factor IS NULL)),
 CHECK((yield_per_unit IS NULL)=(yield_label IS NULL)),
 PRIMARY KEY(laboratory_id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id) REFERENCES public.skus(laboratory_id,id),
 FOREIGN KEY(laboratory_id,category_catalog,category_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,default_supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id)
);
CREATE TRIGGER inventory_guard_revision BEFORE UPDATE OR DELETE ON public.inventory_sku_profiles
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_revision('laboratory_id','sku_id');

-- 5. Recall de lote: caso con motivo y severidad. Abrirlo retiene el lote en todos los almacenes; cerrarlo libera el lote
--    o da de baja su existencia (decisión registrada). Los afectados se derivan del libro mayor (surtido/consumo por orden).
CREATE TABLE public.inventory_recalls (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 lot_id uuid NOT NULL, sku_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 severity text NOT NULL CHECK(severity IN ('baja','media','alta')),
 status text NOT NULL DEFAULT 'abierto' CHECK(status IN ('abierto','cerrado')),
 resolution text CHECK(resolution IS NULL OR resolution IN ('liberado','baja')),
 resolution_note text CHECK(resolution_note IS NULL OR length(btrim(resolution_note)) BETWEEN 1 AND 1000),
 opened_by uuid NOT NULL, operation_id uuid NOT NULL, opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 closed_by uuid, closed_at timestamptz, close_operation_id uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='cerrado')=(closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_operation_id IS NOT NULL AND resolution IS NOT NULL AND resolution_note IS NOT NULL)),
 CHECK(status='cerrado' OR (closed_at IS NULL AND closed_by IS NULL AND close_operation_id IS NULL AND resolution IS NULL AND resolution_note IS NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,opened_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,closed_by,close_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE UNIQUE INDEX inventory_recalls_one_open ON public.inventory_recalls(laboratory_id,lot_id) WHERE status='abierto';
CREATE FUNCTION public.inventory_guard_recall() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status='cerrado' OR NEW.status<>'cerrado'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.lot_id,NEW.sku_id,NEW.reason,NEW.severity,NEW.opened_by,NEW.operation_id,NEW.opened_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.lot_id,OLD.sku_id,OLD.reason,OLD.severity,OLD.opened_by,OLD.operation_id,OLD.opened_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'recall transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_recall() FROM PUBLIC;
CREATE TRIGGER inventory_guard_recall BEFORE UPDATE OR DELETE ON public.inventory_recalls FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_recall();

-- 6. Retenciones de lote (cuarentena, bloqueo, dañado). No mueven stock. warehouse_id NULL = todos los almacenes.
--    Se liberan una sola vez, con motivo; el historial queda completo.
CREATE TABLE public.inventory_lot_holds (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 lot_id uuid NOT NULL, sku_id uuid NOT NULL, warehouse_id uuid,
 kind text NOT NULL CHECK(kind IN ('cuarentena','bloqueo','danado')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 recall_id uuid,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 released_at timestamptz, released_by uuid, release_reason text CHECK(release_reason IS NULL OR length(btrim(release_reason)) BETWEEN 1 AND 500),
 release_operation_id uuid,
 CHECK((released_at IS NULL)=(released_by IS NULL) AND (released_at IS NULL)=(release_reason IS NULL) AND (released_at IS NULL)=(release_operation_id IS NULL)),
 CHECK(recall_id IS NULL OR kind='bloqueo'),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recall_id) REFERENCES public.inventory_recalls(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,released_by,release_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_lot_holds_active ON public.inventory_lot_holds(laboratory_id,lot_id) WHERE released_at IS NULL;
CREATE INDEX inventory_lot_holds_recall ON public.inventory_lot_holds(laboratory_id,recall_id) WHERE recall_id IS NOT NULL;
CREATE FUNCTION public.inventory_guard_hold() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.released_at IS NOT NULL OR NEW.released_at IS NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.lot_id,NEW.sku_id,NEW.warehouse_id,NEW.kind,NEW.reason,NEW.recall_id,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.lot_id,OLD.sku_id,OLD.warehouse_id,OLD.kind,OLD.reason,OLD.recall_id,OLD.created_by,OLD.operation_id,OLD.created_at)
 THEN RAISE EXCEPTION 'lot holds are append-only; a hold is released once'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_hold() FROM PUBLIC;
CREATE TRIGGER inventory_guard_hold BEFORE UPDATE OR DELETE ON public.inventory_lot_holds FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_hold();

-- Última defensa en la base: ningún surtido ni consumo (salidas a una orden) sale de un lote retenido, venga del comando
-- que venga (incluido el surtido heredado). Merma y ajuste siguen permitidos (dar de baja o corregir un lote retenido).
CREATE FUNCTION public.inventory_guard_held_issue() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.quantity<0 AND NEW.movement_type IN ('surtido','consumo') AND EXISTS(SELECT 1 FROM public.inventory_lot_holds h
   WHERE h.laboratory_id=NEW.laboratory_id AND h.lot_id=NEW.lot_id AND h.released_at IS NULL AND (h.warehouse_id IS NULL OR h.warehouse_id=NEW.warehouse_id))
 THEN RAISE EXCEPTION USING ERRCODE='P0I01', MESSAGE='LOTE_RETENIDO: el lote tiene una retención activa (cuarentena, bloqueo o dañado)'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_held_issue() FROM PUBLIC;
CREATE TRIGGER inventory_guard_held_issue BEFORE INSERT ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_held_issue();
COMMENT ON TRIGGER inventory_guard_held_issue ON public.stock_movements IS 'Rechaza surtido/consumo de lotes retenidos (026). No altera el esquema ni los tipos del libro mayor.';
-- Lecturas por lote y por trabajo sobre el libro mayor (kardex de lote, consumo por UP). Solo índices.
CREATE INDEX inventory_stock_movements_lot ON public.stock_movements(laboratory_id,lot_id,created_at);
CREATE INDEX inventory_stock_movements_work ON public.stock_movements(laboratory_id,work_id) WHERE work_id IS NOT NULL;

-- 7. Transferencias entre almacenes: par de movimientos 'ajuste' (salida negativa en origen, entrada positiva en destino)
--    del mismo lote y cantidad, ligados aquí. Inmutable. purpose='apertura_unidad' cuando abre una unidad física.
CREATE TABLE public.inventory_transfers (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, unit text NOT NULL,
 from_warehouse_id uuid NOT NULL, to_warehouse_id uuid NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 out_movement_id uuid NOT NULL, in_movement_id uuid NOT NULL,
 purpose text NOT NULL DEFAULT 'traspaso' CHECK(purpose IN ('traspaso','apertura_unidad')),
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(to_warehouse_id<>from_warehouse_id), CHECK(out_movement_id<>in_movement_id),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,out_movement_id), UNIQUE(laboratory_id,in_movement_id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,from_warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,to_warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,out_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,in_movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_transfers_lot ON public.inventory_transfers(laboratory_id,lot_id);
CREATE TRIGGER immutable_inventory_transfer BEFORE UPDATE OR DELETE ON public.inventory_transfers FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 8. Unidades abiertas (rendimiento): una unidad física (p. ej. un disco) se abre en un almacén de proceso; sus fracciones se
--    atribuyen a UP como consumo y, al cerrarla, el remanente se registra como merma. capacity = piezas por unidad.
CREATE TABLE public.inventory_open_units (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, unit text NOT NULL, warehouse_id uuid NOT NULL, transfer_id uuid,
 capacity numeric(14,4) NOT NULL CHECK(capacity>0), yield_label text NOT NULL CHECK(length(btrim(yield_label)) BETWEEN 1 AND 60),
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','cerrada')),
 machine text CHECK(machine IS NULL OR length(btrim(machine)) BETWEEN 1 AND 120),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 opened_by uuid NOT NULL, operation_id uuid NOT NULL, opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 closed_by uuid, closed_at timestamptz, close_operation_id uuid,
 close_note text CHECK(close_note IS NULL OR length(btrim(close_note)) BETWEEN 1 AND 1000),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='cerrada')=(closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_operation_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,transfer_id) REFERENCES public.inventory_transfers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,opened_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,closed_by,close_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_open_units_status ON public.inventory_open_units(laboratory_id,status);
CREATE FUNCTION public.inventory_guard_open_unit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status='cerrada' OR NEW.status<>'cerrada'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.sku_id,NEW.lot_id,NEW.unit,NEW.warehouse_id,NEW.transfer_id,NEW.capacity,NEW.yield_label,NEW.machine,NEW.note,NEW.opened_by,NEW.operation_id,NEW.opened_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.sku_id,OLD.lot_id,OLD.unit,OLD.warehouse_id,OLD.transfer_id,OLD.capacity,OLD.yield_label,OLD.machine,OLD.note,OLD.opened_by,OLD.operation_id,OLD.opened_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'open unit transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_open_unit() FROM PUBLIC;
CREATE TRIGGER inventory_guard_open_unit BEFORE UPDATE OR DELETE ON public.inventory_open_units FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_open_unit();

-- 9. Mermas y bajas: cada una es un movimiento 'merma' (negativo) con su motivo del catálogo técnico motivos_merma.
--    Etapa (estación), responsable (personal), orden/UP, recall y unidad abierta son referencias estructuradas.
CREATE TABLE public.inventory_losses (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 movement_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('merma','baja')),
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL, unit text NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 reason_catalog text NOT NULL DEFAULT 'motivos_merma' CHECK(reason_catalog='motivos_merma'), reason_code text NOT NULL,
 station_id uuid, staff_id uuid, order_id uuid, production_unit_id uuid, recall_id uuid, open_unit_id uuid,
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,movement_id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reason_catalog,reason_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,production_unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recall_id) REFERENCES public.inventory_recalls(laboratory_id,id),
 FOREIGN KEY(laboratory_id,open_unit_id) REFERENCES public.inventory_open_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_losses_recent ON public.inventory_losses(laboratory_id,created_at DESC);
CREATE INDEX inventory_losses_lot ON public.inventory_losses(laboratory_id,lot_id);
CREATE TRIGGER immutable_inventory_loss BEFORE UPDATE OR DELETE ON public.inventory_losses FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 10. Consumo y devolución por unidad de producción: movimientos 'consumo' (negativo) y 'devolucion' (positivo) con
--     orden y trabajo; la UP es la del trabajo (production_units.work_id). Un consumo se aplica primero a la reserva
--     abierta del trabajo para ese SKU (applied_to_reservation); el resto es consumo adicional sobre existencia libre.
CREATE TABLE public.inventory_consumptions (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 movement_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('consumo','devolucion')),
 order_id uuid NOT NULL, work_id uuid NOT NULL, production_unit_id uuid,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL, unit text NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 reservation_id uuid,
 applied_to_reservation numeric(14,4) NOT NULL DEFAULT 0 CHECK(applied_to_reservation>=0 AND applied_to_reservation<=quantity),
 station_id uuid, staff_id uuid, rework_id uuid, open_unit_id uuid,
 pieces numeric(14,4) CHECK(pieces IS NULL OR pieces>0),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(kind='consumo' OR (applied_to_reservation=0 AND open_unit_id IS NULL AND pieces IS NULL)),
 CHECK(reservation_id IS NOT NULL OR applied_to_reservation=0),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,movement_id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,production_unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reservation_id) REFERENCES public.stock_reservations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,rework_id) REFERENCES public.reworks(laboratory_id,id),
 FOREIGN KEY(laboratory_id,open_unit_id) REFERENCES public.inventory_open_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_consumptions_work ON public.inventory_consumptions(laboratory_id,work_id);
CREATE INDEX inventory_consumptions_lot ON public.inventory_consumptions(laboratory_id,lot_id);
CREATE INDEX inventory_consumptions_open_unit ON public.inventory_consumptions(laboratory_id,open_unit_id) WHERE open_unit_id IS NOT NULL;
CREATE TRIGGER immutable_inventory_consumption BEFORE UPDATE OR DELETE ON public.inventory_consumptions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 11. Conteos cíclicos: cabecera y líneas por lote. La cantidad del sistema se toma del saldo (no se captura); la
--     diferencia se mide contra el saldo al momento de contar. La aprobación genera movimientos 'ajuste' por línea.
CREATE TABLE public.inventory_counts (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 warehouse_id uuid NOT NULL,
 scope text NOT NULL CHECK(scope IN ('almacen','articulo','lote','movil')),
 blind boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'abierto' CHECK(status IN ('abierto','en_revision','aprobado','rechazado','cancelado')),
 notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 submitted_by uuid, submitted_at timestamptz,
 decided_by uuid, decided_at timestamptz, decision_note text CHECK(decision_note IS NULL OR length(btrim(decision_note)) BETWEEN 1 AND 1000),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((submitted_at IS NULL)=(submitted_by IS NULL)), CHECK((decided_at IS NULL)=(decided_by IS NULL)),
 CHECK(status IN ('abierto','cancelado') OR submitted_at IS NOT NULL),
 CHECK(status NOT IN ('aprobado','rechazado','cancelado') OR decided_at IS NOT NULL),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,id,warehouse_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,submitted_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,decided_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX inventory_counts_status ON public.inventory_counts(laboratory_id,status,created_at DESC);
CREATE FUNCTION public.inventory_guard_count() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('aprobado','rechazado','cancelado')
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.warehouse_id,NEW.scope,NEW.blind,NEW.notes,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.warehouse_id,OLD.scope,OLD.blind,OLD.notes,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierto' AND NEW.status IN ('en_revision','aprobado','cancelado'))
   OR (OLD.status='en_revision' AND NEW.status IN ('aprobado','rechazado')))
 THEN RAISE EXCEPTION 'count transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_count() FROM PUBLIC;
CREATE TRIGGER inventory_guard_count BEFORE UPDATE OR DELETE ON public.inventory_counts FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_count();

CREATE TABLE public.inventory_count_lines (
 laboratory_id uuid NOT NULL, count_id uuid NOT NULL, line integer NOT NULL CHECK(line>0),
 warehouse_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL, unit text NOT NULL,
 expected_qty numeric(14,4) NOT NULL CHECK(expected_qty>=0),
 counted_qty numeric(14,4) CHECK(counted_qty IS NULL OR counted_qty>=0),
 book_qty_at_count numeric(14,4) CHECK(book_qty_at_count IS NULL OR book_qty_at_count>=0),
 counted_by uuid, counted_at timestamptz,
 adjustment_movement_id uuid,
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 500),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((counted_qty IS NULL)=(book_qty_at_count IS NULL) AND (counted_qty IS NULL)=(counted_at IS NULL) AND (counted_at IS NULL)=(counted_by IS NULL)),
 CHECK(adjustment_movement_id IS NULL OR counted_qty IS NOT NULL),
 PRIMARY KEY(laboratory_id,count_id,line), UNIQUE(laboratory_id,count_id,lot_id),
 FOREIGN KEY(laboratory_id,count_id,warehouse_id) REFERENCES public.inventory_counts(laboratory_id,id,warehouse_id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,counted_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,adjustment_movement_id) REFERENCES public.stock_movements(laboratory_id,id)
);
CREATE INDEX inventory_count_lines_lot ON public.inventory_count_lines(laboratory_id,lot_id);
CREATE FUNCTION public.inventory_guard_count_line() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.adjustment_movement_id IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.count_id,NEW.line,NEW.warehouse_id,NEW.sku_id,NEW.lot_id,NEW.unit,NEW.expected_qty)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.count_id,OLD.line,OLD.warehouse_id,OLD.sku_id,OLD.lot_id,OLD.unit,OLD.expected_qty)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'count line identity is immutable; an adjusted line is closed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_count_line() FROM PUBLIC;
CREATE TRIGGER inventory_guard_count_line BEFORE UPDATE OR DELETE ON public.inventory_count_lines FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_count_line();

-- 12. Puntos de reorden por artículo y almacén (mínimo = punto de reorden, máximo = existencia objetivo). Son datos
--     maestros del laboratorio; los umbrales de la clasificación (crítico) son configuración versionada.
CREATE TABLE public.inventory_reorder_points (
 laboratory_id uuid NOT NULL, sku_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 min_qty numeric(14,4) NOT NULL CHECK(min_qty>=0), max_qty numeric(14,4) NOT NULL CHECK(max_qty>0),
 active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(max_qty>=min_qty),
 PRIMARY KEY(laboratory_id,sku_id,warehouse_id),
 FOREIGN KEY(laboratory_id,sku_id) REFERENCES public.skus(laboratory_id,id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,updated_by) REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER inventory_guard_revision BEFORE UPDATE OR DELETE ON public.inventory_reorder_points
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_revision('laboratory_id','sku_id','warehouse_id');

-- 13. Compras: solicitud (un artículo) → cotizaciones de proveedores → selección y aprobación → orden de compra (OC) con
--     líneas → envío (registro; este entorno no envía correo) → recepción contra OC (parcial o total) → cierre.
CREATE TABLE public.inventory_purchase_requests (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 sku_id uuid NOT NULL, unit text NOT NULL, warehouse_id uuid NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 origin text NOT NULL CHECK(origin IN ('manual','reorden')),
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','en_aprobacion','aprobada','rechazada','cancelada','convertida')),
 selected_quote_id uuid,
 requested_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decided_by uuid, decided_at timestamptz, decision_note text CHECK(decision_note IS NULL OR length(btrim(decision_note)) BETWEEN 1 AND 500),
 purchase_order_id uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((decided_at IS NULL)=(decided_by IS NULL)),
 CHECK(status NOT IN ('en_aprobacion','aprobada','convertida') OR selected_quote_id IS NOT NULL),
 CHECK((status='convertida')=(purchase_order_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requested_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,decided_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX inventory_purchase_requests_status ON public.inventory_purchase_requests(laboratory_id,status,created_at DESC);

CREATE TABLE public.inventory_purchase_quotes (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, request_id uuid NOT NULL, supplier_id uuid NOT NULL,
 unit_cost numeric(14,4) NOT NULL CHECK(unit_cost>=0),
 lead_time_days integer CHECK(lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365),
 valid_until date,
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,request_id,id), UNIQUE(laboratory_id,request_id,supplier_id),
 FOREIGN KEY(laboratory_id,request_id) REFERENCES public.inventory_purchase_requests(laboratory_id,id),
 FOREIGN KEY(laboratory_id,supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_inventory_quote BEFORE UPDATE OR DELETE ON public.inventory_purchase_quotes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
ALTER TABLE public.inventory_purchase_requests ADD FOREIGN KEY(laboratory_id,id,selected_quote_id)
 REFERENCES public.inventory_purchase_quotes(laboratory_id,request_id,id);

CREATE TABLE public.inventory_purchase_orders (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 supplier_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'borrador' CHECK(status IN ('borrador','enviada','parcial','recibida','cerrada','cancelada')),
 expected_date date,
 notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 sent_by uuid, sent_at timestamptz,
 cancelled_by uuid, cancelled_at timestamptz, cancel_reason text CHECK(cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500),
 closed_by uuid, closed_at timestamptz, close_reason text CHECK(close_reason IS NULL OR length(btrim(close_reason)) BETWEEN 1 AND 500),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((sent_at IS NULL)=(sent_by IS NULL)), CHECK(status IN ('borrador','cancelada') OR sent_at IS NOT NULL),
 CHECK((status='cancelada')=(cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL)),
 CHECK((status='cerrada')=(closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_reason IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,sent_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,cancelled_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,closed_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX inventory_purchase_orders_status ON public.inventory_purchase_orders(laboratory_id,status,created_at DESC);
ALTER TABLE public.inventory_purchase_requests ADD FOREIGN KEY(laboratory_id,purchase_order_id)
 REFERENCES public.inventory_purchase_orders(laboratory_id,id);
CREATE FUNCTION public.inventory_guard_purchase_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('rechazada','cancelada','convertida')
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.sku_id,NEW.unit,NEW.warehouse_id,NEW.quantity,NEW.origin,NEW.reason,NEW.requested_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.sku_id,OLD.unit,OLD.warehouse_id,OLD.quantity,OLD.origin,OLD.reason,OLD.requested_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status
   OR (OLD.status='abierta' AND NEW.status IN ('en_aprobacion','aprobada','cancelada'))
   OR (OLD.status='en_aprobacion' AND NEW.status IN ('aprobada','rechazada','abierta','cancelada'))
   OR (OLD.status='aprobada' AND NEW.status IN ('convertida','cancelada')))
 THEN RAISE EXCEPTION 'purchase request transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_purchase_request() FROM PUBLIC;
CREATE TRIGGER inventory_guard_purchase_request BEFORE UPDATE OR DELETE ON public.inventory_purchase_requests FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_purchase_request();
CREATE FUNCTION public.inventory_guard_purchase_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('recibida','cerrada','cancelada')
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.supplier_id,NEW.warehouse_id,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.supplier_id,OLD.warehouse_id,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status
   OR (OLD.status='borrador' AND NEW.status IN ('enviada','cancelada'))
   OR (OLD.status='enviada' AND NEW.status IN ('parcial','recibida','cancelada'))
   OR (OLD.status='parcial' AND NEW.status IN ('recibida','cerrada')))
 THEN RAISE EXCEPTION 'purchase order transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_purchase_order() FROM PUBLIC;
CREATE TRIGGER inventory_guard_purchase_order BEFORE UPDATE OR DELETE ON public.inventory_purchase_orders FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_purchase_order();

CREATE TABLE public.inventory_purchase_order_lines (
 laboratory_id uuid NOT NULL, purchase_order_id uuid NOT NULL, line integer NOT NULL CHECK(line>0),
 sku_id uuid NOT NULL, unit text NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0), unit_cost numeric(14,4) NOT NULL CHECK(unit_cost>=0),
 received_qty numeric(14,4) NOT NULL DEFAULT 0 CHECK(received_qty>=0),
 PRIMARY KEY(laboratory_id,purchase_order_id,line), UNIQUE(laboratory_id,purchase_order_id,sku_id),
 FOREIGN KEY(laboratory_id,purchase_order_id) REFERENCES public.inventory_purchase_orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit)
);
CREATE INDEX inventory_purchase_order_lines_sku ON public.inventory_purchase_order_lines(laboratory_id,sku_id);
CREATE FUNCTION public.inventory_guard_purchase_line() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.received_qty<OLD.received_qty
  OR ROW(NEW.laboratory_id,NEW.purchase_order_id,NEW.line,NEW.sku_id,NEW.unit,NEW.quantity,NEW.unit_cost)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.purchase_order_id,OLD.line,OLD.sku_id,OLD.unit,OLD.quantity,OLD.unit_cost)
 THEN RAISE EXCEPTION 'purchase order lines only accumulate receptions'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_purchase_line() FROM PUBLIC;
CREATE TRIGGER inventory_guard_purchase_line BEFORE UPDATE OR DELETE ON public.inventory_purchase_order_lines FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_purchase_line();

-- Recepción contra OC: misma cabecera heredada (stock_receptions) y sus movimientos 'recepcion', ligados a la OC.
-- El costo unitario de la línea de OC queda como costo de entrada del movimiento (base del costeo).
CREATE TABLE public.inventory_purchase_receipts (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, purchase_order_id uuid NOT NULL, reception_id uuid NOT NULL,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,reception_id), UNIQUE(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,purchase_order_id) REFERENCES public.inventory_purchase_orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reception_id) REFERENCES public.stock_receptions(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_inventory_purchase_receipt BEFORE UPDATE OR DELETE ON public.inventory_purchase_receipts FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.inventory_purchase_receipt_lines (
 laboratory_id uuid NOT NULL, receipt_id uuid NOT NULL, line integer NOT NULL CHECK(line>0),
 purchase_order_id uuid NOT NULL, po_line integer NOT NULL, movement_id uuid NOT NULL,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0), unit_cost numeric(14,4) NOT NULL CHECK(unit_cost>=0),
 PRIMARY KEY(laboratory_id,receipt_id,line), UNIQUE(laboratory_id,movement_id),
 FOREIGN KEY(laboratory_id,receipt_id,purchase_order_id) REFERENCES public.inventory_purchase_receipts(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,purchase_order_id,po_line) REFERENCES public.inventory_purchase_order_lines(laboratory_id,purchase_order_id,line),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id)
);
CREATE INDEX inventory_purchase_receipt_lines_lot ON public.inventory_purchase_receipt_lines(laboratory_id,lot_id);
CREATE TRIGGER immutable_inventory_purchase_receipt_line BEFORE UPDATE OR DELETE ON public.inventory_purchase_receipt_lines FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 14. Acciones sobre reservas heredadas (cancelación con motivo; protección de faltantes cuando ya hay existencia libre).
--     La reserva conserva su contrato de 006 (solo avanzan fulfilled y status); aquí queda quién, cuándo y por qué.
CREATE TABLE public.inventory_reservation_actions (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, reservation_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('cancelada','protegida')),
 previous_status text NOT NULL CHECK(previous_status IN ('reservada','faltante')),
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(action<>'cancelada' OR reason IS NOT NULL),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reservation_id) REFERENCES public.stock_reservations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_reservation_actions_reservation ON public.inventory_reservation_actions(laboratory_id,reservation_id);
CREATE TRIGGER immutable_inventory_reservation_action BEFORE UPDATE OR DELETE ON public.inventory_reservation_actions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 15. Rutas controladas de escritura sobre warehouses y skus (tablas protegidas de 006). Validan en la base la autoridad,
--     el formato y las reglas de desactivación; la identidad (código, unidad) no cambia una vez creada.
CREATE FUNCTION public.inventory_save_warehouse(actor uuid,operation uuid,target uuid,new_code text,new_name text,make_active boolean)
RETURNS TABLE(created boolean,changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cur public.warehouses;
BEGIN
 PERFORM public.inventory_require_authority(lab,actor,operation,ARRAY['guardarAlmacen','cambiarEstadoAlmacen'],ARRAY['inventario.configurar','configuracion.gestionar']);
 IF target IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 120 OR make_active IS NULL
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: almacén, nombre (1 a 120) y estado son obligatorios'; END IF;
 SELECT * INTO cur FROM public.warehouses w WHERE w.laboratory_id=lab AND w.id=target FOR UPDATE;
 IF NOT FOUND THEN
  IF new_code IS NULL OR new_code !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$' THEN RAISE EXCEPTION 'DATOS_INVALIDOS: código de almacén inválido'; END IF;
  IF EXISTS(SELECT 1 FROM public.warehouses w WHERE w.laboratory_id=lab AND w.code=new_code) THEN RAISE EXCEPTION 'CODIGO_DUPLICADO: ya existe un almacén con el código %',new_code; END IF;
  INSERT INTO public.warehouses(laboratory_id,id,code,display_name,active) VALUES(lab,target,new_code,btrim(new_name),make_active);
  RETURN QUERY SELECT true,true; RETURN;
 END IF;
 IF new_code IS NOT NULL AND new_code IS DISTINCT FROM cur.code THEN RAISE EXCEPTION 'CODIGO_INMUTABLE: el código del almacén no cambia'; END IF;
 IF cur.active AND NOT make_active THEN
  IF EXISTS(SELECT 1 FROM public.stock_balances b WHERE b.laboratory_id=lab AND b.warehouse_id=target AND b.on_hand>0)
  THEN RAISE EXCEPTION 'ALMACEN_CON_EXISTENCIA: el almacén tiene existencia; transfiérala o dela de baja antes de desactivarlo'; END IF;
  IF EXISTS(SELECT 1 FROM public.stock_reservations r WHERE r.laboratory_id=lab AND r.warehouse_id=target AND r.status IN ('reservada','faltante'))
  THEN RAISE EXCEPTION 'ALMACEN_CON_RESERVAS: el almacén tiene reservas abiertas'; END IF;
  IF EXISTS(SELECT 1 FROM public.inventory_purchase_orders o WHERE o.laboratory_id=lab AND o.warehouse_id=target AND o.status IN ('borrador','enviada','parcial'))
  THEN RAISE EXCEPTION 'ALMACEN_CON_COMPRAS: el almacén es destino de órdenes de compra abiertas'; END IF;
 END IF;
 IF cur.display_name IS DISTINCT FROM btrim(new_name) OR cur.active IS DISTINCT FROM make_active THEN
  UPDATE public.warehouses w SET display_name=btrim(new_name),active=make_active WHERE w.laboratory_id=lab AND w.id=target;
  RETURN QUERY SELECT false,true; RETURN;
 END IF;
 RETURN QUERY SELECT false,false;
END $$;

CREATE FUNCTION public.inventory_save_sku(actor uuid,operation uuid,target uuid,new_code text,new_name text,new_unit text,make_active boolean)
RETURNS TABLE(created boolean,changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cur public.skus;
BEGIN
 PERFORM public.inventory_require_authority(lab,actor,operation,ARRAY['guardarArticulo','cambiarEstadoArticulo'],ARRAY['inventario.configurar']);
 IF target IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 160 OR make_active IS NULL
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: artículo, nombre (1 a 160) y estado son obligatorios'; END IF;
 SELECT * INTO cur FROM public.skus s WHERE s.laboratory_id=lab AND s.id=target FOR UPDATE;
 IF NOT FOUND THEN
  IF new_code IS NULL OR new_code !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$' THEN RAISE EXCEPTION 'DATOS_INVALIDOS: código de artículo inválido'; END IF;
  IF new_unit IS NULL OR NOT EXISTS(SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key='unidades' AND t.code=new_unit AND t.active)
  THEN RAISE EXCEPTION 'UNIDAD_INVALIDA: la unidad no existe o está inactiva en el catálogo de unidades'; END IF;
  IF EXISTS(SELECT 1 FROM public.skus s WHERE s.laboratory_id=lab AND s.code=new_code) THEN RAISE EXCEPTION 'CODIGO_DUPLICADO: ya existe un artículo con el código %',new_code; END IF;
  INSERT INTO public.skus(laboratory_id,id,code,display_name,unit,active) VALUES(lab,target,new_code,btrim(new_name),new_unit,make_active);
  RETURN QUERY SELECT true,true; RETURN;
 END IF;
 IF new_code IS NOT NULL AND new_code IS DISTINCT FROM cur.code THEN RAISE EXCEPTION 'CODIGO_INMUTABLE: el código del artículo no cambia'; END IF;
 IF new_unit IS NOT NULL AND new_unit IS DISTINCT FROM cur.unit THEN RAISE EXCEPTION 'UNIDAD_INMUTABLE: la unidad de existencia no cambia (movimientos y recetas la fijan)'; END IF;
 IF cur.active AND NOT make_active THEN
  IF EXISTS(SELECT 1 FROM public.stock_balances b WHERE b.laboratory_id=lab AND b.sku_id=target AND b.on_hand>0)
  THEN RAISE EXCEPTION 'ARTICULO_CON_EXISTENCIA: el artículo tiene existencia'; END IF;
  IF EXISTS(SELECT 1 FROM public.stock_reservations r WHERE r.laboratory_id=lab AND r.sku_id=target AND r.status IN ('reservada','faltante'))
  THEN RAISE EXCEPTION 'ARTICULO_CON_RESERVAS: el artículo tiene reservas abiertas'; END IF;
  IF EXISTS(SELECT 1 FROM public.recipes rc JOIN public.recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
     =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version) WHERE rc.laboratory_id=lab AND l.sku_id=target)
  THEN RAISE EXCEPTION 'ARTICULO_EN_RECETA: el artículo forma parte de una receta vigente'; END IF;
  IF EXISTS(SELECT 1 FROM public.inventory_purchase_order_lines pl JOIN public.inventory_purchase_orders o ON (o.laboratory_id,o.id)=(pl.laboratory_id,pl.purchase_order_id)
     WHERE pl.laboratory_id=lab AND pl.sku_id=target AND o.status IN ('borrador','enviada','parcial'))
  THEN RAISE EXCEPTION 'ARTICULO_EN_COMPRA: el artículo está en órdenes de compra abiertas'; END IF;
 END IF;
 IF cur.display_name IS DISTINCT FROM btrim(new_name) OR cur.active IS DISTINCT FROM make_active THEN
  UPDATE public.skus s SET display_name=btrim(new_name),active=make_active WHERE s.laboratory_id=lab AND s.id=target;
  RETURN QUERY SELECT false,true; RETURN;
 END IF;
 RETURN QUERY SELECT false,false;
END $$;
DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['inventory_save_warehouse(uuid,uuid,uuid,text,text,boolean)','inventory_save_sku(uuid,uuid,uuid,text,text,text,boolean)'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;

-- 16. Costeo. El método lo fija la configuración versionada `inventario.costeo` (no hay método por defecto):
--      estandar               costo de referencia vigente del artículo (inventory_sku_profiles.reference_cost);
--      promedio_ponderado     promedio móvil por artículo recorriendo el libro mayor en orden; una entrada con costo de
--                             compra lo actualiza; una entrada sin costo (recepción general, devolución, ajuste, traspaso)
--                             entra al promedio vigente o, sin promedio, al costo de referencia;
--      identificado_por_lote  costo de cada lote = promedio de sus entradas con costo de compra; sin compra, referencia.
--     Sin ningún costo conocido el movimiento o el lote queda 'sin_costo' (valor NULL, nunca cero inventado).
CREATE FUNCTION public.inventory_movement_costs(lab uuid,method text)
RETURNS TABLE(movement_id uuid,sku_id uuid,seq bigint,unit_cost numeric,cost_source text,average_after numeric)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r record; cur uuid; qty numeric:=0; avgc numeric; c numeric; src text; n bigint:=0;
BEGIN
 IF method IS NULL THEN RETURN; END IF; -- sin método vigente: sin costos (nunca un método por defecto)
 IF method='estandar' THEN
  RETURN QUERY SELECT m.id,m.sku_id,row_number() OVER (ORDER BY m.sku_id,m.created_at,m.id),p.reference_cost::numeric,
   CASE WHEN p.reference_cost IS NULL THEN 'sin_costo' ELSE 'estandar' END,p.reference_cost::numeric
   FROM public.stock_movements m LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(m.laboratory_id,m.sku_id)
   WHERE m.laboratory_id=lab;
 ELSIF method='identificado_por_lote' THEN
  RETURN QUERY SELECT m.id,m.sku_id,row_number() OVER (ORDER BY m.sku_id,m.created_at,m.id),lc.unit_cost,lc.cost_source,lc.unit_cost
   FROM public.stock_movements m JOIN public.inventory_lot_costs(lab,method) lc ON lc.lot_id=m.lot_id WHERE m.laboratory_id=lab;
 ELSIF method='promedio_ponderado' THEN
  FOR r IN SELECT m.id,m.sku_id,m.quantity,rl.unit_cost AS in_cost,p.reference_cost::numeric AS reference_cost
    FROM public.stock_movements m
    LEFT JOIN public.inventory_purchase_receipt_lines rl ON (rl.laboratory_id,rl.movement_id)=(m.laboratory_id,m.id)
    LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(m.laboratory_id,m.sku_id)
    WHERE m.laboratory_id=lab ORDER BY m.sku_id,m.created_at,m.id LOOP
   IF cur IS DISTINCT FROM r.sku_id THEN cur:=r.sku_id; qty:=0; avgc:=NULL; END IF;
   IF r.quantity>0 THEN
    c:=coalesce(r.in_cost,avgc,r.reference_cost);
    src:=CASE WHEN r.in_cost IS NOT NULL THEN 'compra' WHEN avgc IS NOT NULL THEN 'promedio' WHEN r.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END;
    IF c IS NOT NULL THEN
     avgc:=CASE WHEN avgc IS NULL OR qty<=0 THEN c ELSE round((qty*avgc+r.quantity*c)/(qty+r.quantity),6) END;
    END IF;
   ELSE
    c:=coalesce(avgc,r.reference_cost);
    src:=CASE WHEN avgc IS NOT NULL THEN 'promedio' WHEN r.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END;
   END IF;
   qty:=qty+r.quantity; n:=n+1;
   movement_id:=r.id; sku_id:=r.sku_id; seq:=n; unit_cost:=round(c,4); cost_source:=src; average_after:=round(avgc,4);
   RETURN NEXT;
  END LOOP;
 ELSE RAISE EXCEPTION 'METODO_COSTEO_INVALIDO: %',method;
 END IF;
END $$;

CREATE FUNCTION public.inventory_lot_costs(lab uuid,method text)
RETURNS TABLE(lot_id uuid,sku_id uuid,unit_cost numeric,cost_source text)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF method IS NULL THEN RETURN; END IF;
 IF method='estandar' THEN
  RETURN QUERY SELECT l.id,l.sku_id,p.reference_cost::numeric,CASE WHEN p.reference_cost IS NULL THEN 'sin_costo' ELSE 'estandar' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=lab;
 ELSIF method='identificado_por_lote' THEN
  RETURN QUERY SELECT l.id,l.sku_id,coalesce(x.cost,p.reference_cost::numeric),
   CASE WHEN x.cost IS NOT NULL THEN 'compra' WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
   LEFT JOIN LATERAL (SELECT round(sum(rl.quantity*rl.unit_cost)/nullif(sum(rl.quantity),0),4) AS cost FROM public.inventory_purchase_receipt_lines rl
    WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id=l.id) x ON true
   WHERE l.laboratory_id=lab;
 ELSIF method='promedio_ponderado' THEN
  RETURN QUERY SELECT l.id,l.sku_id,coalesce(a.avg_cost,p.reference_cost::numeric),
   CASE WHEN a.avg_cost IS NOT NULL THEN 'promedio' WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
   FROM public.stock_lots l LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
   LEFT JOIN (SELECT DISTINCT ON (mc.sku_id) mc.sku_id,mc.average_after AS avg_cost FROM public.inventory_movement_costs(lab,method) mc
    ORDER BY mc.sku_id,mc.seq DESC) a ON a.sku_id=l.sku_id
   WHERE l.laboratory_id=lab;
 ELSE RAISE EXCEPTION 'METODO_COSTEO_INVALIDO: %',method;
 END IF;
END $$;
DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['inventory_movement_costs(uuid,text)','inventory_lot_costs(uuid,text)'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;

-- 17. Comandos del módulo (operations.command tiene FK a commands).
INSERT INTO public.commands(name) VALUES
 ('guardarAlmacen'),('cambiarEstadoAlmacen'),('guardarUbicacion'),('asignarUbicacion'),
 ('guardarArticulo'),('cambiarEstadoArticulo'),('guardarProveedor'),
 ('transferirMaterial'),('retenerLote'),('liberarLote'),('registrarMerma'),
 ('consumirMaterial'),('devolverMaterial'),('abrirUnidad'),('atribuirUnidad'),('cerrarUnidad'),
 ('crearConteo'),('registrarConteo'),('enviarConteo'),('decidirConteo'),('cancelarConteo'),('conteoMovil'),
 ('guardarPuntoReorden'),('crearSolicitudCompra'),('registrarCotizacion'),('seleccionarCotizacion'),('decidirSolicitudCompra'),
 ('cancelarSolicitudCompra'),('crearOrdenCompra'),('enviarOrdenCompra'),('cancelarOrdenCompra'),('cerrarOrdenCompra'),('recibirOrdenCompra'),
 ('iniciarRecall'),('cerrarRecall'),('cancelarReserva'),('protegerReservas');

-- 18. Privilegios del runtime (src/privilegios/026_inventarios.js).
GRANT SELECT,INSERT ON public.inventory_warehouse_profiles,public.inventory_locations,public.inventory_lot_locations,
 public.inventory_suppliers,public.inventory_sku_profiles,public.inventory_recalls,public.inventory_lot_holds,
 public.inventory_transfers,public.inventory_open_units,public.inventory_losses,public.inventory_consumptions,
 public.inventory_counts,public.inventory_count_lines,public.inventory_reorder_points,
 public.inventory_purchase_requests,public.inventory_purchase_quotes,public.inventory_purchase_orders,public.inventory_purchase_order_lines,
 public.inventory_purchase_receipts,public.inventory_purchase_receipt_lines,public.inventory_reservation_actions TO innovatech_api;
GRANT UPDATE(kind,site_id,address,description,revision,updated_at) ON public.inventory_warehouse_profiles TO innovatech_api;
GRANT UPDATE(label,active,revision) ON public.inventory_locations TO innovatech_api;
GRANT UPDATE(location_id,revision,updated_by,updated_at) ON public.inventory_lot_locations TO innovatech_api;
GRANT UPDATE(name,category_code,contact_name,email,phone,lead_time_days,rating,notes,active,revision) ON public.inventory_suppliers TO innovatech_api;
GRANT UPDATE(category_code,presentation,storage,purchase_unit,purchase_factor,reference_cost,default_supplier_id,yield_per_unit,yield_label,photo_key,notes,revision,updated_at)
 ON public.inventory_sku_profiles TO innovatech_api;
GRANT UPDATE(status,resolution,resolution_note,closed_by,closed_at,close_operation_id,revision) ON public.inventory_recalls TO innovatech_api;
GRANT UPDATE(released_at,released_by,release_reason,release_operation_id) ON public.inventory_lot_holds TO innovatech_api;
GRANT UPDATE(status,closed_by,closed_at,close_operation_id,close_note,revision) ON public.inventory_open_units TO innovatech_api;
GRANT UPDATE(status,submitted_by,submitted_at,decided_by,decided_at,decision_note,revision) ON public.inventory_counts TO innovatech_api;
GRANT UPDATE(counted_qty,book_qty_at_count,counted_by,counted_at,adjustment_movement_id,note,revision) ON public.inventory_count_lines TO innovatech_api;
GRANT UPDATE(min_qty,max_qty,active,revision,updated_by,updated_at) ON public.inventory_reorder_points TO innovatech_api;
GRANT UPDATE(status,selected_quote_id,decided_by,decided_at,decision_note,purchase_order_id,revision) ON public.inventory_purchase_requests TO innovatech_api;
GRANT UPDATE(status,expected_date,notes,sent_by,sent_at,cancelled_by,cancelled_at,cancel_reason,closed_by,closed_at,close_reason,revision)
 ON public.inventory_purchase_orders TO innovatech_api;
GRANT UPDATE(received_qty) ON public.inventory_purchase_order_lines TO innovatech_api;
