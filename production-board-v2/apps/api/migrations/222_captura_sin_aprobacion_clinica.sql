-- CAP-12 (David, 2026-11-09): se retiran la aprobación interna de la clínica (R-230) y la política «Quién ve los
-- presupuestos» con su persona designada. Los pedidos de la clínica llegan directo a «Por aceptar»; el presupuesto lo
-- ve siempre el administrador de la clínica y, con la casilla «Mis dentistas ven los precios» (212), su personal y
-- sus dentistas (R-231 reescrita).
-- Las tablas de la 124 conservan su historia: no se borran ni reciben altas. Las columnas clinic_approves_orders,
-- budget_visibility y budget_user_id (104) quedan sin uso; capture_save_policy ya solo guarda los valores neutros.

-- Ninguna orden queda en espera de la clínica: una solicitud que estaba abierta deja de bloquear y la orden vuelve a
-- ser un borrador que se envía directo al laboratorio.
CREATE OR REPLACE FUNCTION public.capture_pending_clinic_approval(lab uuid,ord uuid) RETURNS uuid LANGUAGE sql STABLE
 SET search_path=pg_catalog,pg_temp AS $$ SELECT NULL::uuid $$;
REVOKE ALL ON FUNCTION public.capture_pending_clinic_approval(uuid,uuid) FROM PUBLIC;

-- Sin altas nuevas en las tablas de aprobación.
CREATE OR REPLACE FUNCTION public.capture_guard_clinic_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO'; END $$;
CREATE OR REPLACE FUNCTION public.capture_guard_clinic_decision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO'; END $$;

-- La firma se conserva; la aprobación de la clínica y la persona designada ya no se aceptan.
CREATE OR REPLACE FUNCTION public.capture_save_policy(actor uuid,operation uuid,customer uuid,who text,approval boolean,visible text[],budgets text,designated uuid,required boolean,expected bigint,why text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();actual bigint;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarPoliticasCaptura','configuracion.gestionar');
 IF approval IS DISTINCT FROM false OR budgets IS DISTINCT FROM 'todos' OR designated IS NOT NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS'; END IF;
 PERFORM 1 FROM public.customers WHERE laboratory_id=lab AND id=customer AND kind='clinic' AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SOLO_CLINICA'; END IF;
 SELECT revision INTO actual FROM public.customer_portal_settings WHERE laboratory_id=lab AND customer_id=customer FOR UPDATE;
 IF coalesce(actual,0)<>expected THEN RAISE EXCEPTION 'REVISION_CAMBIO'; END IF;
 actual:=coalesce(actual,0)+1;
 INSERT INTO public.customer_portal_policy_versions(laboratory_id,customer_id,revision,who_creates_orders,clinic_approves_orders,visibility,budget_visibility,budget_user_id,branch_required,actor_id,reason)
 VALUES(lab,customer,actual,who,false,visible,'todos',NULL,required,actor,btrim(why));
 INSERT INTO public.customer_portal_settings(laboratory_id,customer_id,who_creates_orders,who_approves_charges,visibility,revision,capture_confirmed_at,clinic_approves_orders,budget_visibility,budget_user_id)
 VALUES(lab,customer,who,'laboratorio',visible,actual,clock_timestamp(),false,'todos',NULL)
 ON CONFLICT(laboratory_id,customer_id) DO UPDATE SET who_creates_orders=EXCLUDED.who_creates_orders,who_approves_charges='laboratorio',visibility=EXCLUDED.visibility,revision=actual,capture_confirmed_at=EXCLUDED.capture_confirmed_at,clinic_approves_orders=false,budget_visibility='todos',budget_user_id=NULL;
 UPDATE public.customer_profiles SET branch_required=required,revision=revision+1 WHERE laboratory_id=lab AND customer_id=customer;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE'; END IF;
 RETURN actual;
END $$;
