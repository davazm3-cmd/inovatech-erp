-- 273 · D13: la merma de un disco (unidad abierta) se reparte entre los trabajos que lo usaron (decisión de David del 2026-10-30,
-- opción B, con su base del 2026-12-16: «por lo que usó cada uno»; el remanente reutilizable no se reparte, solo la merma;
-- docs/DECISIONES-DISCREPANCIAS-SPEC.md).
--  · Al cerrar una unidad abierta con remanente, la merma que se registra (inventory_losses con open_unit_id) se reparte entre
--    los trabajos con atribución neta en esa unidad, en proporción a su fracción atribuida. El reparto es acumulado y redondeado a
--    4 decimales (la suma es exactamente la merma). Un trabajo cuya parte redondea a cero no lleva registro.
--  · Cada parte es un registro inmutable. Después del cierre las atribuciones ya no se corrigen (correcciones.js) ni la merma de
--    la unidad, así que el reparto no cambia.
--  · inventory_material_charges agrega el cargo «merma_repartida» al costo de la orden (Rentabilidad, Reportes, Consumo), al
--    costo del movimiento de la merma. La merma sigue registrada como merma de almacén; el reparto dice a qué trabajos se cargó.
--    No cuenta como consumo en la línea de material (D20).
--  · Sin efecto retroactivo: las unidades cerradas antes de la 273 no se reparten.

-- 0. Certificado de Unidades: el reparto entra en los materiales de Consumo por UP (inventory_material_charges), así que deja
-- marca por trabajo (263: «todo lo que lee esa consulta tiene que dejar marca»). Se anota si era válido y se renueva abajo.
DO $$
BEGIN
 PERFORM set_config('innovatech.m273_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- 1. Reparto ------------------------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_loss_allocations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, loss_id uuid NOT NULL, open_unit_id uuid NOT NULL,
 order_id uuid NOT NULL, work_id uuid NOT NULL, work_revision bigint NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL,
 attributed numeric(14,4) NOT NULL CHECK(attributed>0), quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,loss_id,work_id),
 FOREIGN KEY(laboratory_id,loss_id) REFERENCES public.inventory_losses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,open_unit_id) REFERENCES public.inventory_open_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.inventory_loss_allocations IS
 'Parte de la merma de una unidad abierta cargada a cada trabajo que la usó, por su fracción atribuida (D13, 273). Inmutable.';
CREATE INDEX inventory_loss_allocations_trabajo ON public.inventory_loss_allocations(laboratory_id,work_id);
CREATE INDEX inventory_loss_allocations_orden ON public.inventory_loss_allocations(laboratory_id,order_id);
CREATE TRIGGER immutable_inventory_loss_allocation BEFORE UPDATE OR DELETE ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- La parte es de la merma de su unidad (mismo artículo y lote) y la suma de las partes nunca pasa de la merma.
CREATE FUNCTION public.check_inventory_loss_allocation() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lo record; total numeric;
BEGIN
 -- La merma es inmutable; la suma de sus partes se serializa por merma (el runtime no tiene UPDATE en inventory_losses).
 PERFORM pg_advisory_xact_lock(hashtextextended('mermarep:'||NEW.laboratory_id::text||':'||NEW.loss_id::text,0));
 SELECT l.open_unit_id,l.sku_id,l.lot_id,l.quantity,l.kind INTO lo FROM public.inventory_losses l
  WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.loss_id;
 IF lo.kind IS DISTINCT FROM 'merma' OR lo.open_unit_id IS DISTINCT FROM NEW.open_unit_id OR lo.sku_id<>NEW.sku_id OR lo.lot_id<>NEW.lot_id THEN
  RAISE EXCEPTION 'el reparto debe ser de la merma de su unidad abierta' USING ERRCODE='23514';
 END IF;
 SELECT coalesce(sum(a.quantity),0)+NEW.quantity INTO total FROM public.inventory_loss_allocations a
  WHERE a.laboratory_id=NEW.laboratory_id AND a.loss_id=NEW.loss_id;
 IF total>lo.quantity THEN RAISE EXCEPTION 'el reparto (%) pasa de la merma (%)',total,lo.quantity USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_inventory_loss_allocation BEFORE INSERT ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.check_inventory_loss_allocation();

-- 2. Laboratorio, Salud de registros y acceso del runtime (como la 268).
ALTER TABLE public.inventory_loss_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.inventory_loss_allocations AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());
GRANT SELECT,INSERT ON public.inventory_loss_allocations TO innovatech_api;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_loss_allocations ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.inventory_loss_allocations
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_loss_allocations ENABLE ALWAYS TRIGGER health_record_truncate;

