-- BORRADOR DE LABORATORIO; no es una migración ni se carga en producto.
-- Copiar a una migración NUEVA sólo tras integrar el contrato común de refs.
-- La tabla de fuentes hace explícito el grafo que debe certificar la futura 103.
CREATE SCHEMA p6_orders_draft;
CREATE TABLE p6_orders_draft.sources (
 name text PRIMARY KEY,
 scope text NOT NULL CHECK (scope IN ('order','work','unit','finance','global')),
 field text NOT NULL
);
INSERT INTO p6_orders_draft.sources(name,scope,field) VALUES
 ('orders','order','id'),
 ('order_admin','order','order_id'),
 ('order_header_versions','order','order_id'),
 ('order_price_lines','work','work_id'),
 ('works','work','id'),
 ('work_versions','work','work_id'),
 ('production_units','unit','id'),
 ('production_unit_events','unit','unit_id'),
 ('quality_inspections','unit','unit_id'),
 ('reworks','unit','unit_id'),
 ('nonconformities','unit','unit_id'),
 ('attachments','unit','entity_id'),
 ('customers','global','-'),
 ('dentists','global','-'),
 ('sites','global','-'),
 ('users','global','-'),
 ('staff_members','global','-'),
 ('catalog_items','global','-'),
 ('catalog_item_versions','global','-'),
 ('production_lines','global','-'),
 ('production_routes','global','-'),
 ('route_nodes','global','-'),
 ('stations','global','-'),
 ('health_material_state','global','-'),
 ('inventory_capture_corrections','global','-'),
 ('event_resolutions','global','-'),
 ('stock_reservations','work','work_id'),
 ('inventory_delivery_custody','work','work_id'),
 ('inventory_work_demand_current','work','work_id'),
 ('inventory_work_demand_current_lines','work','work_id'),
 ('inventory_consumptions','work','work_id'),
 ('inventory_consumption_inutilizations','work','work_id'),
 ('inventory_demand_differences','work','work_id'),
 ('health_material_facts','work','work_id'),
 ('health_material_keys','work','id'),
 ('business_events','order','order_id'),
 ('order_terminations','order','order_id'),
 ('catalog_item_routing','global','-'),
 ('charges','finance','order_id'),
 ('payment_applications','finance','charge_id'),
 ('charge_credits','finance','charge_id'),
 ('collection_decisions','finance','charge_id'),
 ('collection_decision_reversals','finance','decision_id');

-- Una marca por transacción y orden: un segundo commit no se pierde mientras
-- se reconcilia el primero. XID se usa como identidad, nunca como watermark.
-- La marca global se conserva hasta reconstruir y recertificar el laboratorio.
CREATE TABLE p6_orders_draft.pending (
 laboratory_id uuid NOT NULL,
 instance_started timestamptz NOT NULL,
 transaction_id xid8 NOT NULL,
 order_id uuid NOT NULL,
 scope text NOT NULL CHECK (scope IN ('order','global')),
 PRIMARY KEY (laboratory_id,instance_started,transaction_id,order_id),
 CHECK ((scope='global')=(order_id='00000000-0000-0000-0000-000000000000'::uuid))
);
CREATE INDEX p6_orders_pending_lab ON p6_orders_draft.pending(laboratory_id,scope,order_id);

