-- RLS, etapa 2, tanda 5 (DV-1130-04 y DV-1201-05, David, 2026-12-01): Clientes, catálogo y finanzas. Modelo de la 245, la 246 y la 247.
--
-- 1. RLS en las 60 tablas con `laboratory_id` de Clientes, catálogo y finanzas: `customer*` 10, `dentist*` 2, `catalog*` 7,
--    `price_list*` 2, `crm_notes`, `tech_catalog*` 2, `removable_*` 2, `recipe*` 3, `collection*` 4, `charge*` 2, `payment*` 2,
--    `equipment*` 8, y los restos de Captura y órdenes que la 245 no cubrió por prefijo: `operations`, `event_deliveries`,
--    `event_retries`, `resolution_rectifications`, `resume_audit`, `recepcion_intent_closures`, `resolucion_intent_closures`,
--    `surtido_intent_closures`, `exocad_pilot_tests`, `manual_payment_grant_*` 3, `patient_data_exports` e
--    `incorporation_config` con `incorporation_config_versions` (configuración de la incorporación de órdenes, de Captura). No hay
--    tablas de Facturación (`invoice*`, `cfdi*`, `credit*`, `discount*`) con `laboratory_id`: no existen en el esquema.
--    ENABLE sin FORCE (el propietario es superusuario y se salta RLS) y una política para el rol runtime,
--    `laboratory_id = public.laboratorio_sesion()` en USING y WITH CHECK. La lista es explícita: la prueba
--    rls-clientes-finanzas.test.js falla si una tabla de estos prefijos aparece sin RLS o sin política. `laboratory_context`
--    sigue fuera. Quedan para la tanda 6 `sites`, `attachment*`, `user*`/`role*`/`staff*`/`audit*`, `notification*`, `read*`,
--    `settings*`, `scheduler*`, `bi*`, `health*`, `sessions` y `roles`; al final, `health_changes`, `history_changes`,
--    `history_new_orders` y `unit_changes`.
-- 2. Vistas. Ninguna vista lee estas tablas (las cuatro vistas del esquema son `inventory_*` y ya son `security_invoker`).
-- 3. Requisito (a) de la etapa 2. Ninguna función invoker que sirva a Salud lee estas tablas como el llamador: los
--    `*_valid()` comparan huellas con su certificado y `unit_change_fingerprint()` solo lee el catálogo de PostgreSQL. Las
--    funciones invoker que sí las leen son (i) `require_command_authority`, `require_command_authority_any` e
--    `inventory_require_authority`, que buscan la fila de `operations` y lanzan `NO_AUTORIZADO` si no la ven: con RLS y sin
--    variable de sesión (o con otro laboratorio) fallan cerradas, que es lo correcto; (ii) disparadores de guarda (`guard_*`,
--    `check_*`, `capture_*`, `operation_terminal`, `restrict_manual_grant_mutation`) que corren dentro de la escritura de
--    quien los dispara y esa escritura ya exige la variable (USING y WITH CHECK). `guard_collection_decision` (069/070), que
--    lee `operations`, `charges`, `payment_applications`, `charge_credits`, `collection_decision_reversals` y
--    `production_units` (tanda 4) desde un BEFORE INSERT de `collection_decisions`, sin variable no ve la operación y lanza
--    `NO_AUTORIZADO` antes de la comprobación de RLS; con la variable propia ve lo mismo que antes. Ninguna da «válido» o
--    «cero» por haber visto cero filas. No hace falta redefinir ninguna función.
-- 4. Funciones SECURITY DEFINER que mencionan estas tablas (73, dueño `innovatech_owner`, superusuario: se saltan RLS por
--    DV-1201-05, opción 1): todas fijan `search_path` y filtran por `laboratory_id` (argumento, `NEW`/`OLD` o
--    `single_laboratory()`); se revisó que ninguna lea o escriba sin él.
-- 5. Huellas. Encender RLS en una tabla vigilada invalida el certificado que la vigila. Se anota cuáles eran válidos antes; al
--    final se renuevan, con la reconstrucción de su propietario (como la 186, la 220, la 243, la 245, la 246 y la 247), solo los
--    que eran válidos y dejaron de serlo. Un certificado que ya era inválido por otra causa no se toca ni se esconde. Si un
--    certificado válido sigue inválido tras renovarlo, la migración aborta. Medido tabla por tabla (ver tasks.md y
--    rls-clientes-finanzas.test.js). Con `laboratory_context` vacío (instalación nueva antes de `npm run instalar`)
--    `bool_and` sobre cero filas da NULL, que `coalesce` vuelve falso: no se renueva ni se aborta nada.

DO $$
BEGIN
 PERFORM set_config('innovatech.m248_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m248_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m248_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m248_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m248_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m248_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
 'catalog_exocad_versions', 'catalog_item_route_alternates', 'catalog_item_routing', 'catalog_item_version_roles',
 'catalog_item_versions', 'catalog_items', 'catalog_price_reviews', 'charge_credits',
 'charges', 'collection_activities', 'collection_cases', 'collection_decision_reversals',
 'collection_decisions', 'crm_notes', 'customer_account_state', 'customer_branches',
 'customer_contacts', 'customer_dentists', 'customer_portal_policy_versions', 'customer_portal_settings',
 'customer_price_visibility_versions', 'customer_profiles', 'customer_urgency_versions', 'customers',
 'dentist_profiles', 'dentists', 'equipment', 'equipment_alert_notices',
 'equipment_blocks', 'equipment_events', 'equipment_maintenance_plans', 'equipment_usage_records',
 'equipment_work_order_lines', 'equipment_work_orders', 'event_deliveries', 'event_retries',
 'exocad_pilot_tests', 'incorporation_config', 'incorporation_config_versions', 'manual_payment_grant_events',
 'manual_payment_grant_operations', 'manual_payment_grant_state', 'operations', 'patient_data_exports',
 'payment_applications', 'payments', 'price_list_items', 'price_lists',
 'recepcion_intent_closures', 'recipe_lines', 'recipe_versions', 'recipes',
 'removable_major_connectors', 'removable_size_cells', 'resolucion_intent_closures', 'resolution_rectifications',
 'resume_audit', 'surtido_intent_closures', 'tech_catalog_items', 'tech_catalog_versions'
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

-- Renovar solo los certificados que eran válidos y dejaron de serlo (propietario, mismos pasos que la 186, la 220, la 243, la 245, la 246 y la 247).
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m248_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m248_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m248_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m248_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m248_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m248_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m248_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m248_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m248_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m248_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m248_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m248_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 248 quedó inválido tras renovarlo';
 END IF;
END $$;
