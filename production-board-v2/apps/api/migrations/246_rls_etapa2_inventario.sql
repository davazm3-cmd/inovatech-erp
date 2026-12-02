-- RLS, etapa 2, tanda 3 (DV-1130-04 y DV-1201-05, David, 2026-12-01): Inventario. Modelo de la 245.
--
-- 1. RLS en las 55 tablas con `laboratory_id` de `inventory*` (41), `stock*` (5), `supplier*` (7), `skus` y `warehouses`: ENABLE
--    sin FORCE (el propietario es superusuario y se salta RLS de todos modos) y una política para el rol runtime,
--    `laboratory_id = public.laboratorio_sesion()` en USING y WITH CHECK. Sin variable de sesión, o con otro laboratorio, el rol
--    runtime no ve ni escribe filas. La lista es explícita: una tabla futura con esos prefijos nace con su RLS y su política, y
--    la prueba rls-inventario.test.js falla si aparece una sin ellas. `laboratory_context` sigue fuera. Ninguna tabla de estos
--    prefijos es un catálogo global: todas tienen `laboratory_id`.
-- 2. Vistas. `inventory_pending_demand`, `inventory_consumptions_net`, `inventory_purchase_receipt_lines_net` e
--    `inventory_initial_load_lines_net` (dueño superusuario) omitían RLS al leer sus tablas base. Pasan a `security_invoker`:
--    leen con los privilegios y la política de quien las consulta. Medido: no cambian ninguna huella de Salud (`reloptions` no
--    entra en `pg_get_viewdef`).
-- 3. Requisito (a) de la etapa 2. Con RLS y sin variable de sesión, una función SECURITY INVOKER que lee estas tablas ve cero
--    filas y puede dar «válido», «satisfecho» o «sin diferencia» de balde. `public.laboratorio_exigido(lab, tabla)` hace fallar
--    cerrado (42501) cuando RLS aplica al llamador y su sesión no es la de `lab`; el propietario y las funciones SECURITY
--    DEFINER (que se saltan RLS) no se ven afectados. La usan las funciones invoker que leen estas tablas y sirven a los
--    comparadores de Salud: inventory_material_line, inventory_material_lines, inventory_estimated_quantity,
--    health_material_canonical, health_material_work_canonical, health_custody_delivery_canonical y los dos
--    health_custody_*_ledger. `inventory_demand_original_valid` (que devuelve booleano) devuelve falso, como en la 245, ahora
--    contra todas las tablas de la tanda que lee. Las demás `*_valid` solo comparan la huella del catálogo con su certificado
--    (health_production, health_custody, health_material) y no leen estas tablas.
-- 4. Huellas. Encender RLS en una tabla vigilada invalida el certificado que la vigila; redefinir una función firmada invalida
--    el suyo. Medido tabla por tabla al construir la 246 (ver tasks.md): Custodia (inventory_custody_entries), Material
--    (stock_reservations, inventory_consumptions, inventory_consumption_inutilizations, inventory_demand_differences,
--    inventory_capture_corrections, inventory_work_demand_current_lines y las funciones redefinidas), Demanda
--    (inventory_work_demand_current, _lines y las tres de inventory_demand_original_*; más la función redefinida) y Unidades
--    (las anteriores y inventory_delivery_custody). Producción e Historial no cambian. Se anota cuáles eran válidos antes; al
--    final se renuevan, con la reconstrucción de su propietario (como la 186, la 220, la 243 y la 245), solo los que eran
--    válidos y dejaron de serlo. Un certificado que ya era inválido por otra causa no se toca ni se esconde. Si un certificado
--    válido sigue inválido tras renovarlo, la migración aborta. Con `laboratory_context` vacío (instalación nueva antes de
--    `npm run instalar`) `bool_and` sobre cero filas da NULL, que `coalesce` vuelve falso: no se renueva ni se aborta nada.

