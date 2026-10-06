-- 006: recetas versionadas por variante de catálogo, libro mayor de existencias,
-- reservas, outbox sobre business_events y catálogo de comandos.
-- Todo sintético: sin SKUs, lotes, costos ni proveedores reales.

-- 1. Comandos. `operations` deja de aceptar un único literal y pasa a FK.
CREATE TABLE commands (name text PRIMARY KEY);
INSERT INTO commands(name) VALUES ('enviarOrden'),('surtirMaterial');
ALTER TABLE operations DROP CONSTRAINT operations_command_check;
ALTER TABLE operations ADD CONSTRAINT operations_command_fkey FOREIGN KEY(command) REFERENCES commands(name);
-- El dentista solicitante solo tiene sentido al enviar una orden.
ALTER TABLE operations ALTER COLUMN requesting_dentist_id DROP NOT NULL;
ALTER TABLE operations ADD CONSTRAINT operations_requesting_dentist_by_command
 CHECK((command='enviarOrden')=(requesting_dentist_id IS NOT NULL));
-- Permisos v1 del almacén. La unificación a contextos v2 es el paso 2 del reporte.
INSERT INTO permissions(code) VALUES ('inventario.leer'),('inventario.surtir');

-- 2. Almacenes, SKUs y lotes.
CREATE TABLE warehouses (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(length(trim(code))>0), display_name text NOT NULL,
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code)
);
CREATE TABLE skus (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(length(trim(code))>0), display_name text NOT NULL,
 unit text NOT NULL CHECK(length(trim(unit))>0),
 synthetic boolean NOT NULL CHECK(synthetic), active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 -- Permite que recetas y movimientos fijen la unidad por FK, no por convención.
 UNIQUE(laboratory_id,id,unit)
);
CREATE TABLE stock_lots (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, sku_id uuid NOT NULL,
 code text NOT NULL CHECK(length(trim(code))>0), expires_at date,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,sku_id,code),
 UNIQUE(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,sku_id) REFERENCES skus(laboratory_id,id)
);

