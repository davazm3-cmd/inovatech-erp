-- Captura F1 R11-28/R30/R33/R229. No datos reales ni políticas de fábrica.
-- Contrato de ensayo v2 preservado; captura-v1 exige confirmación explícita.
ALTER TABLE public.order_contexts DROP CONSTRAINT order_contexts_kind_check;
ALTER TABLE public.order_contexts ADD CONSTRAINT order_contexts_kind_check CHECK(kind IN ('independent_dentist','clinic_dentist','clinic_admin','clinic_staff','lab_staff','lab_admin','technician'));
ALTER TABLE public.order_contexts DROP CONSTRAINT order_contexts_check1;
ALTER TABLE public.order_contexts ADD COLUMN capture_duty text CHECK(capture_duty IS NULL OR capture_duty='reception'),
 ADD COLUMN dentist_scope_restricted boolean NOT NULL DEFAULT false,
 ADD COLUMN branch_scope_restricted boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT capture_context_customer CHECK(
  (kind IN ('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') AND customer_id IS NOT NULL)
  OR (kind='lab_staff' AND (customer_id IS NOT NULL OR capture_duty IS NOT DISTINCT FROM 'reception'))
  OR (kind IN ('technician','lab_admin') AND customer_id IS NULL)),
 ADD CONSTRAINT capture_context_customer_unique UNIQUE(laboratory_id,id,customer_id);
ALTER TABLE public.customer_profiles ADD COLUMN branch_required boolean;
ALTER TABLE public.customer_portal_settings ADD COLUMN capture_confirmed_at timestamptz,
 ADD COLUMN clinic_approves_orders boolean,
 ADD COLUMN budget_visibility text CHECK(budget_visibility IN ('todos','designada')),
 ADD COLUMN budget_user_id uuid,
 ADD FOREIGN KEY(laboratory_id,budget_user_id) REFERENCES public.users(laboratory_id,id);
CREATE TABLE public.customer_branches(
 laboratory_id uuid NOT NULL, id uuid NOT NULL, customer_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120), address text CHECK(length(address)<=500),
 phone text CHECK(length(phone)<=40), email text CHECK(length(email)<=40), active boolean NOT NULL,
 revision bigint NOT NULL CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,customer_id,id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id));
ALTER TABLE public.customer_dentists ADD COLUMN customer_branch_id uuid,
 ADD FOREIGN KEY(laboratory_id,customer_id,customer_branch_id) REFERENCES public.customer_branches(laboratory_id,customer_id,id);
ALTER TABLE public.order_header_versions ADD COLUMN customer_branch_id uuid,
 ADD FOREIGN KEY(laboratory_id,customer_branch_id) REFERENCES public.customer_branches(laboratory_id,id);
CREATE TABLE public.order_context_dentist_scope(
 laboratory_id uuid NOT NULL,context_id uuid NOT NULL,customer_id uuid NOT NULL,dentist_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,context_id,dentist_id),
 FOREIGN KEY(laboratory_id,context_id,customer_id) REFERENCES public.order_contexts(laboratory_id,id,customer_id),
 FOREIGN KEY(laboratory_id,customer_id,dentist_id) REFERENCES public.customer_dentists(laboratory_id,customer_id,dentist_id));
CREATE TABLE public.order_context_branch_scope(
 laboratory_id uuid NOT NULL,context_id uuid NOT NULL,customer_id uuid NOT NULL,branch_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,context_id,branch_id),
 FOREIGN KEY(laboratory_id,context_id,customer_id) REFERENCES public.order_contexts(laboratory_id,id,customer_id),
 FOREIGN KEY(laboratory_id,customer_id,branch_id) REFERENCES public.customer_branches(laboratory_id,customer_id,id));
CREATE TABLE public.customer_portal_policy_versions(
 laboratory_id uuid NOT NULL,customer_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 who_creates_orders text NOT NULL CHECK(who_creates_orders IN ('dentistas','solo_clinica','ambos')),
 clinic_approves_orders boolean NOT NULL,visibility text[] NOT NULL CHECK('ordenes'=ANY(visibility) AND visibility<@ARRAY['ordenes','estado_cuenta','historial','tipos_trabajo','alertas']::text[]),
 budget_visibility text NOT NULL CHECK(budget_visibility IN ('todos','designada')),budget_user_id uuid,branch_required boolean NOT NULL,
 actor_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,customer_id,revision),FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),FOREIGN KEY(laboratory_id,budget_user_id) REFERENCES public.users(laboratory_id,id),
 CHECK((budget_visibility='designada')=(budget_user_id IS NOT NULL)));