-- 3. Cargos de material: el cuerpo de la 054 más la merma repartida. Sigue sql STABLE sin SET y con los nombres calificados,
-- para que el planificador la expanda en la consulta que la llama (054, H-10); por eso entra a la lista de la 251.
CREATE OR REPLACE FUNCTION public.inventory_material_charges(lab uuid, method text, work uuid DEFAULT NULL)
 RETURNS TABLE(order_id uuid, work_id uuid, sku_id uuid, lot_id uuid, kind text, quantity numeric, unit_cost numeric, at timestamptz,
  movement_id uuid, delivery_movement_id uuid, consumption_id uuid, production_unit_id uuid, rework_id uuid, work_revision bigint)
 LANGUAGE sql STABLE AS $$
 -- Consumo directo de un almacén: al costo de su movimiento.
 SELECT co.order_id,co.work_id,co.sku_id,co.lot_id,'consumo',co.quantity,cs.unit_cost,co.created_at,co.movement_id,NULL::uuid,co.id,co.production_unit_id,
   co.rework_id,co.work_revision
 FROM public.inventory_consumptions co
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=co.movement_id AND method IS NOT NULL
 WHERE co.laboratory_id=lab AND co.movement_id IS NOT NULL AND (work IS NULL OR co.work_id=work)
 UNION ALL
 -- Corrección de un consumo directo (D15, 051): resta lo corregido al costo del consumo.
 SELECT co.order_id,co.work_id,co.sku_id,co.lot_id,'consumo_corregido',-cc.quantity,cs.unit_cost,cc.created_at,cc.in_movement_id,NULL::uuid,co.id,co.production_unit_id,
   co.rework_id,co.work_revision
 FROM public.inventory_capture_corrections cc JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(cc.laboratory_id,cc.consumption_id)
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=co.movement_id AND method IS NOT NULL
 WHERE cc.laboratory_id=lab AND cc.kind='consumo' AND co.movement_id IS NOT NULL AND (work IS NULL OR co.work_id=work)
 UNION ALL
 -- Custodia: consumo (registrado, o lo usado en la versión anterior al corregir), consumo corregido (resta), pérdida y baja, al
 -- costo de la entrega.
 SELECT k.order_id,k.work_id,k.sku_id,k.lot_id,
   CASE e.kind WHEN 'consumido' THEN 'consumo_custodia' WHEN 'consumo_corregido' THEN 'consumo_custodia_corregido' WHEN 'perdido' THEN 'perdida_custodia'
    ELSE 'baja_custodia' END,
   CASE WHEN e.kind='consumo_corregido' THEN -e.quantity ELSE e.quantity END,cs.unit_cost,e.created_at,NULL::uuid,k.delivery_movement_id,e.consumption_id,
   co.production_unit_id,co.rework_id,co.work_revision
 FROM public.inventory_custody_entries e
 JOIN public.inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
 LEFT JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(e.laboratory_id,e.consumption_id)
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=k.delivery_movement_id AND method IS NOT NULL
 WHERE e.laboratory_id=lab AND (work IS NULL OR k.work_id=work) AND e.kind IN ('consumido','consumo_corregido','perdido','baja')
 UNION ALL
 -- D13 (273): la parte de la merma de una unidad abierta que le toca al trabajo por lo que usó, al costo del movimiento de la merma.
 SELECT a.order_id,a.work_id,a.sku_id,a.lot_id,'merma_repartida',a.quantity,cs.unit_cost,a.created_at,lo.movement_id,NULL::uuid,NULL::uuid,NULL::uuid,
   NULL::uuid,a.work_revision
 FROM public.inventory_loss_allocations a JOIN public.inventory_losses lo ON (lo.laboratory_id,lo.id)=(a.laboratory_id,a.loss_id)
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=lo.movement_id AND method IS NOT NULL
 WHERE a.laboratory_id=lab AND (work IS NULL OR a.work_id=work)
$$;

-- 4. Marca de Unidades por trabajo y certificado (forma exacta de la 263 con una fuente más: 40 fuentes, 80 disparadores).
CREATE TRIGGER unit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.unit_record_change('work','work_id');
ALTER TABLE public.inventory_loss_allocations ENABLE ALWAYS TRIGGER unit_record_change;
CREATE TRIGGER unit_record_truncate AFTER TRUNCATE ON public.inventory_loss_allocations
 FOR EACH STATEMENT EXECUTE FUNCTION public.unit_record_change('work','work_id');
ALTER TABLE public.inventory_loss_allocations ENABLE ALWAYS TRIGGER unit_record_truncate;