-- 3. Recetas: versionadas, inmutables y ligadas a la versión exacta de la variante.
--    La receta puede corregirse (nueva recipe_version) sin cambiar la versión de catálogo,
--    así una orden en curso no recibe CATALOGO_CAMBIO por un material olvidado.
CREATE TABLE recipe_versions (
 laboratory_id uuid NOT NULL, catalog_item_id uuid NOT NULL, catalog_item_version bigint NOT NULL,
 recipe_version bigint NOT NULL CHECK(recipe_version>0),
 reason text NOT NULL CHECK(length(trim(reason))>0), synthetic boolean NOT NULL CHECK(synthetic),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,catalog_item_id,catalog_item_version,recipe_version),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version)
  REFERENCES catalog_item_versions(laboratory_id,item_id,version)
);
-- Puntero a la receta vigente por versión de variante (mismo patrón que catalog_items.current_version).
CREATE TABLE recipes (
 laboratory_id uuid NOT NULL, catalog_item_id uuid NOT NULL, catalog_item_version bigint NOT NULL,
 current_recipe_version bigint NOT NULL,
 PRIMARY KEY(laboratory_id,catalog_item_id,catalog_item_version),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)
  REFERENCES recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version)
);
-- Cantidad por UNA unidad de trabajo; la demanda de la orden es quantity × work_versions.quantity.
CREATE TABLE recipe_lines (
 laboratory_id uuid NOT NULL, catalog_item_id uuid NOT NULL, catalog_item_version bigint NOT NULL,
 recipe_version bigint NOT NULL, line integer NOT NULL CHECK(line>0),
 sku_id uuid NOT NULL, quantity numeric(14,4) NOT NULL CHECK(quantity>0), unit text NOT NULL,
 route_node text, -- nodo de ruta donde se consume; informativo hasta que exista ruta operativa
 PRIMARY KEY(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line),
 UNIQUE(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,sku_id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version)
  REFERENCES catalog_item_versions(laboratory_id,item_id,version),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version,recipe_version)
  REFERENCES recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES skus(laboratory_id,id,unit)
);
CREATE TRIGGER immutable_recipe_version BEFORE UPDATE OR DELETE ON recipe_versions FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable_recipe_line BEFORE UPDATE OR DELETE ON recipe_lines FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- 4. Libro mayor append-only. El saldo se deriva; nunca se edita a mano.
CREATE TABLE stock_movements (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 movement_type text NOT NULL CHECK(movement_type IN ('recepcion','surtido','devolucion','consumo','merma','ajuste')),
 quantity numeric(14,4) NOT NULL CHECK(quantity<>0), unit text NOT NULL,
 -- Signo fijado por tipo: entradas positivas, salidas negativas, ajuste libre.
 CONSTRAINT stock_movements_sign_by_type CHECK((movement_type IN ('recepcion','devolucion') AND quantity>0)
  OR (movement_type IN ('surtido','consumo','merma') AND quantity<0)
  OR movement_type='ajuste'),
 order_id uuid, work_id uuid, actor_id uuid NOT NULL, operation_id uuid,
 source_event_id uuid, reason text, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,source_event_id) REFERENCES business_events(laboratory_id,id),
 CONSTRAINT stock_movements_order_by_type CHECK((movement_type IN ('surtido','consumo','devolucion'))=(order_id IS NOT NULL))
);
CREATE INDEX stock_movements_position ON stock_movements(laboratory_id,sku_id,lot_id,warehouse_id,created_at);
CREATE INDEX stock_movements_order ON stock_movements(laboratory_id,order_id,created_at);
CREATE TRIGGER immutable_stock_movement BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- Saldo físico por (sku, lote, almacén), mantenido solo por el trigger del libro mayor.
CREATE TABLE stock_balances (
 laboratory_id uuid NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 on_hand numeric(14,4) NOT NULL DEFAULT 0 CHECK(on_hand>=0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,sku_id,lot_id,warehouse_id),
 FOREIGN KEY(laboratory_id,sku_id) REFERENCES skus(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES warehouses(laboratory_id,id)
);
-- SECURITY DEFINER: el runtime inserta movimientos; solo el trigger, como owner, toca el saldo.
-- CHECK(on_hand>=0) es la última defensa; el comando debe bloquear y validar antes.
CREATE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 -- UPDATE primero: ON CONFLICT evaluaría CHECK(on_hand>=0) sobre la fila propuesta y
 -- rechazaría toda salida. Sin saldo previo solo puede nacer una entrada positiva.
 UPDATE stock_balances SET on_hand=on_hand+NEW.quantity,updated_at=now()
 WHERE (laboratory_id,sku_id,lot_id,warehouse_id)=(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id);
 IF NOT FOUND THEN
  INSERT INTO stock_balances(laboratory_id,sku_id,lot_id,warehouse_id,on_hand)
  VALUES(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.quantity);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION apply_stock_movement() FROM PUBLIC;
CREATE TRIGGER apply_stock_movement AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();

-- 5. Reservas por orden. No fijan lote: el almacenista elige el lote al surtir.
--    Disponible = Σ on_hand del SKU en el almacén − Σ (quantity−fulfilled) de reservas abiertas.
CREATE TABLE stock_reservations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL, work_id uuid NOT NULL,
 sku_id uuid NOT NULL, warehouse_id uuid NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0), unit text NOT NULL,
 fulfilled numeric(14,4) NOT NULL DEFAULT 0 CHECK(fulfilled>=0 AND fulfilled<=quantity),
 status text NOT NULL CHECK(status IN ('reservada','faltante','surtida','cancelada')),
 source_event_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,work_id,sku_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,source_event_id) REFERENCES business_events(laboratory_id,id)
);
CREATE INDEX stock_reservations_open ON stock_reservations(laboratory_id,sku_id,warehouse_id) WHERE status IN ('reservada','faltante');
CREATE INDEX stock_reservations_order ON stock_reservations(laboratory_id,order_id);
-- Identidad y origen inmutables; solo avanzan fulfilled y status.
CREATE FUNCTION protect_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.work_id,NEW.sku_id,NEW.warehouse_id,NEW.quantity,NEW.unit,NEW.source_event_id,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.work_id,OLD.sku_id,OLD.warehouse_id,OLD.quantity,OLD.unit,OLD.source_event_id,OLD.created_at)
 OR NEW.fulfilled<OLD.fulfilled OR OLD.status IN ('surtida','cancelada') THEN RAISE EXCEPTION 'immutable reservation identity'; END IF;
 NEW.updated_at:=now(); RETURN NEW; END $$;