CREATE TRIGGER immutable_capture_policy BEFORE UPDATE OR DELETE ON public.customer_portal_policy_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Nuevas altas/activaciones no permiten otro cliente activo. Los duplicados antiguos
-- quedan intactos y el servidor bloquea sus nuevas órdenes hasta que el laboratorio resuelva.
-- Bloqueo del dentista serializa dos activaciones concurrentes, sin índice que elija vínculos históricos.
CREATE FUNCTION public.capture_unique_dentist_link() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.active AND (TG_OP='INSERT' OR OLD.active IS DISTINCT FROM NEW.active) THEN
  PERFORM 1 FROM public.dentists WHERE laboratory_id=NEW.laboratory_id AND id=NEW.dentist_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.customer_dentists WHERE laboratory_id=NEW.laboratory_id AND dentist_id=NEW.dentist_id AND active AND customer_id<>NEW.customer_id)
   THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_dentist_one_active_customer',MESSAGE='El dentista ya tiene un cliente activo.'; END IF;
 END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_unique_dentist_link() FROM PUBLIC;
CREATE TRIGGER capture_unique_dentist_link BEFORE INSERT OR UPDATE ON public.customer_dentists FOR EACH ROW EXECUTE FUNCTION public.capture_unique_dentist_link();
CREATE FUNCTION public.capture_branch_invariants() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE owner_customer uuid;
BEGIN
 IF TG_TABLE_NAME='customer_branches' THEN
  IF NOT EXISTS(SELECT 1 FROM public.customers WHERE laboratory_id=NEW.laboratory_id AND id=NEW.customer_id AND kind='clinic')
   THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_branch_only_clinic',MESSAGE='La sucursal pertenece a una clínica.'; END IF;
 ELSE
  IF NEW.customer_branch_id IS NOT NULL THEN
   SELECT customer_id INTO owner_customer FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
   IF NOT EXISTS(SELECT 1 FROM public.customer_branches WHERE laboratory_id=NEW.laboratory_id AND id=NEW.customer_branch_id AND customer_id=owner_customer AND (active OR NEW.header_revision>1))
    THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_header_branch_customer',MESSAGE='Sucursal inválida para la orden.'; END IF;
  END IF;
 END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_branch_invariants() FROM PUBLIC;
CREATE TRIGGER capture_branch_only_clinic BEFORE INSERT OR UPDATE ON public.customer_branches FOR EACH ROW EXECUTE FUNCTION public.capture_branch_invariants();
CREATE TRIGGER capture_header_branch_customer BEFORE INSERT ON public.order_header_versions FOR EACH ROW EXECUTE FUNCTION public.capture_branch_invariants();
INSERT INTO public.commands(name) VALUES ('guardarSucursalCaptura'),('guardarPoliticasCaptura'),('fijarSucursalDentistaCaptura'),('guardarAlcancePersonalCaptura') ON CONFLICT DO NOTHING;
CREATE FUNCTION public.capture_save_branch(actor uuid,operation uuid,target uuid,customer uuid,label text,addr text,tel text,mail text,enabled boolean,expected bigint)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();actual bigint;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarSucursalCaptura','dentistas.gestionar');
 PERFORM 1 FROM public.customers WHERE laboratory_id=lab AND id=customer AND kind='clinic' AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_ENCONTRADO'; END IF;
 SELECT revision INTO actual FROM public.customer_branches WHERE laboratory_id=lab AND id=target AND customer_id=customer FOR UPDATE;
 IF coalesce(actual,0)<>expected THEN RAISE EXCEPTION 'REVISION_CAMBIO'; END IF;
 INSERT INTO public.customer_branches(laboratory_id,id,customer_id,name,address,phone,email,active,revision)
 VALUES(lab,target,customer,btrim(label),addr,tel,mail,enabled,1)
 ON CONFLICT(laboratory_id,id) DO UPDATE SET name=EXCLUDED.name,address=EXCLUDED.address,phone=EXCLUDED.phone,email=EXCLUDED.email,active=EXCLUDED.active,revision=customer_branches.revision+1
 WHERE customer_branches.customer_id=EXCLUDED.customer_id RETURNING revision INTO actual;
 IF actual IS NULL THEN RAISE EXCEPTION 'NO_ENCONTRADO'; END IF; RETURN actual;
