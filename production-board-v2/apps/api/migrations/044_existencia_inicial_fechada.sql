-- 044 · Existencia inicial sintética con fecha. La función de 006/009 crea el almacén principal, los artículos, sus lotes
-- LOTE-SINTETICO-001 con su existencia inicial (recepción) y las recetas, todo con la hora de la inicialización. La historia
-- sintética del perfil erp empieza antes: su existencia inicial tiene que ser el primer hecho de esa historia, no uno de hoy
-- (el saldo, la disponibilidad de cada reserva y el costo promedio se calculan en orden de los hechos). Mismo contenido; solo
-- admite la fecha de la carga (por omisión, la hora actual, como antes). Sin privilegios del runtime: solo el owner la usa.
DROP FUNCTION public.seed_synthetic_inventory(uuid);
CREATE FUNCTION public.seed_synthetic_inventory(lab uuid, loaded_at timestamptz DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE wh uuid; sku record; item record; lot uuid; line record; ts timestamptz := coalesce(loaded_at, clock_timestamp());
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
  INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at,created_at)
  SELECT lab,lot,id,'LOTE-SINTETICO-001',current_date+interval '18 months',ts FROM skus WHERE laboratory_id=lab AND code=sku.code;
  -- Existencia inicial como movimiento de recepción: el saldo nace del libro mayor, no de un UPDATE.
  INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at)
  SELECT lab,gen_random_uuid(),s.id,lot,wh,'recepcion',sku.initial,s.unit,u.id,'Existencia inicial SINTÉTICA (migración 006)',ts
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
REVOKE ALL ON FUNCTION public.seed_synthetic_inventory(uuid,timestamptz) FROM PUBLIC;