CREATE FUNCTION p6_orders_draft.mark() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $body$
DECLARE v jsonb; lab uuid; affected uuid; kind text; charge uuid; charge_kind text;
BEGIN
 IF TG_OP='TRUNCATE' THEN
  INSERT INTO p6_orders_draft.pending(laboratory_id,instance_started,transaction_id,order_id,scope)
   SELECT id,pg_postmaster_start_time(),pg_current_xact_id(),
    '00000000-0000-0000-0000-000000000000'::uuid,'global'
   FROM public.laboratory_context ON CONFLICT DO NOTHING;
  RETURN NULL;
 END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(
  CASE TG_OP WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
   WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
   ELSE jsonb_build_array(to_jsonb(OLD),to_jsonb(NEW)) END) LOOP
  lab:=(v->>'laboratory_id')::uuid;
  kind:=TG_ARGV[0];affected:=NULL;charge:=NULL;charge_kind:=NULL;
  IF TG_TABLE_NAME='attachments' AND (v->>'entity') IS DISTINCT FROM 'unidad' THEN kind:='global';END IF;
  IF kind='order' THEN affected:=(v->>TG_ARGV[1])::uuid;
  ELSIF kind='work' THEN
   IF TG_TABLE_NAME='works' THEN affected:=(v->>'order_id')::uuid;
   ELSE SELECT w.order_id INTO affected FROM public.works w
    WHERE w.laboratory_id=lab AND w.id=(v->>TG_ARGV[1])::uuid;END IF;
  ELSIF kind='unit' THEN
   IF TG_TABLE_NAME='production_units' THEN affected:=(v->>'order_id')::uuid;
   ELSE SELECT u.order_id INTO affected FROM public.production_units u
    WHERE u.laboratory_id=lab AND u.id=(v->>TG_ARGV[1])::uuid;END IF;
  ELSIF kind='finance' THEN
   IF TG_TABLE_NAME='charges' THEN
    IF (v->>'kind') IS DISTINCT FROM 'orden' THEN CONTINUE;END IF;
    affected:=(v->>'order_id')::uuid;
   ELSE
    charge:=(v->>'charge_id')::uuid;
    IF TG_TABLE_NAME='collection_decision_reversals' THEN
     SELECT d.charge_id INTO charge FROM public.collection_decisions d
      WHERE d.laboratory_id=lab AND d.id=(v->>'decision_id')::uuid;
    END IF;
    IF charge IS NOT NULL THEN SELECT ch.order_id,ch.kind INTO affected,charge_kind FROM public.charges ch
     WHERE ch.laboratory_id=lab AND ch.id=charge;END IF;
    IF charge_kind IS NOT NULL AND charge_kind<>'orden' THEN CONTINUE;END IF;
   END IF;
  END IF;
  IF affected IS NULL THEN kind:='global';affected:='00000000-0000-0000-0000-000000000000'::uuid;
  ELSE kind:='order';END IF;
  INSERT INTO p6_orders_draft.pending VALUES(lab,pg_postmaster_start_time(),pg_current_xact_id(),affected,kind)
   ON CONFLICT DO NOTHING;
 END LOOP;
 RETURN NULL;
END $body$;

-- El API puede leer marcas, pero nunca insertar, borrar ni recertificar.
REVOKE ALL ON SCHEMA p6_orders_draft FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA p6_orders_draft FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA p6_orders_draft FROM PUBLIC;

DO $body$
DECLARE r record;
BEGIN
 IF (SELECT count(*) FROM p6_orders_draft.sources)<>43 THEN RAISE EXCEPTION 'Grafo de Órdenes incompleto';END IF;
 FOR r IN SELECT * FROM p6_orders_draft.sources ORDER BY name LOOP
  IF (SELECT relkind FROM pg_catalog.pg_class WHERE oid=pg_catalog.to_regclass(pg_catalog.format('public.%I',r.name))) IS DISTINCT FROM 'r'
  THEN RAISE EXCEPTION 'Fuente inválida: %',r.name;END IF;
  EXECUTE pg_catalog.format('CREATE TRIGGER p6_order_mark AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION p6_orders_draft.mark(%L,%L)',r.name,r.scope,r.field);
  EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER p6_order_mark',r.name);
  EXECUTE pg_catalog.format('CREATE TRIGGER p6_order_mark_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION p6_orders_draft.mark(%L,%L)',r.name,r.scope,r.field);
  EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER p6_order_mark_truncate',r.name);
 END LOOP;
END $body$;

-- FALTA deliberadamente el certificado y la activación: sin cobertura de
-- funciones materiales, VIEW, ACL, versión de app, reinicio y recuperación
-- tras pérdida de trigger, estas marcas no autorizan servir una proyección.