END $$;
CREATE FUNCTION public.capture_set_dentist_branch(actor uuid,operation uuid,customer uuid,dentist uuid,branch uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'fijarSucursalDentistaCaptura','dentistas.gestionar');
 PERFORM 1 FROM public.customer_dentists WHERE laboratory_id=lab AND customer_id=customer AND dentist_id=dentist AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_ENCONTRADO'; END IF;
 IF branch IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customer_branches WHERE laboratory_id=lab AND customer_id=customer AND id=branch AND active) THEN RAISE EXCEPTION 'SUCURSAL_INVALIDA'; END IF;
 UPDATE public.customer_dentists SET customer_branch_id=branch WHERE laboratory_id=lab AND customer_id=customer AND dentist_id=dentist;
END $$;
CREATE FUNCTION public.capture_save_policy(actor uuid,operation uuid,customer uuid,who text,approval boolean,visible text[],budgets text,designated uuid,required boolean,expected bigint,why text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();actual bigint;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarPoliticasCaptura','dentistas.gestionar');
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
CREATE FUNCTION public.capture_save_staff_scope(actor uuid,operation uuid,target uuid,restrict_dentists boolean,restrict_branches boolean,dentists uuid[],branches uuid[])
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();customer uuid;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarAlcancePersonalCaptura','dentistas.gestionar');
 SELECT customer_id INTO customer FROM public.order_contexts WHERE laboratory_id=lab AND id=target AND kind='clinic_staff' AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_ENCONTRADO'; END IF;
 DELETE FROM public.order_context_dentist_scope WHERE laboratory_id=lab AND context_id=target;
 DELETE FROM public.order_context_branch_scope WHERE laboratory_id=lab AND context_id=target;
 INSERT INTO public.order_context_dentist_scope SELECT lab,target,customer,x FROM unnest(dentists) x;
 INSERT INTO public.order_context_branch_scope SELECT lab,target,customer,x FROM unnest(branches) x;
 UPDATE public.order_contexts SET dentist_scope_restricted=restrict_dentists,branch_scope_restricted=restrict_branches WHERE laboratory_id=lab AND id=target;
END $$;
DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY[
 'capture_save_branch(uuid,uuid,uuid,uuid,text,text,text,text,boolean,bigint)',
 'capture_set_dentist_branch(uuid,uuid,uuid,uuid,uuid)',
 'capture_save_policy(uuid,uuid,uuid,text,boolean,text[],text,uuid,boolean,bigint,text)',
 'capture_save_staff_scope(uuid,uuid,uuid,boolean,boolean,uuid[],uuid[])'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;
GRANT SELECT ON public.customer_branches,public.order_context_dentist_scope,public.order_context_branch_scope,public.customer_portal_policy_versions TO innovatech_api;

-- UPDATE nominal permite el bloqueo FOR SHARE; el runtime no puede modificar sucursales.
GRANT UPDATE ON public.customer_branches TO innovatech_api;
CREATE TRIGGER deny_runtime_update BEFORE UPDATE ON public.customer_branches FOR EACH ROW EXECUTE FUNCTION public.deny_runtime_mutation();

-- Una edición por el CRM previo no mantiene acreditadas las políticas nuevas.
-- Exige reconfirmarlas por guardarPoliticasCaptura; no altera la historia versionada.
CREATE FUNCTION public.capture_policy_legacy_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF OLD.capture_confirmed_at IS NOT NULL AND NEW.capture_confirmed_at IS NOT DISTINCT FROM OLD.capture_confirmed_at
  AND ROW(NEW.who_creates_orders,NEW.who_approves_charges,NEW.visibility,NEW.clinic_approves_orders,NEW.budget_visibility,NEW.budget_user_id)
   IS DISTINCT FROM ROW(OLD.who_creates_orders,OLD.who_approves_charges,OLD.visibility,OLD.clinic_approves_orders,OLD.budget_visibility,OLD.budget_user_id)
 THEN NEW.capture_confirmed_at:=NULL; END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_policy_legacy_change() FROM PUBLIC;
CREATE TRIGGER capture_policy_legacy_change BEFORE UPDATE ON public.customer_portal_settings FOR EACH ROW EXECUTE FUNCTION public.capture_policy_legacy_change();

CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.customer_branches FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();
