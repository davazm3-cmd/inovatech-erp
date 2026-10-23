-- CA-028. Invitación portal controlada, sin conceder permisos internos.
CREATE TABLE public.capture_portal_invitation_intents(
 laboratory_id uuid NOT NULL,invitation_id uuid NOT NULL,customer_id uuid NOT NULL,context_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('clinic_admin','clinic_dentist','clinic_staff','independent_dentist')),
 dentist_id uuid,dentist_ids uuid[] NOT NULL DEFAULT '{}',branch_ids uuid[] NOT NULL DEFAULT '{}',
 dentist_restricted boolean NOT NULL DEFAULT false,branch_restricted boolean NOT NULL DEFAULT false,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 PRIMARY KEY(laboratory_id,invitation_id),UNIQUE(laboratory_id,context_id),
 FOREIGN KEY(laboratory_id,invitation_id) REFERENCES public.user_invitations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 CHECK((kind IN('clinic_dentist','independent_dentist'))=(dentist_id IS NOT NULL)),
 CHECK(kind='clinic_staff' OR (cardinality(dentist_ids)=0 AND cardinality(branch_ids)=0 AND NOT dentist_restricted AND NOT branch_restricted)));
CREATE TRIGGER immutable_capture_portal_intent BEFORE UPDATE OR DELETE ON public.capture_portal_invitation_intents
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.capture_portal_lifecycle(
 laboratory_id uuid NOT NULL,context_id uuid NOT NULL,invitation_id uuid NOT NULL,
 status text NOT NULL CHECK(status IN('activo','suspendido','baja')),revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,context_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,invitation_id) REFERENCES public.user_invitations(laboratory_id,id));
CREATE TABLE public.capture_portal_user_requests(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,customer_id uuid NOT NULL,requested_by uuid NOT NULL,context_id uuid NOT NULL,
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 160),
 email text NOT NULL CHECK(email ~ '^[^@[:space:]]{1,64}@[^@[:space:]]{1,190}$'),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),operation_id uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requested_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id));
CREATE INDEX capture_portal_user_requests_customer_time ON public.capture_portal_user_requests(laboratory_id,customer_id,requested_at DESC);
CREATE TRIGGER immutable_capture_portal_user_requests BEFORE UPDATE OR DELETE ON public.capture_portal_user_requests
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
INSERT INTO public.commands(name) VALUES('solicitarAltaUsuarioPortal'),('cambiarEstadoUsuarioPortal') ON CONFLICT DO NOTHING;

