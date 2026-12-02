-- RLS, etapa 2, tanda 4 (DV-1130-04 y DV-1201-05, David, 2026-12-01): Producción y calidad. Modelo de la 245 y la 246.
--
-- 1. RLS en las 40 tablas con `laboratory_id` de Producción y calidad: `production*` 11, `quality*` 4, `reworks`, `nonconformities`,
--    `stations` y `station_devices`, `route_nodes` y `route_versions`, `piecework*` 3, `payroll*` 8 y `work*` 8 (las del plan de
--    tasks.md, con la nómina de destajo). ENABLE sin FORCE (el propietario es superusuario y se salta RLS) y una política para el
--    rol runtime, `laboratory_id = public.laboratorio_sesion()` en USING y WITH CHECK. La lista es explícita: la prueba
--    rls-produccion.test.js falla si una tabla de estos prefijos aparece sin RLS o sin política. `laboratory_context` sigue fuera.
--    Quedan fuera a propósito `unit_changes` e `history_changes` (con `health_changes`, tablas de bitácora que salud-cache.js
--    excluye de la cobertura: se analizan al final) e `history_new_orders` (marcador de Historial, con ellas).
-- 2. Vistas. Ninguna vista lee estas tablas con los privilegios de su dueño: `inventory_pending_demand` (que lee
--    `production_units`) ya es `security_invoker` desde la 246.
-- 3. Requisito (a) de la etapa 2. Con RLS y sin variable de sesión, una función SECURITY INVOKER que lee estas tablas ve cero
--    filas. De las que sirven a Salud: `health_production_canonical(lab, units)` (lee `production_unit_events` y
--    `piecework_participations`; la usan Inteligencia y la comparación con las cifras guardadas) devolvería cero filas, es decir
--    «sin salidas sin técnico», y `unit_change_relevant(lab, scope, ref)` (la usa salud-cache.js para decidir si un cambio de
--    Unidades afecta a la caché) devolvería falso para `order` y `work`, o sea «el cambio no importa». Las dos llaman ahora a
--    `public.laboratorio_exigido(lab, tabla)` (246) y fallan cerrado (42501); la segunda sigue en SQL en línea y con la guarda
--    dentro de un CASE (que fija el orden de evaluación). Las demás funciones invoker que mencionan estas tablas son
--    disparadores de guarda (`guard_*`, `check_*`, `quality_next_folio`, `payroll_period_code`, `destajo_materializar`,
--    `close_nonconformities_on_order_cancel`): corren dentro de la escritura de quien las dispara y esa escritura ya exige la
--    variable (USING y WITH CHECK), salvo `guard_collection_decision` (069/070), en `collection_decisions` (tanda 5), que sin
--    variable tampoco ve la orden y falla cerrado. `health_production_valid`, `history_change_valid` y `unit_change_valid` solo comparan la huella
--    del catálogo con su certificado (`history_change_valid` lee `history_new_orders` como SECURITY DEFINER); no leen estas tablas
--    como el llamador.
-- 4. Huellas. Encender RLS en una tabla vigilada invalida el certificado que la vigila; redefinir una función firmada invalida el
--    suyo. Se anota cuáles eran válidos antes; al final se renuevan, con la reconstrucción de su propietario (como la 186, la 220,
--    la 243, la 245 y la 246), solo los que eran válidos y dejaron de serlo. Un certificado que ya era inválido por otra causa no
--    se toca ni se esconde. Si un certificado válido sigue inválido tras renovarlo, la migración aborta. Medido tabla por tabla
--    (ver tasks.md y rls-produccion.test.js). Con `laboratory_context` vacío (instalación nueva antes de `npm run instalar`)
--    `bool_and` sobre cero filas da NULL, que `coalesce` vuelve falso: no se renueva ni se aborta nada.