DO $$
BEGIN
 PERFORM set_config('innovatech.m246_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m246_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m246_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m246_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m246_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m246_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- Falla cerrado: 42501 cuando RLS aplica al llamador sobre `tabla` y su sesión no es la de `lab`. Devuelve true si no.
CREATE FUNCTION public.laboratorio_exigido(lab uuid, tabla regclass) RETURNS boolean
 LANGUAGE plpgsql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF pg_catalog.row_security_active(tabla) AND coalesce(public.laboratorio_sesion()=lab,false)=false THEN
  RAISE EXCEPTION 'la sesión no es la del laboratorio consultado y RLS aplica a %',tabla USING ERRCODE='42501';
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.laboratorio_exigido(uuid,regclass) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.laboratorio_exigido(uuid,regclass) TO innovatech_api;

-- La 085 la definió en SQL en línea y la llama directamente consistencia-inventario.js: ahora falla cerrado sin la variable de
-- sesión, con las mismas columnas y el mismo resultado. Conserva sus permisos (CREATE OR REPLACE no los toca).
CREATE OR REPLACE FUNCTION public.inventory_consumptions_net_bulk(lab uuid)
 RETURNS SETOF public.inventory_consumptions_net LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.inventory_consumptions'::regclass);
 RETURN QUERY
 SELECT co.laboratory_id,co.id,co.number,co.movement_id,co.order_id,co.work_id,co.production_unit_id,co.sku_id,co.lot_id,co.warehouse_id,co.unit,
  (co.quantity-coalesce(x.q,0))::numeric(14,4) AS quantity,co.reservation_id,co.applied_to_reservation,co.station_id,co.staff_id,co.rework_id,co.open_unit_id,
  CASE WHEN co.quantity-coalesce(x.q,0)>0 THEN co.pieces END AS pieces,co.note,co.created_by,co.operation_id,co.created_at,co.delivery_movement_id,co.work_revision,
  co.excess_quantity,co.excess_reason_catalog,co.excess_reason_code,co.covered_accepted_quantity,
  co.quantity AS captured_quantity,coalesce(x.q,0)::numeric(14,4) AS corrected_quantity,co.pieces AS captured_pieces
 FROM public.inventory_consumptions co LEFT JOIN (
   SELECT cc.consumption_id,sum(cc.quantity) AS q FROM public.inventory_capture_corrections cc
   WHERE cc.laboratory_id=lab AND cc.consumption_id IS NOT NULL GROUP BY cc.consumption_id
 ) x ON x.consumption_id=co.id WHERE co.laboratory_id=lab;
END $$;

-- Requisito (a): falso cuando RLS aplica al llamador sobre alguna tabla que lee y su sesión no es la de `lab` (extiende la 245).
CREATE OR REPLACE FUNCTION public.inventory_demand_original_valid(lab uuid) RETURNS boolean
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT (coalesce(public.laboratorio_sesion()=lab,false)
   OR NOT (pg_catalog.row_security_active('public.works'::regclass) OR pg_catalog.row_security_active('public.inventory_work_demand_current'::regclass)
     OR pg_catalog.row_security_active('public.inventory_demand_original_headers'::regclass) OR pg_catalog.row_security_active('public.inventory_demand_original_state'::regclass)))
 AND coalesce((SELECT s.fingerprint=public.inventory_demand_original_fingerprint() FROM public.inventory_demand_original_state s
   WHERE s.laboratory_id=lab AND s.id='original'),false)
 AND NOT EXISTS(SELECT 1 FROM public.inventory_demand_original_headers h WHERE h.laboratory_id=lab AND NOT h.valid)
 AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.inventory_work_demand_current c
  ON(c.laboratory_id,c.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=lab AND c.work_id IS NULL)
 AND NOT EXISTS(SELECT 1 FROM public.inventory_work_demand_current c LEFT JOIN public.inventory_demand_original_headers h
  ON(h.laboratory_id,h.work_id)=(c.laboratory_id,c.work_id) WHERE c.laboratory_id=lab AND(h.work_id IS NULL OR h.event_id IS DISTINCT FROM c.event_id))
 AND NOT EXISTS(SELECT 1 FROM public.inventory_demand_original_headers h LEFT JOIN public.inventory_work_demand_current c
  ON(c.laboratory_id,c.work_id)=(h.laboratory_id,h.work_id) WHERE h.laboratory_id=lab AND c.work_id IS NULL)
$$;

-- Funciones invoker que leen la tanda y sirven a los comparadores de Salud: misma lógica que antes, con la guarda delante.
-- Las de una sola fila llevan la guarda en la propia fila (siguen siendo en línea); las de varias filas pasan a plpgsql para que
-- la guarda se ejecute aunque no haya filas que ver (con `#variable_conflict use_column`, como resuelve un SQL en línea).
CREATE OR REPLACE FUNCTION public.inventory_estimated_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN public.laboratorio_exigido(lab,'public.inventory_work_demand_current_lines'::regclass) THEN
  (SELECT coalesce(sum(l.quantity),0)::numeric(14,4) FROM public.inventory_work_demand_current_lines l
   WHERE l.laboratory_id=lab AND l.work_id=work AND l.sku_id=sku) END
$$;

CREATE OR REPLACE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric, open_unit boolean)
 LANGUAGE sql STABLE AS $$
 SELECT b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o
 FROM (SELECT
   public.laboratorio_exigido(lab,'public.works'::regclass) AS g,
   (SELECT coalesce(sum(l.quantity),0)::numeric(14,4) FROM public.inventory_work_demand_current_lines l
     WHERE l.laboratory_id=lab AND l.work_id=work AND l.sku_id=sku) AS e,
   coalesce((SELECT coalesce((SELECT sum(co.quantity) FROM public.inventory_consumptions_net co WHERE co.laboratory_id=lab AND co.work_id=work
       AND co.sku_id=sku AND co.work_revision=w.work_revision),0)
     -coalesce((SELECT sum(i.quantity) FROM public.inventory_consumption_inutilizations i WHERE i.laboratory_id=lab AND i.work_id=work AND i.sku_id=sku
       AND i.work_revision=w.work_revision),0)
    FROM public.works w WHERE w.laboratory_id=lab AND w.id=work),0) AS r,
   (SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_demand_differences d
    JOIN public.works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    WHERE d.laboratory_id=lab AND d.work_id=work AND d.sku_id=sku AND d.status='aceptada' AND d.work_revision=w.work_revision) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o
   OFFSET 0) b WHERE b.g