CREATE FUNCTION public.capture_prepare_portal_invitation(actor uuid,operation uuid,invitation uuid,context uuid,customer uuid,
 role_kind text,dentist uuid,dentists uuid[],branches uuid[],restrict_dentists boolean,restrict_branches boolean,why text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();ck text;independent_enabled boolean;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'invitarUsuario','configuracion.usuarios');
 PERFORM 1 FROM public.user_invitations i WHERE i.laboratory_id=lab AND i.id=invitation AND i.operation_id=operation
  AND i.status='pendiente' AND cardinality(i.proposed_role_ids)=0 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVITACION_INVALIDA: portal no recibe roles internos'; END IF;
 IF why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500 OR context IS NULL OR dentists IS NULL OR branches IS NULL
  OR restrict_dentists IS NULL OR restrict_branches IS NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS: intención portal incompleta'; END IF;
 SELECT kind INTO ck FROM public.customers WHERE laboratory_id=lab AND id=customer AND active FOR SHARE;
 IF ck IS NULL THEN RAISE EXCEPTION 'NO_ENCONTRADO: cliente inactivo'; END IF;
 IF (ck='clinic' AND role_kind NOT IN('clinic_admin','clinic_dentist','clinic_staff'))
  OR (ck='independent_dentist' AND role_kind<>'independent_dentist') OR role_kind IS NULL
 THEN RAISE EXCEPTION 'ROL_INVALIDO: rol incompatible con cliente'; END IF;
 IF ck='independent_dentist' THEN
  SELECT coalesce(v.payload->>'portal_independientes','false')='true' INTO independent_enabled
   FROM public.settings_current s JOIN public.settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
   WHERE s.laboratory_id=lab AND s.scope='clientes.independientes';
  IF NOT coalesce(independent_enabled,false) THEN RAISE EXCEPTION 'OPCION_NO_DISPONIBLE: portal independiente apagado'; END IF;
 END IF;
 IF role_kind IN('clinic_dentist','independent_dentist') AND NOT EXISTS(
  SELECT 1 FROM public.customer_dentists cd JOIN public.dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  WHERE cd.laboratory_id=lab AND cd.customer_id=customer AND cd.dentist_id=dentist AND cd.active AND d.active)
 THEN RAISE EXCEPTION 'DENTISTA_INVALIDO: sin vínculo activo'; END IF;
 IF role_kind<>'clinic_staff' AND (cardinality(dentists)>0 OR cardinality(branches)>0 OR restrict_dentists OR restrict_branches)
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: solo personal admite restricciones'; END IF;
 IF cardinality(dentists)>100 OR cardinality(branches)>100
  OR (SELECT count(DISTINCT x) FROM unnest(dentists)x)<>cardinality(dentists)
  OR (SELECT count(DISTINCT x) FROM unnest(branches)x)<>cardinality(branches)
  OR (NOT restrict_dentists AND cardinality(dentists)>0) OR (NOT restrict_branches AND cardinality(branches)>0)
  OR (restrict_dentists AND cardinality(dentists)=0) OR (restrict_branches AND cardinality(branches)=0)
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: vacío, repetido o excesivo'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(dentists)x WHERE NOT EXISTS(SELECT 1 FROM public.customer_dentists cd
   WHERE cd.laboratory_id=lab AND cd.customer_id=customer AND cd.dentist_id=x AND cd.active))
  OR EXISTS(SELECT 1 FROM unnest(branches)x WHERE NOT EXISTS(SELECT 1 FROM public.customer_branches b
   WHERE b.laboratory_id=lab AND b.customer_id=customer AND b.id=x AND b.active))
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: referencias ajenas'; END IF;
 INSERT INTO public.capture_portal_invitation_intents(laboratory_id,invitation_id,customer_id,context_id,kind,dentist_id,dentist_ids,branch_ids,dentist_restricted,branch_restricted,reason)
 VALUES(lab,invitation,customer,context,role_kind,dentist,dentists,branches,restrict_dentists,restrict_branches,btrim(why));
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),actor,operation,'captura','invitacion_portal',invitation,'alta_portal_preparada',
  jsonb_build_object('customer_id',customer,'kind',role_kind,'context_id',context,'reason',btrim(why),'dentists',dentists,'branches',branches));
END $$;

