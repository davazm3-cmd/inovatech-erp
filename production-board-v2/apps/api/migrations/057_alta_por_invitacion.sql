-- 057: alta del personal por invitación (AUD-18; H-03, OPE-02) y segundo factor en la sesión (SEG-07).
-- Decisiones de David del 2026-10-06 (ERP-DECISIONES-PENDIENTES §4.13, AUD-18):
--  · Administración invita desde Configuración; la persona entra con su cuenta del proveedor de identidad (OIDC) y el
--    sistema la vincula al aceptar, con los roles de la invitación y en la bitácora. La API no guarda credenciales del
--    proveedor.
--  · No hay servicio de correo autorizado: la invitación lleva un CÓDIGO de un solo uso que Administración copia y entrega
--    a mano. La base guarda solo su huella (sha256) y su vencimiento; la pantalla de Usuarios lo muestra una sola vez.
-- El runtime sigue sin INSERT en users, user_identities y user_roles. Las únicas vías nuevas son dos funciones
-- controladas, como las de 020: emitir el código (Administración, con su operación reservada) y aceptarlo (la persona,
-- después de iniciar sesión en el proveedor). Aceptar consume la invitación una sola vez, con vigencia y bajo bloqueo,
-- crea el usuario, su identidad, sus roles y su perfil, marca la invitación «vinculada» y lo registra en audit_entries.

-- 1. Código de la invitación (solo la huella y su vencimiento) y momento del vínculo.
ALTER TABLE public.user_invitations
 ADD COLUMN code_hash text CHECK(code_hash IS NULL OR code_hash ~ '^[0-9a-f]{64}$'),
 ADD COLUMN code_expires_at timestamptz,
 ADD COLUMN linked_at timestamptz,
 ADD CONSTRAINT user_invitations_code_pair CHECK((code_hash IS NULL)=(code_expires_at IS NULL)),
 ADD CONSTRAINT user_invitations_linked_at CHECK(linked_at IS NULL OR status='vinculada');
CREATE UNIQUE INDEX user_invitations_code ON public.user_invitations(code_hash) WHERE code_hash IS NOT NULL;

-- El runtime conserva su INSERT de 020 para registrar la invitación, pero solo pendiente y sin código ni vínculo: el
-- código lo pone la función controlada, que exige la autoridad del comando. (Su UPDATE sigue limitado a cancelar: 020.)
CREATE FUNCTION public.guard_user_invitation_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_user='innovatech_api' AND (NEW.status<>'pendiente' OR NEW.code_hash IS NOT NULL OR NEW.code_expires_at IS NOT NULL
  OR NEW.linked_user_id IS NOT NULL OR NEW.linked_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL OR NEW.cancelled_by IS NOT NULL)
 THEN RAISE EXCEPTION 'runtime may only register a pending invitation without code'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_user_invitation_insert() FROM PUBLIC;
CREATE TRIGGER guard_user_invitation_insert BEFORE INSERT ON public.user_invitations FOR EACH ROW EXECUTE FUNCTION public.guard_user_invitation_insert();