DO $$
BEGIN
 PERFORM set_config('innovatech.m247_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m247_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m247_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m247_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m247_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m247_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- Requisito (a): `health_production_canonical` falla cerrado sin la variable de sesión. Misma lógica y mismas columnas; pasa a plpgsql
-- (con `#variable_conflict use_column`, como resuelve un SQL en línea) para que la guarda corra aunque no haya filas que ver.
-- Conserva sus permisos (CREATE OR REPLACE no los toca).
CREATE OR REPLACE FUNCTION public.health_production_canonical(lab uuid, units uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(id uuid, den integer, tecnico integer, participacion integer, inicio integer, salidas_sin_tecnico integer, salidas_sin_participacion integer)
 LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.production_unit_events'::regclass);
 RETURN QUERY
 SELECT e.unit_id,count(*) FILTER(WHERE e.type='salida')::int,
   count(*) FILTER(WHERE e.type='salida' AND e.technician_staff_id IS NOT NULL)::int,
   count(*) FILTER(WHERE e.type='salida' AND pp.source_event_id IS NOT NULL)::int,
   count(*) FILTER(WHERE e.type='salida' AND e.ult_inicio>coalesce(e.ult_entrada,0))::int,
   count(*) FILTER(WHERE e.type='salida' AND e.technician_staff_id IS NULL AND e.from_station_id IS NOT NULL)::int,
   count(*) FILTER(WHERE e.type='salida' AND pp.source_event_id IS NULL AND e.from_station_id IS NOT NULL
     AND public.origen_sin_destajo(e.data) IS NULL)::int
 FROM (SELECT e.*,max(e.seq) FILTER(WHERE e.type='inicio') OVER w AS ult_inicio,
     max(e.seq) FILTER(WHERE e.type='entrada') OVER w AS ult_entrada
   FROM public.production_unit_events e WHERE e.laboratory_id=lab AND e.type IN ('entrada','inicio','salida')
     AND (units IS NULL OR e.unit_id=ANY(units))
   WINDOW w AS (PARTITION BY e.unit_id ORDER BY e.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)) e
 LEFT JOIN public.piecework_participations pp ON (pp.laboratory_id,pp.source_event_id)=(lab,e.id)
 GROUP BY e.unit_id;
END $$;

-- Requisito (a): `unit_change_relevant` falla cerrado sin la variable de sesión (antes daba falso para `order` y `work`). Sigue en SQL.
CREATE OR REPLACE FUNCTION public.unit_change_relevant(lab uuid, scope text, reference uuid) RETURNS boolean
 LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN public.laboratorio_exigido(lab,'public.production_units'::regclass) THEN
  scope IN ('global','unit') OR (scope='order' AND EXISTS(SELECT 1 FROM public.production_units p WHERE p.laboratory_id=lab AND p.order_id=reference))
  OR (scope='work' AND EXISTS(SELECT 1 FROM public.production_units p WHERE p.laboratory_id=lab AND p.work_id=reference)) END
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
   'nonconformities', 'payroll_adjustments', 'payroll_cancellation_requests', 'payroll_lines', 'payroll_payments',
   'payroll_periods', 'payroll_run_items', 'payroll_runs', 'payroll_settlements', 'piecework_participation_versions',
   'piecework_participations', 'piecework_quarantine', 'production_board_versions', 'production_header_change_units',
   'production_header_changes', 'production_lines', 'production_routes', 'production_scans', 'production_step_times',
   'production_time_sets', 'production_unit_events', 'production_units', 'production_work_changes',
   'quality_checklist_versions', 'quality_checklists', 'quality_folio_counters', 'quality_inspections', 'reworks',
   'route_nodes', 'route_versions', 'station_devices', 'stations', 'work_admin', 'work_assignments',
   'work_commitment_changes', 'work_line_connectors', 'work_line_teeth', 'work_lines', 'work_route_adjustments',
   'work_versions'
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

-- Renovar solo los certificados que eran válidos y dejaron de serlo (propietario, mismos pasos que la 186, la 220, la 243, la 245 y la 246).
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m247_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m247_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m247_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m247_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m247_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m247_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m247_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m247_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m247_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m247_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m247_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m247_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 247 quedó inválido tras renovarlo';
 END IF;
END $$;