CREATE OR REPLACE FUNCTION public.unit_change_fingerprint() RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH sources(name,scope,field) AS (VALUES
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
 ('stock_movements','work','work_id'),
 ('skus','global','-'),
 ('stock_lots','global','-'),
 ('inventory_loss_allocations','work','work_id')),
 t AS (SELECT s.*,c.oid,c.relfilenode,c.relkind,c.relrowsecurity,
  (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attnotnull::text,',' ORDER BY a.attnum)
    FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure
  FROM sources s LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||s.name)),
 g AS (SELECT t.name,t.scope,t.field,n.name AS trigger_name,p.* ,p.xmin::text AS revision
  FROM t CROSS JOIN (VALUES('unit_record_change'),('unit_record_truncate')) n(name)
  LEFT JOIN pg_trigger p ON p.tgrelid=t.oid AND p.tgname=n.name),
 own_tables AS (SELECT c.oid,c.relfilenode,c.relkind,c.relrowsecurity,c.relname,coalesce(c.relacl::text,'') AS acl,
  (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attnotnull::text,',' ORDER BY a.attnum)
   FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure,
  (SELECT string_agg(pg_get_constraintdef(k.oid,true),',' ORDER BY k.oid) FROM pg_constraint k WHERE k.conrelid=c.oid) AS constraints
  FROM pg_class c WHERE c.oid IN (to_regclass('public.unit_changes'),to_regclass('public.unit_change_state'))),
 guard AS (SELECT p.*,p.xmin::text AS revision FROM pg_trigger p WHERE p.tgrelid=to_regclass('public.unit_changes') AND p.tgname='unit_changes_immutable'),
 indexes AS (SELECT i.indisvalid,i.indisready,i.indisunique,pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i WHERE i.indrelid=to_regclass('public.unit_changes')),
 f AS (SELECT p.oid,p.xmin::text AS revision,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
  (to_regprocedure('public.unit_record_change()'),to_regprocedure('public.unit_changes_immutable()'),to_regprocedure('public.unit_change_relevant(uuid,text,uuid)'),to_regprocedure('public.unit_change_fingerprint()')))
 SELECT CASE WHEN (SELECT count(*)=40 AND bool_and(oid IS NOT NULL AND relkind='r') FROM t)
  AND (SELECT count(*)=80 AND bool_and(coalesce(tgenabled='A' AND tgfoid=to_regprocedure('public.unit_record_change()')
   AND tgtype=CASE WHEN trigger_name='unit_record_change' THEN 29 ELSE 32 END AND tgattr=''::int2vector AND tgqual IS NULL
   AND NOT tgdeferrable AND NOT tginitdeferred AND tgnargs=2 AND tgargs=convert_to(scope,'UTF8')||decode('00','hex')||convert_to(field,'UTF8')||decode('00','hex'),false)) FROM g)
  AND (SELECT count(*)=2 AND bool_and(relkind='r') FROM own_tables)
  AND (SELECT count(*)=1 AND bool_and(tgenabled='A' AND tgfoid=to_regprocedure('public.unit_changes_immutable()')
    AND tgtype=58 AND tgattr=''::int2vector AND tgqual IS NULL AND tgnargs=0 AND tgargs='\x'::bytea AND NOT tgdeferrable AND NOT tginitdeferred) FROM guard)
  -- Ningún productor auxiliar puede suprimir INSERT de marcas ni alterar el
  -- certificado. La forma exacta falla cerrada incluso tras recertificación.
  AND (SELECT count(*)=1 FROM pg_trigger WHERE tgrelid=to_regclass('public.unit_changes') AND NOT tgisinternal)
  AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.unit_change_state') AND NOT tgisinternal)
  AND NOT EXISTS(SELECT 1 FROM pg_rewrite WHERE ev_class IN(to_regclass('public.unit_changes'),to_regclass('public.unit_change_state')))
  AND (SELECT count(*)=4 AND bool_and(indisvalid AND indisready) FROM indexes)
  AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.unit_changes') AND contype='p' AND conkey=ARRAY[1,2,3,4,5]::smallint[])
  AND NOT has_table_privilege('innovatech_api',to_regclass('public.unit_changes')::oid,'INSERT,UPDATE,DELETE,TRUNCATE')
  AND NOT has_table_privilege('innovatech_api',to_regclass('public.unit_change_state')::oid,'INSERT,UPDATE,DELETE,TRUNCATE')
  AND NOT has_any_column_privilege('innovatech_api',to_regclass('public.unit_changes')::oid,'INSERT,UPDATE')
  AND NOT has_any_column_privilege('innovatech_api',to_regclass('public.unit_change_state')::oid,'INSERT,UPDATE')
  AND NOT has_function_privilege('innovatech_api',to_regprocedure('public.unit_record_change()')::oid,'EXECUTE')
  AND NOT has_function_privilege('innovatech_api',to_regprocedure('public.unit_changes_immutable()')::oid,'EXECUTE')
  AND (SELECT count(*)=4 FROM f)
 THEN md5((SELECT string_agg(name||':'||oid||':'||relfilenode||':'||structure,',' ORDER BY name) FROM t)||':'||
  (SELECT string_agg(name||':'||trigger_name||':'||revision,',' ORDER BY name,trigger_name) FROM g)||':'||
  (SELECT string_agg(relname||':'||oid||':'||relfilenode||':'||structure||':'||acl||':'||constraints,',' ORDER BY relname) FROM own_tables)||':'||
  (SELECT revision FROM guard)||':'||(SELECT string_agg(definition,',' ORDER BY definition) FROM indexes)||':'||
  (SELECT string_agg(oid||':'||revision||':'||definition,',' ORDER BY oid) FROM f)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t UNION SELECT oid FROM own_tables))) END
$$;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m273_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 IF current_setting('innovatech.m273_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  RAISE EXCEPTION 'el certificado de Unidades válido antes de la 273 quedó inválido tras renovarlo';
 END IF;
END $$;
