// Inventario de EJEMPLO del entorno de desarrollo: almacén principal, artículos, sus lotes con la existencia inicial
// (recepción) y las recetas de las variantes de ejemplo. Antes vivía como función en las migraciones 006/009/044; ahora
// solo existe aquí, así que una instalación real no lo trae. Corre como dueño, dentro de la transacción de seed.js, con
// una función temporal (pg_temp) que se descarta al terminar. La existencia inicial lleva la fecha `cargadoEn`: es el
// primer hecho de la historia de ejemplo (src/semillas), no uno de hoy.
import {DEFAULT_WAREHOUSE_ID} from '../config.js';

const FUNCION = `CREATE FUNCTION pg_temp.sembrar_inventario_ejemplo(lab uuid, wh uuid, loaded_at timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE sku record; item record; lot uuid; line record; ts timestamptz := coalesce(loaded_at, clock_timestamp());
 skus_def constant jsonb := '[
  {"code":"SKU-ZIR-DISCO","name":"Disco de zirconio translúcido · SINTÉTICO","unit":"disco","initial":"12"},
  {"code":"SKU-COCR","name":"Aleación CoCr · SINTÉTICO","unit":"g","initial":"500"},
  {"code":"SKU-PORC-OPACA","name":"Porcelana capa opaca · SINTÉTICO","unit":"g","initial":"300"},
  {"code":"SKU-RESINA","name":"Resina acrílica termopolimerizable · SINTÉTICO","unit":"g","initial":"1000"},
  {"code":"SKU-TORNILLO","name":"Tornillo de pilar · SINTÉTICO","unit":"unidad","initial":"40"},
  {"code":"SKU-COLORANTE","name":"Colorante base dentina · SINTÉTICO","unit":"ml","initial":"50"}]';
 -- Receta por categoría (sin-detalles-v1) y por schema dental; espejo de MATERIALES_NODO del prototipo.
 recipes_def constant jsonb := '[
  {"match":{"category":"fija","schema":"sin-detalles-v1"},"lines":[{"sku":"SKU-ZIR-DISCO","qty":"1","node":"fresado"},{"sku":"SKU-COLORANTE","qty":"0.2","node":"caracterizacion"}]},
  {"match":{"category":"removible","schema":"sin-detalles-v1"},"lines":[{"sku":"SKU-RESINA","qty":"20","node":"acrilizado"}]},
  {"match":{"category":"implante","schema":"sin-detalles-v1"},"lines":[{"sku":"SKU-COCR","qty":"8","node":"colado"},{"sku":"SKU-TORNILLO","qty":"1","node":"montaje"}]},
  {"match":{"category":"barras","schema":"sin-detalles-v1"},"lines":[{"sku":"SKU-COCR","qty":"8","node":"colado"},{"sku":"SKU-TORNILLO","qty":"1","node":"montaje"}]},
  {"match":{"schema":"dental-v1/bridge"},"lines":[{"sku":"SKU-COCR","qty":"5","node":"colado"},{"sku":"SKU-PORC-OPACA","qty":"10","node":"estratificacion"},{"sku":"SKU-COLORANTE","qty":"0.2","node":"caracterizacion"}]},
  {"match":{"schema":"dental-v1/total"},"lines":[{"sku":"SKU-RESINA","qty":"20","node":"acrilizado"}]},
  {"match":{"schema":"dental-v1/mixed"},"lines":[{"sku":"SKU-ZIR-DISCO","qty":"1","node":"fresado"}]}]';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM laboratory_context WHERE id=lab AND environment='desarrollo') THEN
  RAISE EXCEPTION 'El inventario de ejemplo solo se siembra en un laboratorio de desarrollo';
 END IF;
 IF EXISTS(SELECT 1 FROM warehouses WHERE laboratory_id=lab) THEN RETURN; END IF;
 INSERT INTO warehouses(laboratory_id,id,code,display_name,is_default) VALUES(lab,wh,'ALMACEN-PRINCIPAL','Almacén principal · SINTÉTICO',true);
 FOR sku IN SELECT * FROM jsonb_to_recordset(skus_def) AS s(code text,name text,unit text,initial numeric) LOOP
  INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES(lab,gen_random_uuid(),sku.code,sku.name,sku.unit,true);
  lot:=gen_random_uuid();
  INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at,created_at)
  SELECT lab,lot,id,'LOTE-SINTETICO-001',current_date+interval '18 months',ts FROM skus WHERE laboratory_id=lab AND code=sku.code;
  -- Existencia inicial como movimiento de recepción: el saldo nace del libro mayor, no de un UPDATE.
  INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at)
  SELECT lab,gen_random_uuid(),s.id,lot,wh,'recepcion',sku.initial,s.unit,u.id,'Existencia inicial de EJEMPLO',ts
  FROM skus s, (SELECT id FROM users WHERE laboratory_id=lab ORDER BY id LIMIT 1) u WHERE s.laboratory_id=lab AND s.code=sku.code;
 END LOOP;
 FOR item IN SELECT i.id,i.category,v.version,v.details_schema_version AS schema FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=lab AND v.synthetic LOOP
  FOR line IN SELECT r.lines FROM jsonb_to_recordset(recipes_def) AS r(match jsonb,lines jsonb)
   WHERE (r.match->>'schema')=item.schema AND (r.match->>'category' IS NULL OR r.match->>'category'=item.category) LIMIT 1 LOOP
   INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)
   VALUES(lab,item.id,item.version,1,'Receta inicial de EJEMPLO',true,'sintetica');
   INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit,route_node)
   SELECT lab,item.id,item.version,1,l.ordinality,s.id,(l.value->>'qty')::numeric,s.unit,l.value->>'node'
   FROM jsonb_array_elements(line.lines) WITH ORDINALITY AS l(value,ordinality)
   JOIN skus s ON s.laboratory_id=lab AND s.code=l.value->>'sku';
   INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES(lab,item.id,item.version,1);
  END LOOP;
 END LOOP;
END $$`;

export async function sembrarInventarioEjemplo(c, labId, cargadoEn) {
  await c.query(FUNCION);
  await c.query('SELECT pg_temp.sembrar_inventario_ejemplo($1,$2,$3::timestamptz)', [labId, DEFAULT_WAREHOUSE_ID, cargadoEn]);
  await c.query('DROP FUNCTION pg_temp.sembrar_inventario_ejemplo(uuid,uuid,timestamptz)');
}