-- 2. Intento de inicio de sesión ligado a una invitación (huella del código; el código nunca se guarda) y sesión que se
--    abrió con segundo factor (acr/amr del token). La autoridad que exige segundo factor la decide la API (AUD-18).
ALTER TABLE public.oidc_attempts ADD COLUMN invitation_code_hash text CHECK(invitation_code_hash IS NULL OR invitation_code_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE public.sessions ADD COLUMN second_factor boolean NOT NULL DEFAULT false;

INSERT INTO public.commands(name) VALUES ('renovarCodigoInvitacion');

-- 3. Emitir (o renovar) el código de una invitación pendiente. Lo invoca invitarUsuario sobre la invitación que acaba de
--    registrar su misma operación, o renovarCodigoInvitacion sobre cualquiera pendiente. Vigencia técnica: 72 horas desde
--    la emisión (límite de seguridad, no regla del laboratorio); renovar invalida el código anterior.
CREATE FUNCTION public.admin_issue_invitation_code(actor uuid,operation uuid,invitation uuid,new_code_hash text)
RETURNS TABLE(vence_en timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cmd text; inv public.user_invitations%ROWTYPE; vence timestamptz;
BEGIN
 SELECT o.command INTO cmd FROM public.operations o
 WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.status IS NULL;
 IF cmd IS NULL OR cmd NOT IN ('invitarUsuario','renovarCodigoInvitacion') THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 PERFORM public.require_command_authority(lab,actor,operation,cmd,'configuracion.usuarios');
 IF invitation IS NULL OR new_code_hash IS NULL OR new_code_hash !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: invitación y huella del código obligatorias'; END IF;
 SELECT * INTO inv FROM public.user_invitations i WHERE i.laboratory_id=lab AND i.id=invitation FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVITACION_INEXISTENTE: invitación ajena al laboratorio'; END IF;
 IF cmd='invitarUsuario' AND inv.operation_id<>operation THEN RAISE EXCEPTION 'NO_AUTORIZADO: la invitación no es de esta operación'; END IF;
 IF inv.status<>'pendiente' THEN RAISE EXCEPTION 'INVITACION_NO_PENDIENTE: la invitación está %',inv.status; END IF;
 vence:=clock_timestamp()+interval '72 hours';
 UPDATE public.user_invitations i SET code_hash=new_code_hash,code_expires_at=vence WHERE i.laboratory_id=lab AND i.id=invitation;
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','invitacion',invitation,
  CASE WHEN inv.code_hash IS NULL THEN 'codigo_invitacion_emitido' ELSE 'codigo_invitacion_renovado' END,
  jsonb_build_object('vence',to_char(vence AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')));
 RETURN QUERY SELECT vence;
END $$;

-- 4. Aceptar la invitación. La invoca la API en el callback OIDC, después de validar el token del proveedor, con la huella
--    del código que el navegador presentó al iniciar ese mismo intento. Comprueba bajo bloqueo:
--    · código vigente, de una invitación pendiente (un solo uso: al aceptarla se borra la huella);
--    · la cuenta (issuer, subject) no está vinculada a nadie;
--    · quien invitó sigue activo y administrando accesos;
--    · cada rol propuesto existe, tiene solo permisos de alcance laboratorio y ninguno protegido.
CREATE FUNCTION public.accept_user_invitation(invitation_code_hash text,account_issuer text,account_subject text)
RETURNS TABLE(usuario uuid,invitacion uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); inv public.user_invitations%ROWTYPE; nuevo uuid:=gen_random_uuid(); r uuid;
BEGIN
 IF invitation_code_hash IS NULL OR invitation_code_hash !~ '^[0-9a-f]{64}$' OR account_issuer IS NULL OR length(account_issuer) NOT BETWEEN 1 AND 500
  OR account_subject IS NULL OR length(account_subject) NOT BETWEEN 1 AND 255
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: código, emisor y cuenta obligatorios'; END IF;
 SELECT * INTO inv FROM public.user_invitations i WHERE i.laboratory_id=lab AND i.code_hash=accept_user_invitation.invitation_code_hash FOR UPDATE;
 IF NOT FOUND OR inv.status<>'pendiente' THEN RAISE EXCEPTION 'INVITACION_INVALIDA: el código no existe o ya se usó'; END IF;
 IF inv.code_expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'INVITACION_VENCIDA: el código venció'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_identities x WHERE x.issuer=account_issuer AND x.subject=account_subject)
 THEN RAISE EXCEPTION 'IDENTIDAD_YA_VINCULADA: la cuenta ya tiene acceso'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=inv.invited_by AND u.active FOR SHARE)
  OR (NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=inv.invited_by AND g.permission='configuracion.usuarios' AND g.scope='laboratorio')
   AND NOT EXISTS(SELECT 1 FROM public.user_roles x JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(x.laboratory_id,x.role_id)
    WHERE x.laboratory_id=lab AND x.user_id=inv.invited_by AND p.permission='configuracion.usuarios' AND p.scope='laboratorio'))
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: quien invitó ya no administra accesos'; END IF;
 FOREACH r IN ARRAY inv.proposed_role_ids LOOP
  PERFORM 1 FROM public.roles x WHERE x.laboratory_id=lab AND x.id=r FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROL_INEXISTENTE: un rol de la invitación ya no existe'; END IF;
  IF EXISTS(SELECT 1 FROM public.role_permissions p WHERE p.laboratory_id=lab AND p.role_id=r
   AND (p.scope<>'laboratorio' OR p.permission=ANY(public.protected_permissions())))
  THEN RAISE EXCEPTION 'PERMISO_PROTEGIDO: un rol de la invitación incluye permisos que solo concede el propietario'; END IF;
 END LOOP;
 INSERT INTO public.users(laboratory_id,id,display_name) VALUES(lab,nuevo,btrim(inv.display_name));
 INSERT INTO public.user_identities(laboratory_id,user_id,issuer,subject) VALUES(lab,nuevo,account_issuer,account_subject);
 INSERT INTO public.user_roles(laboratory_id,user_id,role_id) SELECT DISTINCT lab,nuevo,x FROM unnest(inv.proposed_role_ids) x;
 INSERT INTO public.user_profiles(laboratory_id,user_id,contact_email) VALUES(lab,nuevo,inv.email);
 UPDATE public.user_invitations i SET status='vinculada',linked_user_id=nuevo,linked_at=clock_timestamp(),code_hash=NULL,code_expires_at=NULL
 WHERE i.laboratory_id=lab AND i.id=inv.id;
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),nuevo,NULL,'configuracion','invitacion',inv.id,'invitacion_aceptada',
  jsonb_build_object('user_id',nuevo,'invited_by',inv.invited_by,'role_ids',to_jsonb(inv.proposed_role_ids),'issuer',account_issuer,'subject',account_subject));
 RETURN QUERY SELECT nuevo,inv.id;
END $$;

DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['admin_issue_invitation_code(uuid,uuid,uuid,text)','accept_user_invitation(text,text,text)'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;
