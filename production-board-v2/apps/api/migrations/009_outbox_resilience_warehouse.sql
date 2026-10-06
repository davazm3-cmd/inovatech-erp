-- 009: resiliencia del outbox y almacén determinista.
-- (a) business_events: attempt_count, last_error, quarantined_at. El dispatcher solo toma
--     eventos sin publicar y sin cuarentena; tras 5 fallos el evento entra en cuarentena y
--     espera a un humano. Reanudar = poner quarantined_at en NULL y attempt_count en 0 (owner).
-- (b) El almacén por defecto tiene UUID fijo (config.defaultWarehouseId). En laboratorios
--     SINTÉTICOS cuyo ALMACEN-PRINCIPAL nació con UUID aleatorio en la 006, se re-identifica
--     con los triggers de inmutabilidad suspendidos dentro de esta transacción: cambia solo
--     el identificador del almacén, nunca cantidades, orden ni actores del libro mayor.
ALTER TABLE business_events
 ADD COLUMN attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 ADD COLUMN last_error text,
 ADD COLUMN quarantined_at timestamptz;
DROP INDEX business_events_outbox;
CREATE INDEX business_events_outbox ON business_events(laboratory_id,sequence) WHERE published_at IS NULL AND quarantined_at IS NULL;
-- Identidad y contenido inmutables. Columnas operativas con reglas:
--  published_at: solo NULL → valor. attempt_count/quarantined_at no cambian en eventos publicados.
--  runtime: attempt_count solo crece; quarantined_at solo NULL → valor. Owner puede reanudar.
CREATE OR REPLACE FUNCTION publish_event_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.actor_id,NEW.operation_id,NEW.type,NEW.revision,NEW.content,NEW.created_at,NEW.sequence,NEW.schema_version)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.actor_id,OLD.operation_id,OLD.type,OLD.revision,OLD.content,OLD.created_at,OLD.sequence,OLD.schema_version)
  OR (OLD.published_at IS NOT NULL AND NEW.published_at IS DISTINCT FROM OLD.published_at)
  OR (NEW.published_at IS NOT NULL AND (NEW.attempt_count<>OLD.attempt_count OR NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at))
 THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF current_user='innovatech_api' AND (NEW.attempt_count<OLD.attempt_count OR (OLD.quarantined_at IS NOT NULL AND NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at))
 THEN RAISE EXCEPTION 'runtime cannot requeue events'; END IF;
 RETURN NEW;
END $$;
GRANT UPDATE(attempt_count,last_error,quarantined_at) ON business_events TO innovatech_api;

-- (b) Almacén determinista.
DO $$
DECLARE lab uuid; old uuid; fixed constant uuid:='a1a1a1a1-0000-4000-8000-000000000001';
BEGIN
 FOR lab IN SELECT id FROM laboratory_context WHERE synthetic LOOP
  SELECT id INTO old FROM warehouses WHERE laboratory_id=lab AND code='ALMACEN-PRINCIPAL';
  IF old IS NULL OR old=fixed THEN CONTINUE; END IF;
  INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES(lab,fixed,'ALMACEN-PRINCIPAL-009','Almacén principal · SINTÉTICO');
  ALTER TABLE stock_movements DISABLE TRIGGER immutable_stock_movement;
  ALTER TABLE stock_reservations DISABLE TRIGGER protect_reservation;
  UPDATE stock_movements SET warehouse_id=fixed WHERE laboratory_id=lab AND warehouse_id=old;
  UPDATE stock_balances SET warehouse_id=fixed WHERE laboratory_id=lab AND warehouse_id=old;
  UPDATE stock_reservations SET warehouse_id=fixed WHERE laboratory_id=lab AND warehouse_id=old;
  ALTER TABLE stock_movements ENABLE TRIGGER immutable_stock_movement;
  ALTER TABLE stock_reservations ENABLE TRIGGER protect_reservation;
  DELETE FROM warehouses WHERE laboratory_id=lab AND id=old;
  UPDATE warehouses SET code='ALMACEN-PRINCIPAL' WHERE laboratory_id=lab AND id=fixed;
 END LOOP;
END $$;
-- Bases nuevas: la semilla crea el almacén con el UUID fijo.
CREATE OR REPLACE FUNCTION seed_synthetic_inventory(lab uuid) RETURNS void LANGUAGE plpgsql AS $$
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
 wh:='a1a1a1a1-0000-4000-8000-000000000001'; -- DEFAULT_WAREHOUSE_ID (009)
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
