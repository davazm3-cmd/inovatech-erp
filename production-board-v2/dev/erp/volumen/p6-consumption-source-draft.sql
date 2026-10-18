-- ENSAYO en clon desechable: cobertura que falta a 101 para Consumo por UP.
-- No es migración ni autoriza lectura rápida; faltan certificado y versiones.
CREATE SCHEMA p6_consumption_sources;
CREATE TABLE p6_consumption_sources.changes (
 laboratory_id uuid NOT NULL,
 instance_started timestamptz NOT NULL,
 transaction_id xid8 NOT NULL,
 scope_kind text NOT NULL CHECK(scope_kind IN ('global','work')),
 scope_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,instance_started,transaction_id,scope_kind,scope_id),
 CHECK((scope_kind='global')=(scope_id='00000000-0000-0000-0000-000000000000'::uuid))
);
CREATE INDEX changes_since ON p6_consumption_sources.changes(laboratory_id,instance_started,transaction_id DESC);

CREATE FUNCTION p6_consumption_sources.mark() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $body$
DECLARE v jsonb; lab uuid; work_id uuid; kind text; linked_count integer;
BEGIN
 IF TG_OP='TRUNCATE' THEN
  INSERT INTO p6_consumption_sources.changes
   SELECT id,pg_postmaster_start_time(),pg_current_xact_id(),'global',
    '00000000-0000-0000-0000-000000000000'::uuid FROM public.laboratory_context
   ON CONFLICT DO NOTHING;
  RETURN NULL;
 END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(
  CASE TG_OP WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
   WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
   ELSE jsonb_build_array(to_jsonb(OLD),to_jsonb(NEW)) END) LOOP
  lab:=(v->>'laboratory_id')::uuid;
  work_id:=NULL; kind:='global';
  IF TG_TABLE_NAME IN ('settings_current','settings_versions')
    AND (v->>'scope') IS DISTINCT FROM 'inventario.costeo' THEN CONTINUE;END IF;
  -- Cargos de material enlazan el movimiento por consumo directo o por
  -- entrega de custodia. Una asociación posterior tiene marca 101 propia.
  IF TG_TABLE_NAME='stock_movements' THEN
   SELECT count(DISTINCT x.work_id),min(x.work_id::text)::uuid INTO linked_count,work_id FROM (
    SELECT (v->>'work_id')::uuid AS work_id
    UNION ALL
    SELECT co.work_id FROM public.inventory_consumptions co
     WHERE co.laboratory_id=lab AND co.movement_id=(v->>'id')::uuid
    UNION ALL
    SELECT k.work_id FROM public.inventory_delivery_custody k
     WHERE k.laboratory_id=lab AND k.delivery_movement_id=(v->>'id')::uuid) x;
   IF linked_count=0 THEN CONTINUE;END IF;
   IF linked_count>1 THEN work_id:=NULL;END IF;
  ELSIF TG_TABLE_NAME='inventory_movement_cost_snapshots' THEN
   SELECT count(DISTINCT x.work_id),min(x.work_id::text)::uuid INTO linked_count,work_id FROM (
    SELECT co.work_id FROM public.inventory_consumptions co
     WHERE co.laboratory_id=lab AND co.movement_id=(v->>'movement_id')::uuid
    UNION ALL
    SELECT k.work_id FROM public.inventory_delivery_custody k
     WHERE k.laboratory_id=lab AND k.delivery_movement_id=(v->>'movement_id')::uuid) x;
   IF linked_count=0 THEN CONTINUE;END IF;
   IF linked_count>1 THEN work_id:=NULL;END IF;
  ELSIF TG_TABLE_NAME='stock_lots' THEN
   -- Un lote recién insertado no tiene aún dependientes por sus FK inmediatas.
   -- La primera entrega/consumo posterior marcará su trabajo.
   IF TG_OP='INSERT' THEN CONTINUE;END IF;
   SELECT count(DISTINCT x.work_id),min(x.work_id::text)::uuid INTO linked_count,work_id FROM (
    SELECT m.work_id FROM public.stock_movements m
     WHERE m.laboratory_id=lab AND m.lot_id=(v->>'id')::uuid
    UNION ALL
    SELECT co.work_id FROM public.inventory_consumptions co
     WHERE co.laboratory_id=lab AND co.lot_id=(v->>'id')::uuid
    UNION ALL
    SELECT k.work_id FROM public.inventory_delivery_custody k
     WHERE k.laboratory_id=lab AND k.lot_id=(v->>'id')::uuid) x;
   IF linked_count=0 THEN CONTINUE;END IF;
   IF linked_count>1 THEN work_id:=NULL;END IF;
  ELSIF TG_TABLE_NAME='inventory_custody_entries' THEN
   SELECT k.work_id INTO work_id FROM public.inventory_delivery_custody k
    WHERE k.laboratory_id=lab AND k.delivery_movement_id=(v->>'delivery_movement_id')::uuid;
  END IF;
  IF work_id IS NOT NULL THEN kind:='work';
  ELSE work_id:='00000000-0000-0000-0000-000000000000'::uuid;END IF;
  INSERT INTO p6_consumption_sources.changes VALUES(
   lab,pg_postmaster_start_time(),pg_current_xact_id(),kind,work_id) ON CONFLICT DO NOTHING;
 END LOOP;
 RETURN NULL;
END $body$;

REVOKE ALL ON SCHEMA p6_consumption_sources FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA p6_consumption_sources FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA p6_consumption_sources FROM PUBLIC;

DO $body$
DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY[
  'stock_movements','inventory_custody_entries','skus','stock_lots',
  'inventory_movement_cost_snapshots','settings_current','settings_versions'] LOOP
  IF (SELECT relkind FROM pg_catalog.pg_class WHERE oid=pg_catalog.to_regclass(pg_catalog.format('public.%I',name))) IS DISTINCT FROM 'r'
   THEN RAISE EXCEPTION 'Fuente de Consumo ausente: %',name;END IF;
  EXECUTE pg_catalog.format('CREATE TRIGGER p6_consumption_mark AFTER INSERT OR UPDATE OR DELETE ON public.%I
    FOR EACH ROW EXECUTE FUNCTION p6_consumption_sources.mark()',name);
  EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER p6_consumption_mark',name);
  EXECUTE pg_catalog.format('CREATE TRIGGER p6_consumption_truncate AFTER TRUNCATE ON public.%I
    FOR EACH STATEMENT EXECUTE FUNCTION p6_consumption_sources.mark()',name);
  EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER p6_consumption_truncate',name);
 END LOOP;
END $body$;

-- El producto necesita certificar estructura, trigger ENABLE ALWAYS, funciones,
-- vistas, privilegios, generación, reinicio y cobertura transaccional. Una marca
-- global puede provocar rebuild; nunca se interpreta como versión publicada.