-- La aceptación de 057 crea la identidad y cambia la invitación en una transacción.
-- Este disparador crea el contexto en esa misma transacción o revierte también el vínculo OIDC.
CREATE FUNCTION public.capture_activate_portal_invitation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE intent public.capture_portal_invitation_intents%ROWTYPE;lab uuid;ck text;independent_enabled boolean;
BEGIN
 IF NEW.status<>'vinculada' OR OLD.status='vinculada' THEN RETURN NEW; END IF;
 lab:=public.single_laboratory();
 SELECT * INTO intent FROM public.capture_portal_invitation_intents WHERE laboratory_id=lab AND invitation_id=NEW.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NEW.laboratory_id<>lab OR NEW.linked_user_id IS NULL OR cardinality(NEW.proposed_role_ids)>0
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: intención portal incoherente'; END IF;
 IF EXISTS(SELECT 1 FROM public.order_contexts WHERE laboratory_id=lab AND user_id=NEW.linked_user_id
  AND kind IN('clinic_admin','clinic_dentist','clinic_staff','independent_dentist'))
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: cuenta ya tiene portal'; END IF;
 SELECT kind INTO ck FROM public.customers WHERE laboratory_id=lab AND id=intent.customer_id AND active FOR SHARE;
 IF ck IS NULL OR (ck='clinic') IS DISTINCT FROM (intent.kind IN('clinic_admin','clinic_dentist','clinic_staff'))
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: cliente ya no admite rol'; END IF;
 IF ck='independent_dentist' THEN
  SELECT coalesce(v.payload->>'portal_independientes','false')='true' INTO independent_enabled
  FROM public.settings_current s JOIN public.settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
  WHERE s.laboratory_id=lab AND s.scope='clientes.independientes';
  IF NOT coalesce(independent_enabled,false) THEN RAISE EXCEPTION 'INVITACION_INVALIDA: portal independiente apagado'; END IF;
 END IF;
 IF intent.dentist_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customer_dentists cd
  JOIN public.dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  WHERE cd.laboratory_id=lab AND cd.customer_id=intent.customer_id AND cd.dentist_id=intent.dentist_id AND cd.active AND d.active)
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: dentista desvinculado'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(intent.dentist_ids)x WHERE NOT EXISTS(SELECT 1 FROM public.customer_dentists cd
   WHERE cd.laboratory_id=lab AND cd.customer_id=intent.customer_id AND cd.dentist_id=x AND cd.active))
  OR EXISTS(SELECT 1 FROM unnest(intent.branch_ids)x WHERE NOT EXISTS(SELECT 1 FROM public.customer_branches b
   WHERE b.laboratory_id=lab AND b.customer_id=intent.customer_id AND b.id=x AND b.active))
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: alcance desactualizado'; END IF;
 INSERT INTO public.order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,active,dentist_scope_restricted,branch_scope_restricted)
 VALUES(lab,intent.context_id,NEW.linked_user_id,intent.kind,intent.customer_id,intent.dentist_id,true,intent.dentist_restricted,intent.branch_restricted);
 INSERT INTO public.order_context_grants(laboratory_id,context_id,permission)
 SELECT lab,intent.context_id,x FROM unnest(CASE WHEN intent.kind IN('clinic_admin','independent_dentist')
  THEN ARRAY['orders.create','orders.read','orders.economy.read']::text[]
  ELSE ARRAY['orders.create','orders.read']::text[] END)x;
 INSERT INTO public.order_context_dentist_scope SELECT lab,intent.context_id,intent.customer_id,x FROM unnest(intent.dentist_ids)x;
 INSERT INTO public.order_context_branch_scope SELECT lab,intent.context_id,intent.customer_id,x FROM unnest(intent.branch_ids)x;
 INSERT INTO public.capture_portal_lifecycle(laboratory_id,context_id,invitation_id,status)
 VALUES(lab,intent.context_id,intent.invitation_id,'activo');
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),NEW.invited_by,NULL,'captura','usuario_portal',intent.context_id,'usuario_portal_alta',
  jsonb_build_object('user_id',NEW.linked_user_id,'customer_id',intent.customer_id,'kind',intent.kind,'reason',intent.reason));
 RETURN NEW;
END $$;
CREATE TRIGGER capture_activate_portal_invitation AFTER UPDATE OF status ON public.user_invitations
 FOR EACH ROW EXECUTE FUNCTION public.capture_activate_portal_invitation();

CREATE FUNCTION public.capture_change_portal_user(actor uuid,operation uuid,target uuid,next_status text,why text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();cur public.capture_portal_lifecycle%ROWTYPE;who uuid;new_revision bigint;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'cambiarEstadoUsuarioPortal','configuracion.usuarios');
 IF why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500 OR next_status IS NULL
  OR next_status NOT IN('activo','suspendido','baja') THEN RAISE EXCEPTION 'DATOS_INVALIDOS: estado y motivo obligatorios'; END IF;
 SELECT * INTO cur FROM public.capture_portal_lifecycle WHERE laboratory_id=lab AND context_id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_ENCONTRADO: cuenta portal inexistente'; END IF;
 IF cur.status='baja' OR cur.status=next_status THEN RAISE EXCEPTION 'TRANSICION_INVALIDA: estado terminal o repetido'; END IF;
 SELECT user_id INTO who FROM public.order_contexts WHERE laboratory_id=lab AND id=target FOR UPDATE;
 IF who=actor THEN RAISE EXCEPTION 'AUTOMODIFICACION_NO_PERMITIDA: cuenta propia'; END IF;
 UPDATE public.order_contexts SET active=(next_status='activo') WHERE laboratory_id=lab AND id=target;
 UPDATE public.capture_portal_lifecycle SET status=next_status,revision=revision+1
  WHERE laboratory_id=lab AND context_id=target RETURNING revision INTO new_revision;
 UPDATE public.users SET auth_revision=auth_revision+1 WHERE laboratory_id=lab AND id=who;
 UPDATE public.sessions SET revoked=true WHERE laboratory_id=lab AND user_id=who AND NOT revoked;
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),actor,operation,'captura','usuario_portal',target,'usuario_portal_'||next_status,
  jsonb_build_object('reason',btrim(why),'user_id',who,'revision',new_revision));
 RETURN new_revision;
