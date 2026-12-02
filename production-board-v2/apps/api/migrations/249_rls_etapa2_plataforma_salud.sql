-- RLS, etapa 2, tanda 6, la última (DV-1130-04 y DV-1201-05, David, 2026-12-01): Plataforma y Salud. Modelo de la 245 a la 248.
--
-- 1. RLS en las 48 tablas con `laboratory_id` que quedaban sin ella (con esta migración no queda ninguna, 297 de 297; `laboratory_context`
--    no tiene `laboratory_id` y sigue fuera, y `oidc_attempts` tampoco lo tiene): `sites`, `attachment*` 5 con `attachments`, `audit_entries`, `bi*` 3,
--    `health*` 9 con `health_changes`, `notification*` 5 con `notifications`, `read*` 4 con `read_queries` y `read_query_items`,
--    `settings_current` y `settings_versions`, `scheduler*` 2, `staff_members` y `staff_badge_pins`, `user*` 8 con `users`, `user_roles` y
--    `user_grants`, `roles`, `role_permissions`, `sessions`, y las bitácoras de «al final» que no son `health*` (`history_changes`,
--    `history_new_orders` y `unit_changes`). ENABLE sin FORCE (el propietario es superusuario y se salta RLS) y una política para el rol runtime,
--    `laboratory_id = public.laboratorio_sesion()` en USING y WITH CHECK. La lista es explícita: la prueba rls-plataforma-salud.test.js
--    falla si una tabla con `laboratory_id` aparece sin RLS y no está en su lista de excepciones justificadas (vacía: ninguna).
-- 2. Autenticación. Se revisó cada camino que toca `users`, `user_identities`, `user_invitations`, `sessions`, `roles`, `role_permissions`,
--    `user_roles`, `user_grants` y `user_profiles`: login, OIDC, resolución del usuario por `user_identities`, sesiones y
--    invitaciones corren dentro de `createApp`, y su único pool de la aplicación nace con `dbConLaboratorio(config.db, config.labId)`
--    (`conexiones.js`): el laboratorio sale de `laboratory_context` en el servidor y todas sus conexiones llevan la variable desde el
--    arranque. La única conexión del rol runtime sin variable es la de arranque de `app.js`, que solo lee `laboratory_context` (fuera
--    de RLS) y se cierra antes de crear el pool. `oidc_attempts` no tiene `laboratory_id` y no entra. `accept_user_invitation` y
--    `admin_*` son SECURITY DEFINER (dueño superusuario, se saltan RLS): ver el punto 4. Ninguna tabla de autenticación necesita
--    leerse sin la variable, así que ninguna queda fuera.
-- 3. Requisito (a) de la etapa 2. Funciones SECURITY INVOKER que leen estas tablas y que el rol runtime puede llamar sin
--    pasar por una escritura: (i) `inventory_purchase_policy(lab)` leía `settings_current` y, sin variable de sesión, caía en su
--    valor por omisión (`requiere_aprobacion: true`) en lugar de la política real: ahora falla cerrado (42501) con
--    `laboratorio_exigido`, con el mismo resultado con la variable propia; (ii) `health_production_valid`, `health_custody_valid` y
--    `health_material_valid` leen su certificado `*_state`: sin variable no lo ven y devuelven falso (cerrado, nunca «válido»);
--    (iii) `require_command_authority*` e `inventory_require_authority` (tanda 5) fallan con NO_AUTORIZADO sin variable; (iv)
--    `health_custody_*_ledger` ya fallan cerrado (246). El resto son disparadores de guarda (`guard_*`, `capture_*`,
--    `check_*`, `destajo_materializar`, `close_nonconformities_on_order_cancel`, `restrict_manual_grant_mutation`) que corren dentro de
--    la escritura de quien los dispara, y esa escritura ya exige la variable (USING y WITH CHECK): sin ella la guarda no ve su
--    configuración y la escritura se rechaza igualmente con 42501. Ninguna da «válido» ni «cero» por haber visto cero filas.
-- 4. Funciones SECURITY DEFINER que mencionan estas tablas (51, dueño `innovatech_owner`, superusuario: se saltan RLS por
--    DV-1201-05, opción 1; todas fijan `search_path`). Se revisó que filtren por `laboratory_id` (argumento, `NEW`/`OLD` o
--    `single_laboratory()`), con estas excepciones deliberadas y anotadas: `accept_user_invitation` busca `user_identities` por
--    emisor y cuenta sin `laboratory_id` (una cuenta del proveedor de identidad pertenece a una sola persona en la instalación,
--    que tiene un solo laboratorio; es lo que quiere el índice único de identidades); `history_change_valid` pregunta si
--    existe cualquier fila de `history_new_orders` (marcador global); los disparadores `health_*_changed` borran el
--    certificado completo en TRUNCATE; `history_record_change` y `unit_record_change` escriben sus bitácoras con el
--    laboratorio de la fila o el global de la instalación. No se redefine ninguna.
-- 5. Bitácoras de Salud (salud-cache.js). `health_changes`, `history_changes`, `unit_changes` e `history_new_orders` quedan con RLS y
--    política. Sus escritores son disparadores SECURITY DEFINER (dueño: se saltan RLS); el rol runtime solo las lee, con la
--    variable. La cobertura de `salud-cache.js` ya exige, para `health_changes` (y su equivalente de Historial y Unidades), política
--    y `laboratorio_sesion()` no nulo en la sesión: sin variable, o con otro laboratorio, la caché no reutiliza y no da un resultado
--    falso; con la variable de la instalación reutiliza como antes. Los certificados `health_*_state` solo los lee la API con la
--    variable o las funciones del propietario; sus `*_refresh` son SECURITY DEFINER.
-- 6. Vistas. Ninguna vista lee estas tablas (las cuatro vistas del esquema son `inventory_*` y ya son `security_invoker`).
-- 7. Huellas. Encender RLS en una tabla vigilada invalida el certificado que la vigila. Medido tabla por tabla en una base nueva,
--    encender RLS con su política cambia: Producción con `health_production_facts` y `health_production_state`; Custodia con
--    `health_custody_consumption`, `health_custody_delivery` y `health_custody_state`; Material con `health_material_facts`,
--    `health_material_keys` y `health_material_state`; Historial con `history_changes` e `history_new_orders`; Unidades con
--    `attachments`, `sites`, `staff_members`, `users`, `unit_changes`, `health_material_facts`, `health_material_keys` y
--    `health_material_state`. Demanda original no cambia con ninguna. Se anota cuáles eran válidos antes; al final se renuevan, con
--    la reconstrucción de su propietario (como la 186, la 220, la 243 y de la 245 a la 248), solo los que eran válidos y dejaron de
--    serlo. Un certificado que ya era inválido por otra causa no se toca ni se esconde. Si un certificado válido sigue inválido tras
--    renovarlo, la migración aborta. Con `laboratory_context` vacío (instalación nueva antes de `npm run instalar`) `bool_and` sobre
--    cero filas da NULL, que `coalesce` vuelve falso: no se renueva ni se aborta nada.