CREATE TRIGGER protect_reservation BEFORE UPDATE ON stock_reservations FOR EACH ROW EXECUTE FUNCTION protect_reservation();

-- 6. Outbox sobre business_events. Un evento solo puede pasar de no publicado a publicado.
ALTER TABLE business_events
 ADD COLUMN sequence bigint GENERATED BY DEFAULT AS IDENTITY,
 ADD COLUMN schema_version text NOT NULL DEFAULT '1',
 ADD COLUMN published_at timestamptz;
ALTER TABLE business_events ADD CONSTRAINT business_events_sequence_key UNIQUE(sequence);
CREATE INDEX business_events_outbox ON business_events(laboratory_id,sequence) WHERE published_at IS NULL;
DROP TRIGGER immutable_event ON business_events;
CREATE FUNCTION publish_event_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.published_at IS NOT NULL OR NEW.published_at IS NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.actor_id,NEW.operation_id,NEW.type,NEW.revision,NEW.content,NEW.created_at,NEW.sequence,NEW.schema_version)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.actor_id,OLD.operation_id,OLD.type,OLD.revision,OLD.content,OLD.created_at,OLD.sequence,OLD.schema_version)
 THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON business_events FOR EACH ROW EXECUTE FUNCTION publish_event_only();
-- Entregas por consumidor: idempotencia por (evento, consumidor).
CREATE TABLE event_deliveries (
 laboratory_id uuid NOT NULL, event_id uuid NOT NULL, consumer text NOT NULL CHECK(length(trim(consumer))>0),
 outcome jsonb NOT NULL CHECK(jsonb_typeof(outcome)='object'), delivered_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,event_id,consumer),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES business_events(laboratory_id,id)
);
CREATE TRIGGER immutable_delivery BEFORE UPDATE OR DELETE ON event_deliveries FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- 7. Privilegios del runtime. Catálogo de inventario y recetas: solo lectura, con UPDATE
--    nominal para FOR SHARE y trigger que lo niega (mismo patrón que catalog_items).
GRANT SELECT ON commands,warehouses,skus,stock_lots,recipe_versions,recipes,recipe_lines,
 stock_movements,stock_balances,stock_reservations,business_events,event_deliveries TO innovatech_api;
GRANT INSERT ON stock_movements,stock_reservations,event_deliveries TO innovatech_api;
GRANT UPDATE(fulfilled,status,updated_at) ON stock_reservations TO innovatech_api;
GRANT UPDATE(published_at) ON business_events TO innovatech_api;
-- FOR UPDATE sobre saldos exige UPDATE; el trigger impide que el runtime lo use de verdad.
GRANT UPDATE ON stock_balances TO innovatech_api;
CREATE TRIGGER deny_runtime_update BEFORE UPDATE ON stock_balances FOR EACH ROW EXECUTE FUNCTION deny_runtime_mutation();
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['warehouses','skus','stock_lots','recipe_versions','recipes','recipe_lines'] LOOP
 EXECUTE format('GRANT UPDATE ON %I TO innovatech_api',t);
 EXECUTE format('CREATE TRIGGER deny_runtime_update BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION deny_runtime_mutation()',t);
END LOOP; END $$;