END $$;

CREATE FUNCTION public.capture_request_portal_user(actor uuid,operation uuid,request uuid,context uuid,name text,mail text,why text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();customer uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation
  AND o.command='solicitarAltaUsuarioPortal' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada'; END IF;
 SELECT c.customer_id INTO customer FROM public.order_contexts c
  JOIN public.users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)
  JOIN public.customers x ON(x.laboratory_id,x.id)=(c.laboratory_id,c.customer_id)
 WHERE c.laboratory_id=lab AND c.id=context AND c.user_id=actor AND c.kind='clinic_admin' AND c.active AND u.active AND x.active
 FOR SHARE OF c,u,x;
 IF customer IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: solo administrador de clínica'; END IF;
 IF name IS NULL OR length(btrim(name)) NOT BETWEEN 1 AND 160
  OR mail IS NULL OR mail !~ '^[^@[:space:]]{1,64}@[^@[:space:]]{1,190}$'
  OR why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: nombre, correo y motivo obligatorios'; END IF;
 INSERT INTO public.capture_portal_user_requests(laboratory_id,id,customer_id,requested_by,context_id,display_name,email,reason,operation_id)
 VALUES(lab,request,customer,actor,context,btrim(name),lower(btrim(mail)),btrim(why),operation);
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),actor,operation,'captura','solicitud_usuario_portal',request,'alta_portal_solicitada',
  jsonb_build_object('customer_id',customer,'context_id',context,'reason',btrim(why)));
END $$;
DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY[
 'capture_prepare_portal_invitation(uuid,uuid,uuid,uuid,uuid,text,uuid,uuid[],uuid[],boolean,boolean,text)',
 'capture_change_portal_user(uuid,uuid,uuid,text,text)',
 'capture_request_portal_user(uuid,uuid,uuid,uuid,text,text,text)'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;
REVOKE ALL ON FUNCTION public.capture_activate_portal_invitation() FROM PUBLIC;
GRANT SELECT ON public.capture_portal_invitation_intents,public.capture_portal_lifecycle,public.capture_portal_user_requests TO innovatech_api;

-- Una cuenta creada para el portal no puede recibir roles ni concesiones internas por rutas generales.
CREATE FUNCTION public.capture_guard_portal_internal_grant() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.capture_portal_lifecycle l JOIN public.order_contexts c
  ON(c.laboratory_id,c.id)=(l.laboratory_id,l.context_id)
  WHERE c.laboratory_id=NEW.laboratory_id AND c.user_id=NEW.user_id)
 THEN RAISE EXCEPTION 'PERMISO_PROTEGIDO: una cuenta del portal no recibe permisos internos'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_portal_internal_grant() FROM PUBLIC;
CREATE TRIGGER capture_guard_portal_user_roles BEFORE INSERT OR UPDATE ON public.user_roles
 FOR EACH ROW EXECUTE FUNCTION public.capture_guard_portal_internal_grant();
CREATE TRIGGER capture_guard_portal_user_grants BEFORE INSERT OR UPDATE ON public.user_grants
 FOR EACH ROW EXECUTE FUNCTION public.capture_guard_portal_internal_grant();

-- Salud incluye todos los cambios de las tablas nuevas del ciclo de usuarios del portal.
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_portal_invitation_intents
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_portal_invitation_intents ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_portal_invitation_intents
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_portal_invitation_intents ENABLE ALWAYS TRIGGER health_record_truncate;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_portal_lifecycle
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_portal_lifecycle ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_portal_lifecycle
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_portal_lifecycle ENABLE ALWAYS TRIGGER health_record_truncate;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_portal_user_requests
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_portal_user_requests ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_portal_user_requests
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_portal_user_requests ENABLE ALWAYS TRIGGER health_record_truncate;