DO $$
BEGIN
 PERFORM set_config('innovatech.m249_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m249_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m249_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m249_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m249_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m249_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
 'attachment_contents', 'attachment_objects', 'attachment_visibility_changes', 'attachment_withdrawals',
 'attachments', 'audit_entries', 'bi_forecast_snapshots', 'bi_strategies',
 'bi_strategy_events', 'health_changes', 'health_custody_consumption', 'health_custody_delivery',
 'health_custody_state', 'health_material_facts', 'health_material_keys', 'health_material_state',
 'health_production_facts', 'health_production_state', 'history_changes', 'history_new_orders',
 'notification_reads', 'notification_resolutions', 'notification_rules', 'notification_unread_marks',
 'notifications', 'read_queries', 'read_query_items', 'read_version_items',
 'read_versions', 'role_permissions', 'roles', 'scheduler_runs',
 'scheduler_settings_versions', 'sessions', 'settings_current', 'settings_versions',
 'sites', 'staff_badge_pins', 'staff_members', 'unit_changes',
 'user_dentist_links', 'user_grants', 'user_identities', 'user_invitations',
 'user_preferences', 'user_profiles', 'user_roles', 'users'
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

-- Requisito (a): `inventory_purchase_policy` falla cerrado (42501) cuando RLS aplica al llamador sobre `settings_current` y su sesión no
-- es la de `lab`. Misma lógica, mismo resultado con la variable propia (o con el propietario, que no depende de RLS); pasa de SQL en línea
-- a plpgsql para que la guarda corra aunque no haya filas que ver. Conserva sus permisos (CREATE OR REPLACE no los toca).
CREATE OR REPLACE FUNCTION public.inventory_purchase_policy(lab uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.settings_current'::regclass);
 RETURN coalesce((SELECT v.payload||jsonb_build_object('revision',v.revision) FROM public.settings_current s
   JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
   WHERE s.laboratory_id=lab AND s.scope='inventario.compras'),jsonb_build_object('requiere_aprobacion',true,'revision',NULL));
END $$;

-- Renovar solo los certificados que eran válidos y dejaron de serlo (propietario, mismos pasos que la 186, la 220, la 243, la 245, la 246 y la 247).
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m249_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m249_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m249_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m249_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m249_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m249_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m249_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m249_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m249_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m249_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m249_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m249_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 249 quedó inválido tras renovarlo';
 END IF;
END $$;