$$;

CREATE OR REPLACE FUNCTION public.inventory_material_lines(lab uuid, work_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(work_id uuid, sku_id uuid, estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric, open_unit boolean)
 LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.works'::regclass);
 RETURN QUERY
 WITH w AS MATERIALIZED (SELECT id,work_revision FROM public.works WHERE laboratory_id=lab AND (work_ids IS NULL OR id=ANY(work_ids))),
 b AS (SELECT k.work_id,k.sku_id,coalesce(sum(k.e),0)::numeric(14,4) AS e,
   coalesce(sum(k.r),0) AS r,coalesce(sum(k.a),0)::numeric(14,4) AS a,bool_or(k.o) AS o
 FROM (
   SELECT l.work_id,l.sku_id,l.quantity AS e,NULL::numeric AS r,NULL::numeric AS a,false AS o
     FROM public.inventory_work_demand_current_lines l JOIN w ON w.id=l.work_id WHERE l.laboratory_id=lab AND l.sku_id IS NOT NULL
   UNION ALL SELECT n.work_id,n.sku_id,NULL,n.quantity,NULL,n.open_unit_id IS NOT NULL AND n.quantity>0
     FROM public.inventory_consumptions_net_bulk(lab) n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision
   UNION ALL SELECT n.work_id,n.sku_id,NULL,-n.quantity,NULL,false
     FROM public.inventory_consumption_inutilizations n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,n.quantity,false
     FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab AND n.status='aceptada'
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.stock_reservations n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.inventory_consumptions n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
 ) k GROUP BY k.work_id,k.sku_id)
 SELECT b.work_id,b.sku_id,b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o FROM b;
END $$;

CREATE OR REPLACE FUNCTION public.health_material_canonical(lab uuid, work_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(work_id uuid, sku_id uuid, estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric, open_unit boolean, motivated numeric, has_consumption boolean)
 LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.works'::regclass);
 RETURN QUERY
 WITH motivos AS (SELECT co.work_id,co.sku_id,sum(co.excess_quantity) AS motivated FROM public.inventory_consumptions co
   JOIN public.works w ON (w.laboratory_id,w.id,w.work_revision)=(co.laboratory_id,co.work_id,co.work_revision)
   WHERE co.laboratory_id=lab AND (work_ids IS NULL OR co.work_id=ANY(work_ids)) GROUP BY co.work_id,co.sku_id)
 SELECT m.*,coalesce(c.motivated,0),c.work_id IS NOT NULL FROM public.inventory_material_lines(lab,work_ids) m
 LEFT JOIN motivos c ON (c.work_id,c.sku_id)=(m.work_id,m.sku_id);
END $$;

CREATE OR REPLACE FUNCTION public.health_material_work_canonical(lab uuid, work uuid)
 RETURNS TABLE(work_id uuid, sku_id uuid, estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric, open_unit boolean, motivated numeric, has_consumption boolean)
 LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.works'::regclass);
 RETURN QUERY
 WITH w AS (SELECT work_revision FROM public.works WHERE laboratory_id=lab AND id=work),
 keys AS (SELECT sku_id FROM public.inventory_work_demand_current_lines WHERE laboratory_id=lab AND work_id=work AND sku_id IS NOT NULL
   UNION SELECT sku_id FROM public.inventory_consumptions WHERE laboratory_id=lab AND work_id=work
   UNION SELECT sku_id FROM public.stock_reservations WHERE laboratory_id=lab AND work_id=work
   UNION SELECT sku_id FROM public.inventory_demand_differences WHERE laboratory_id=lab AND work_id=work
   UNION SELECT n.sku_id FROM public.inventory_consumption_inutilizations n JOIN w ON w.work_revision=n.work_revision WHERE n.laboratory_id=lab AND n.work_id=work),
 motivos AS (SELECT co.sku_id,sum(co.excess_quantity) AS motivated FROM public.inventory_consumptions co
   JOIN w ON w.work_revision=co.work_revision WHERE co.laboratory_id=lab AND co.work_id=work GROUP BY co.sku_id)
 SELECT work,k.sku_id,m.*,coalesce(c.motivated,0),c.sku_id IS NOT NULL FROM keys k
 CROSS JOIN w CROSS JOIN LATERAL public.inventory_material_line(lab,work,k.sku_id) m LEFT JOIN motivos c USING(sku_id);
END $$;

CREATE OR REPLACE FUNCTION public.health_custody_delivery_canonical(lab uuid, deliveries uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(delivery_movement_id uuid, por_resolver numeric, conservado numeric, consumido numeric, perdido numeric, registrada numeric, recibida numeric, faltante numeric, no_apto numeric, baja numeric, devuelto_up numeric, de_asignado numeric, de_pendiente numeric, corregido numeric, a_asignado numeric, a_pendiente numeric)
 LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.inventory_custody_entries'::regclass);
 RETURN QUERY
 SELECT e.delivery_movement_id,
        coalesce(sum(quantity) FILTER (WHERE kind='por_resolver'),0) AS por_resolver,coalesce(sum(quantity) FILTER (WHERE kind='conservado'),0) AS conservado,
        coalesce(sum(quantity) FILTER (WHERE kind='consumido'),0) AS consumido,coalesce(sum(quantity) FILTER (WHERE kind='perdido'),0) AS perdido,
        coalesce(sum(quantity) FILTER (WHERE kind='devolucion_registrada'),0) AS registrada,coalesce(sum(quantity) FILTER (WHERE kind='devolucion_recibida'),0) AS recibida,
        coalesce(sum(quantity) FILTER (WHERE kind='devolucion_faltante'),0) AS faltante,coalesce(sum(quantity) FILTER (WHERE kind='no_apto'),0) AS no_apto,
        coalesce(sum(quantity) FILTER (WHERE kind='baja'),0) AS baja,coalesce(sum(quantity) FILTER (WHERE kind='devuelto_up'),0) AS devuelto_up,
        coalesce(sum(quantity) FILTER (WHERE source='asignado'),0) AS de_asignado,coalesce(sum(quantity) FILTER (WHERE source='pendiente'),0) AS de_pendiente,
        -- D15 (051): el consumo corregido sale de lo consumido y vuelve a lo asignado o a por resolver.
        coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido'),0) AS corregido,
        coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido' AND target='asignado'),0) AS a_asignado,
        coalesce(sum(quantity) FILTER (WHERE kind='consumo_corregido' AND target='pendiente'),0) AS a_pendiente
      FROM public.inventory_custody_entries e WHERE e.laboratory_id=lab AND (deliveries IS NULL OR e.delivery_movement_id=ANY(deliveries)) GROUP BY e.delivery_movement_id;
END $$;

CREATE OR REPLACE FUNCTION public.health_custody_delivery_ledger(lab uuid)
 RETURNS TABLE(delivery_movement_id uuid, por_resolver numeric, conservado numeric, consumido numeric, perdido numeric, registrada numeric, recibida numeric, faltante numeric, no_apto numeric, baja numeric, devuelto_up numeric, de_asignado numeric, de_pendiente numeric, corregido numeric, a_asignado numeric, a_pendiente numeric)
 LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.inventory_custody_entries'::regclass);
 RETURN QUERY
 WITH state AS MATERIALIZED (SELECT public.health_custody_valid(lab) AS valid)
 SELECT f.id,f.por_resolver,f.conservado,f.consumido,f.perdido,f.registrada,f.recibida,f.faltante,f.no_apto,f.baja,f.devuelto_up,f.de_asignado,f.de_pendiente,f.corregido,f.a_asignado,f.a_pendiente FROM public.health_custody_delivery f,state WHERE f.laboratory_id=lab AND state.valid
 UNION ALL SELECT c.* FROM public.health_custody_delivery_canonical(lab,NULL) c,state WHERE NOT state.valid;
END $$;

CREATE OR REPLACE FUNCTION public.health_custody_consumption_ledger(lab uuid)
 RETURNS TABLE(consumption_id uuid, q numeric)
 LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.inventory_custody_entries'::regclass);
 RETURN QUERY
 WITH state AS MATERIALIZED (SELECT public.health_custody_valid(lab) AS valid)
 SELECT f.id,f.quantity FROM public.health_custody_consumption f,state WHERE f.laboratory_id=lab AND state.valid
 UNION ALL SELECT e.consumption_id,sum(e.quantity) FROM public.inventory_custody_entries e,state
   WHERE e.laboratory_id=lab AND e.kind='consumido' AND NOT state.valid GROUP BY e.consumption_id;
END $$;

-- Vistas: leen con la política de quien las consulta.
ALTER VIEW public.inventory_pending_demand SET (security_invoker=true);
ALTER VIEW public.inventory_consumptions_net SET (security_invoker=true);
ALTER VIEW public.inventory_purchase_receipt_lines_net SET (security_invoker=true);
ALTER VIEW public.inventory_initial_load_lines_net SET (security_invoker=true);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
   'inventory_capture_corrections', 'inventory_consumption_inutilizations', 'inventory_consumptions',
   'inventory_cost_running', 'inventory_count_lines', 'inventory_counts', 'inventory_custody_entries',
   'inventory_delivery_custody', 'inventory_delivery_returns', 'inventory_demand_differences',
   'inventory_demand_original_headers', 'inventory_demand_original_pairs', 'inventory_demand_original_state',
   'inventory_difference_consumptions', 'inventory_initial_load_lines', 'inventory_initial_loads',
   'inventory_locations', 'inventory_losses', 'inventory_lot_holds', 'inventory_lot_locations',
   'inventory_material_disposals', 'inventory_material_evaluations', 'inventory_movement_cost_snapshots',
   'inventory_open_units', 'inventory_purchase_order_lines', 'inventory_purchase_orders', 'inventory_purchase_quotes',
   'inventory_purchase_receipt_lines', 'inventory_purchase_receipts', 'inventory_purchase_requests',
   'inventory_quarantine_items', 'inventory_recalls', 'inventory_reorder_points', 'inventory_reservation_actions',
   'inventory_sku_profiles', 'inventory_suppliers', 'inventory_transfers', 'inventory_warehouse_profiles',
   'inventory_work_demand_current', 'inventory_work_demand_current_lines', 'inventory_work_material_coverage', 'skus',
   'stock_balances', 'stock_lots', 'stock_movements', 'stock_receptions', 'stock_reservations',
   'supplier_account_state', 'supplier_invoice_excess_authorizations', 'supplier_invoice_overpayment_marks',
   'supplier_invoice_receipts', 'supplier_invoices', 'supplier_payment_applications', 'supplier_payments', 'warehouses'
   ] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass('public.'||t) AND a.attname='laboratory_id'
    AND a.atttypid='uuid'::regtype AND NOT a.attisdropped) THEN
   RAISE EXCEPTION 'public.% no existe o no tiene laboratory_id uuid', t;
  END IF;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api
    USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())', t);
 END LOOP;
END $$;

-- Renovar solo los certificados que eran válidos y dejaron de serlo (propietario, mismos pasos que la 186, la 220, la 243 y la 245).
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m246_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m246_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado (RLS en inventory_custody_entries)';
 END IF;
 IF current_setting('innovatech.m246_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado (RLS en tablas vigiladas y funciones con guarda)';
 END IF;
 IF current_setting('innovatech.m246_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado (RLS en inventory_work_demand_current* y inventory_demand_original_*)';
 END IF;
 IF current_setting('innovatech.m246_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m246_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado (RLS en tablas vigiladas)';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m246_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m246_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m246_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m246_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m246_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m246_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 246 quedó inválido tras renovarlo';
 END IF;
END $$;
