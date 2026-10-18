-- L18: las políticas de Captura son configuración del laboratorio.
-- Mantener la comprobación en la función SECURITY DEFINER, además de la ruta HTTP.
CREATE OR REPLACE FUNCTION public.capture_save_policy(actor uuid,operation uuid,customer uuid,who text,approval boolean,visible text[],budgets text,designated uuid,required boolean,expected bigint,why text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();actual bigint;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarPoliticasCaptura','configuracion.gestionar');
 PERFORM 1 FROM public.customers WHERE laboratory_id=lab AND id=customer AND kind='clinic' AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SOLO_CLINICA'; END IF;
 IF designated IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_contexts WHERE laboratory_id=lab AND user_id=designated AND customer_id=customer AND active AND kind IN ('clinic_admin','clinic_staff','clinic_dentist')) THEN RAISE EXCEPTION 'USUARIO_INVALIDO'; END IF;
 SELECT revision INTO actual FROM public.customer_portal_settings WHERE laboratory_id=lab AND customer_id=customer FOR UPDATE;
 IF coalesce(actual,0)<>expected THEN RAISE EXCEPTION 'REVISION_CAMBIO'; END IF;
 actual:=coalesce(actual,0)+1;
 INSERT INTO public.customer_portal_policy_versions(laboratory_id,customer_id,revision,who_creates_orders,clinic_approves_orders,visibility,budget_visibility,budget_user_id,branch_required,actor_id,reason)
 VALUES(lab,customer,actual,who,approval,visible,budgets,designated,required,actor,btrim(why));
 INSERT INTO public.customer_portal_settings(laboratory_id,customer_id,who_creates_orders,who_approves_charges,visibility,revision,capture_confirmed_at,clinic_approves_orders,budget_visibility,budget_user_id)
 VALUES(lab,customer,who,'laboratorio',visible,actual,clock_timestamp(),approval,budgets,designated)
 ON CONFLICT(laboratory_id,customer_id) DO UPDATE SET who_creates_orders=EXCLUDED.who_creates_orders,who_approves_charges='laboratorio',visibility=EXCLUDED.visibility,revision=actual,capture_confirmed_at=EXCLUDED.capture_confirmed_at,clinic_approves_orders=EXCLUDED.clinic_approves_orders,budget_visibility=EXCLUDED.budget_visibility,budget_user_id=EXCLUDED.budget_user_id;
 UPDATE public.customer_profiles SET branch_required=required,revision=revision+1 WHERE laboratory_id=lab AND customer_id=customer;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE'; END IF;
 RETURN actual;
END $$;
