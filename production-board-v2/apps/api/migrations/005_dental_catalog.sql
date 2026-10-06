-- Additive synthetic catalog only; no old versions, grants or orders are changed.
-- JSON details already persist in work_versions under an explicit schema version.
DO $$
DECLARE lab uuid; entry record;
BEGIN
 FOR lab IN SELECT id FROM laboratory_context WHERE synthetic LOOP
  FOR entry IN SELECT * FROM (VALUES
   ('d0310000-0000-4000-8000-000000000001'::uuid,'fija','Puente fijo · ensayo dental','dental-v1/bridge'),
   ('d0310000-0000-4000-8000-000000000002'::uuid,'removible','Prótesis total superior convencional · ensayo dental','dental-v1/total'),
   ('d0310000-0000-4000-8000-000000000003'::uuid,'fija','Coronas · soportes mixtos · ensayo dental','dental-v1/mixed')
  ) AS t(id,category,label,schema) LOOP
   INSERT INTO catalog_items(laboratory_id,id,category) VALUES(lab,entry.id,entry.category);
   INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic)
   VALUES(lab,entry.id,1,entry.label,'conjunto_sintetico',entry.schema,true);
  END LOOP;
 END LOOP;
END $$;