-- 8. Semilla sintética. La migración la aplica a laboratorios ya inicializados;
--    seed.js la invoca para bases nuevas. Idempotente por laboratorio; solo owner.
CREATE FUNCTION seed_synthetic_inventory(lab uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE wh uuid; sku record; item record; lot uuid; line record;
 skus_def constant jsonb := '[
  {"code":"SKU-ZIR-DISCO","name":"Disco de zirconio translúcido · SINTÉTICO","unit":"disco","initial":"12"},
  {"code":"SKU-COCR","name":"Aleación CoCr · SINTÉTICO","unit":"g","initial":"500"},
  {"code":"SKU-PORC-OPACA","name":"Porcelana capa opaca · SINTÉTICO","unit":"g","initial":"300"},
  {"code":"SKU-RESINA","name":"Resina acrílica termopolimerizable · SINTÉTICO","unit":"g","initial":"1000"},
  {"code":"SKU-TORNILLO","name":"Tornillo de pilar · SINTÉTICO","unit":"unidad","initial":"40"},
  {"code":"SKU-COLORANTE","name":"Colorante base dentina · SINTÉTICO","unit":"ml","initial":"50"}]';
 -- Receta por categoría (synthetic-v1) y por schema dental; espejo de MATERIALES_NODO del prototipo.
 recipes_def constant jsonb := '[
  {"match":{"category":"fija","schema":"synthetic-v1"},"lines":[{"sku":"SKU-ZIR-DISCO","qty":"1","node":"fresado"},{"sku":"SKU-COLORANTE","qty":"0.2","node":"caracterizacion"}]},
  {"match":{"category":"removible","schema":"synthetic-v1"},"lines":[{"sku":"SKU-RESINA","qty":"20","node":"acrilizado"}]},
  {"match":{"category":"implante","schema":"synthetic-v1"},"lines":[{"sku":"SKU-COCR","qty":"8","node":"colado"},{"sku":"SKU-TORNILLO","qty":"1","node":"montaje"}]},
  {"match":{"schema":"dental-v1/bridge"},"lines":[{"sku":"SKU-COCR","qty":"5","node":"colado"},{"sku":"SKU-PORC-OPACA","qty":"10","node":"estratificacion"},{"sku":"SKU-COLORANTE","qty":"0.2","node":"caracterizacion"}]},
  {"match":{"schema":"dental-v1/total"},"lines":[{"sku":"SKU-RESINA","qty":"20","node":"acrilizado"}]},
  {"match":{"schema":"dental-v1/mixed"},"lines":[{"sku":"SKU-ZIR-DISCO","qty":"1","node":"fresado"}]}]';
 -- ortodoncia, guardas y servicios quedan SIN receta a propósito: ejercitan la demanda vacía.
BEGIN
 IF NOT EXISTS(SELECT 1 FROM laboratory_context WHERE id=lab AND synthetic) THEN RAISE EXCEPTION 'synthetic laboratory required'; END IF;
 IF EXISTS(SELECT 1 FROM warehouses WHERE laboratory_id=lab) THEN RETURN; END IF;
 wh:=gen_random_uuid();
 INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES(lab,wh,'ALMACEN-PRINCIPAL','Almacén principal · SINTÉTICO');
 FOR sku IN SELECT * FROM jsonb_to_recordset(skus_def) AS s(code text,name text,unit text,initial numeric) LOOP
  INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES(lab,gen_random_uuid(),sku.code,sku.name,sku.unit,true);
  lot:=gen_random_uuid();
  INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at)
  SELECT lab,lot,id,'LOTE-SINTETICO-001',current_date+interval '18 months' FROM skus WHERE laboratory_id=lab AND code=sku.code;
  -- Existencia inicial como movimiento de recepción: el saldo nace del libro mayor, no de un UPDATE.
  INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
  SELECT lab,gen_random_uuid(),s.id,lot,wh,'recepcion',sku.initial,s.unit,u.id,'Existencia inicial SINTÉTICA (migración 006)'
  FROM skus s, (SELECT id FROM users WHERE laboratory_id=lab ORDER BY id LIMIT 1) u WHERE s.laboratory_id=lab AND s.code=sku.code;
 END LOOP;
 FOR item IN SELECT i.id,i.category,v.version,v.details_schema_version AS schema FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=lab AND v.synthetic LOOP
  FOR line IN SELECT r.lines FROM jsonb_to_recordset(recipes_def) AS r(match jsonb,lines jsonb)
   WHERE (r.match->>'schema')=item.schema AND (r.match->>'category' IS NULL OR r.match->>'category'=item.category) LIMIT 1 LOOP
   INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic)
   VALUES(lab,item.id,item.version,1,'Receta inicial SINTÉTICA (migración 006)',true);
   INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit,route_node)
   SELECT lab,item.id,item.version,1,l.ordinality,s.id,(l.value->>'qty')::numeric,s.unit,l.value->>'node'
   FROM jsonb_array_elements(line.lines) WITH ORDINALITY AS l(value,ordinality)
   JOIN skus s ON s.laboratory_id=lab AND s.code=l.value->>'sku';
   INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES(lab,item.id,item.version,1);
  END LOOP;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION seed_synthetic_inventory(uuid) FROM PUBLIC;
SELECT seed_synthetic_inventory(id) FROM laboratory_context WHERE synthetic;
