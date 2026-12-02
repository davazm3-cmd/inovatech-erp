-- RLS, etapa 2, tanda 2 (DV-1130-04 y DV-1201-05, David, 2026-12-01): Captura y órdenes. Modelo de la 243.
--
-- 1. RLS en las 78 tablas con `laboratory_id` de `order*` (48, con `orders`), `capture*` (27; `capture_system_reasons` es un
--    catálogo global sin `laboratory_id` y no entra), `works`, `business_events` y `event_resolutions`: ENABLE sin FORCE (el
--    propietario es superusuario y se salta RLS de todos modos) y una política para el rol runtime, `laboratory_id =
--    public.laboratorio_sesion()` en USING y WITH CHECK. Sin variable de sesión, o con otro laboratorio, el rol runtime no ve ni
--    escribe filas. La lista es explícita: una tabla futura con esos prefijos nace con su RLS y su política, y la prueba
--    rls-captura-ordenes.test.js falla si aparece una sin ellas. `laboratory_context` sigue fuera.
-- 2. Requisito (a) de la etapa 2 (tasks.md). De los consumidores SQL de los `*_valid()` de Salud, solo uno lee una tabla de esta
--    tanda con los privilegios de quien lo llama: `inventory_demand_original_valid(lab)` (SECURITY INVOKER) cuenta como válido
--    «ninguna obra sin demanda actual» leyendo `works`; con RLS y sin variable de sesión vería cero obras y esa condición se
--    cumpliría de balde. Se redefine (CREATE OR REPLACE, mismos privilegios) para que devuelva falso cuando RLS aplica al
--    llamador y su sesión no es la de `lab`. El propietario y las funciones SECURITY DEFINER (history_change_valid,
--    unit_change_valid, capture_frozen_*_valid) se saltan RLS y ven las filas reales, no cero. Las demás `*_valid` solo comparan
--    la huella del catálogo con su certificado y no leen tablas de la tanda.
-- 3. Huellas. Las de Producción, Custodia, Material, Demanda, Historial y Unidades ya firman `relrowsecurity` y `pg_policy` de
--    sus tablas vigiladas (243). Encender RLS en una tabla que vigilan (works: Material y Demanda; orders y order_admin:
--    Historial y Unidades, entre otras) invalida su certificado. Se anota cuáles eran válidos antes; al final se renuevan, con la
--    reconstrucción de su propietario (como la 186, la 220 y la 243), solo los que eran válidos y dejaron de serlo. Un
--    certificado que ya era inválido por otra causa no se toca ni se esconde. Si un certificado válido sigue inválido tras
--    renovarlo, la migración aborta. Con `laboratory_context` vacío (instalación nueva antes de `npm run instalar`) `bool_and`
--    sobre cero filas da NULL, que `coalesce` vuelve falso: no se renueva ni se aborta nada, porque aún no hay certificado
--    ni estado; las filas de estado las crean después los disparadores iniciales con la huella vigente, ya con RLS.

DO $$
BEGIN
 PERFORM set_config('innovatech.m245_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m245_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m245_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m245_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m245_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m245_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- Requisito (a): fallar cerrado cuando RLS aplica al llamador y su sesión no es la del laboratorio consultado.
CREATE OR REPLACE FUNCTION public.inventory_demand_original_valid(lab uuid) RETURNS boolean
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT (NOT pg_catalog.row_security_active('public.works'::regclass) OR coalesce(public.laboratorio_sesion()=lab,false))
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

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
   'business_events', 'capture_change_notice_contexts', 'capture_change_request_applications',
   'capture_clinic_approval_notice_contexts', 'capture_clinical_messages', 'capture_clinical_reasons',
   'capture_clinical_reports', 'capture_color_guide_versions', 'capture_color_guides', 'capture_color_tones',
   'capture_commercial_state', 'capture_commercial_versions', 'capture_duplicate_serialization',
   'capture_edit_order_quote_acceptances', 'capture_edit_order_quote_previews', 'capture_new_order_quote_acceptances',
   'capture_new_order_quote_previews', 'capture_order_history_edits', 'capture_portal_invitation_intents',
   'capture_portal_lifecycle', 'capture_portal_user_requests', 'capture_preparations',
   'capture_prepared_file_contents', 'capture_prepared_files', 'capture_prepared_links', 'capture_quote_previews',
   'capture_request_notice_contexts', 'capture_urgency_changes', 'event_resolutions', 'order_admin',
   'order_archive_events', 'order_attachment_works', 'order_change_request_attachments',
   'order_change_request_events', 'order_change_requests', 'order_clinic_approval_request_works',
   'order_clinic_approval_requests', 'order_clinic_approvals', 'order_context_branch_scope',
   'order_context_dentist_scope', 'order_context_grants', 'order_context_orders', 'order_contexts',
   'order_deliveries', 'order_delivery_units', 'order_events', 'order_export_works', 'order_exports',
   'order_group_members', 'order_groups', 'order_header_change_works', 'order_header_changes',
   'order_header_versions', 'order_message_notice_contexts', 'order_message_reads', 'order_messages', 'order_notes',
   'order_output_log', 'order_output_works', 'order_prepayments', 'order_price_lines', 'order_proof_events',
   'order_proofs', 'order_quote_works', 'order_quotes', 'order_repetition_works', 'order_repetitions',
   'order_review_works', 'order_reviews', 'order_scan_links', 'order_sent_item_corrections', 'order_sent_item_works',
   'order_sent_items', 'order_state_changes', 'order_terminations', 'order_tooth_states', 'orders', 'works'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass('public.'||t) AND a.attname='laboratory_id'
    AND a.atttypid='uuid'::regtype AND NOT a.attisdropped) THEN
   RAISE EXCEPTION 'public.% no existe o no tiene laboratory_id uuid', t;
  END IF;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api
    USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())', t);
 END LOOP;
END $$;

-- Renovar solo los certificados que eran válidos y dejaron de serlo (propietario, mismos pasos que la 186, la 220 y la 243).
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m245_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado (RLS en tablas vigiladas)';
 END IF;
 IF current_setting('innovatech.m245_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado (RLS en tablas vigiladas)';
 END IF;
 IF current_setting('innovatech.m245_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado (RLS en works)';
 END IF;
 IF current_setting('innovatech.m245_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado (RLS en works, business_events y event_resolutions; inventory_demand_original_valid redefinida arriba con la guarda row_security_active)';
 END IF;
 IF current_setting('innovatech.m245_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado (RLS en orders y order_admin)';
 END IF;
 IF current_setting('innovatech.m245_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado (RLS en tablas vigiladas)';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m245_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m245_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m245_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m245_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m245_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m245_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 245 quedó inválido tras renovarlo';
 END IF;
END $$;
