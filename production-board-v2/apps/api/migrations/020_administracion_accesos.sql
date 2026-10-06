-- 020: administración de accesos (Configuración → Usuarios, roles y permisos).
-- El runtime sigue SIN privilegios de escritura sobre users, roles, user_roles, role_permissions, user_grants y
-- user_identities. La única ruta de escritura son las funciones SECURITY DEFINER de esta migración, que comprueban
-- en la base y bajo bloqueo:
--  · operación reservada por el comando esperado del actor (status NULL: solo existe dentro de su transacción);
--  · actor activo con configuracion.usuarios de alcance laboratorio (directo o por rol);
--  · sin auto-modificación: nadie cambia sus propios roles, su estado ni un rol del que es miembro;
--  · configuracion.usuarios nunca se concede desde el runtime: solo el propietario crea administradores de accesos;
--  · solo se administran roles con permisos de alcance laboratorio.
-- Las identidades OIDC siguen fuera del runtime: una invitación registra la intención y queda pendiente de que la
-- herramienta controlada del propietario cree y vincule la identidad. El propietario (superusuario local) no queda
-- restringido por estas defensas.

-- 1. Catálogo único de permisos de los módulos del tablero (declarados, NUNCA concedidos aquí). Convención
--    `modulo.accion`, alcance laboratorio. Los existentes (ordenes.crear/leer de la semilla; inventario.* de 006,
--    012 y 016) no se repiten. `configuracion.usuarios` es protegido: solo lo concede el propietario.
INSERT INTO public.permissions(code) VALUES
 ('configuracion.leer'),('configuracion.gestionar'),('configuracion.usuarios'),('auditoria.leer'),
 ('ordenes.revisar'),('ordenes.gestionar'),('ordenes.economia'),
 ('produccion.leer'),('produccion.operar'),('produccion.supervisar'),('produccion.configurar'),
 ('calidad.leer'),('calidad.inspeccionar'),('calidad.gestionar'),('calidad.configurar'),
 ('destajo.leer'),('destajo.registrar'),('destajo.configurar'),('nomina.leer'),('nomina.aprobar'),('nomina.pagar'),
 ('inventario.ajustar'),('inventario.comprar'),('inventario.configurar'),('inventario.costos'),
 ('equipos.leer'),('equipos.gestionar'),('equipos.configurar'),
 ('logistica.leer'),('logistica.operar'),('logistica.caja'),('logistica.configurar'),
 ('finanzas.leer'),('finanzas.facturar'),('finanzas.cobranza'),('finanzas.cxp'),('finanzas.activos'),('finanzas.reversar'),('finanzas.configurar'),
 ('dentistas.leer'),('dentistas.gestionar'),('dentistas.notas'),
 ('inteligencia.leer'),('inteligencia.gestionar');

-- Lectura de roles y del catálogo de permisos para la vista de Configuración.
GRANT SELECT ON public.roles,public.permissions TO innovatech_api;

-- 2. Autoridad común de las rutas controladas (019+). La invocan solo funciones SECURITY DEFINER del mismo
--    propietario; el runtime no la ejecuta directamente. Los errores llevan un código estable al inicio.
CREATE FUNCTION public.require_command_authority(lab uuid,actor uuid,operation uuid,command text,permission text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF lab IS NULL OR actor IS NULL OR operation IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: argumentos nulos'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active FOR SHARE)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission=permission AND g.scope='laboratorio')
  AND NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=actor AND p.permission=permission AND p.scope='laboratorio')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: requiere % con alcance laboratorio',permission; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command=command AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.require_command_authority(uuid,uuid,uuid,text,text) FROM PUBLIC;

CREATE FUNCTION public.single_laboratory() RETURNS uuid LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid;
BEGIN
 IF (SELECT count(*) FROM public.laboratory_context)<>1 THEN RAISE EXCEPTION 'NO_AUTORIZADO: laboratorio no configurado'; END IF;
 SELECT c.id INTO lab FROM public.laboratory_context c; RETURN lab;
END $$;
REVOKE ALL ON FUNCTION public.single_laboratory() FROM PUBLIC;

-- Permisos que el runtime nunca concede por rol.
CREATE FUNCTION public.protected_permissions() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT ARRAY['configuracion.usuarios']::text[]
$$;
REVOKE ALL ON FUNCTION public.protected_permissions() FROM PUBLIC;

-- 3. Pertenencia de un usuario a un rol.
CREATE FUNCTION public.admin_set_role_membership(actor uuid,operation uuid,target uuid,target_role uuid,member boolean)
RETURNS TABLE(changed boolean,auth_revision bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); was boolean; rev bigint;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'asignarRol','configuracion.usuarios');
 IF target IS NULL OR target_role IS NULL OR member IS NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS: argumentos nulos'; END IF;
 IF target=actor THEN RAISE EXCEPTION 'AUTOMODIFICACION_NO_PERMITIDA: no se modifican los roles propios'; END IF;
 PERFORM 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'USUARIO_INEXISTENTE: usuario ajeno al laboratorio'; END IF;
 PERFORM 1 FROM public.roles r WHERE r.laboratory_id=lab AND r.id=target_role FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ROL_INEXISTENTE: rol ajeno al laboratorio'; END IF;
 IF member AND EXISTS(SELECT 1 FROM public.role_permissions p WHERE p.laboratory_id=lab AND p.role_id=target_role AND p.permission=ANY(public.protected_permissions()))
 THEN RAISE EXCEPTION 'PERMISO_PROTEGIDO: el rol incluye un permiso que solo concede el propietario'; END IF;
 was:=EXISTS(SELECT 1 FROM public.user_roles x WHERE x.laboratory_id=lab AND x.user_id=target AND x.role_id=target_role);
 IF member AND NOT was THEN INSERT INTO public.user_roles(laboratory_id,user_id,role_id) VALUES(lab,target,target_role);
 ELSIF NOT member AND was THEN DELETE FROM public.user_roles x WHERE x.laboratory_id=lab AND x.user_id=target AND x.role_id=target_role;
 END IF;
 IF was IS DISTINCT FROM member THEN
  UPDATE public.users u SET auth_revision=u.auth_revision+1 WHERE u.laboratory_id=lab AND u.id=target RETURNING u.auth_revision INTO rev;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','usuario',target,CASE WHEN member THEN 'rol_asignado' ELSE 'rol_retirado' END,
   jsonb_build_object('role_id',target_role,'auth_revision',rev::text));
 ELSE SELECT u.auth_revision INTO rev FROM public.users u WHERE u.laboratory_id=lab AND u.id=target;
 END IF;
 RETURN QUERY SELECT was IS DISTINCT FROM member,rev;
END $$;

-- 4. Definición de un rol (alta o reemplazo de su etiqueta y de su conjunto de permisos de alcance laboratorio).
CREATE FUNCTION public.admin_define_role(actor uuid,operation uuid,target_role uuid,role_label text,role_permissions text[])
RETURNS TABLE(created boolean,members integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); existing boolean; p text; n integer;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'definirRol','configuracion.usuarios');
 IF target_role IS NULL OR role_label IS NULL OR length(btrim(role_label)) NOT BETWEEN 1 AND 80 OR role_permissions IS NULL
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: rol, etiqueta (1 a 80) y permisos son obligatorios'; END IF;
 IF cardinality(role_permissions)>200 OR (SELECT count(DISTINCT x) FROM unnest(role_permissions) x)<>cardinality(role_permissions)
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: permisos repetidos o excesivos'; END IF;
 FOREACH p IN ARRAY role_permissions LOOP
  IF NOT EXISTS(SELECT 1 FROM public.permissions x WHERE x.code=p) THEN RAISE EXCEPTION 'PERMISO_INEXISTENTE: %',p; END IF;
  IF p=ANY(public.protected_permissions()) THEN RAISE EXCEPTION 'PERMISO_PROTEGIDO: % solo lo concede el propietario',p; END IF;
 END LOOP;
 PERFORM 1 FROM public.roles r WHERE r.laboratory_id=lab AND r.id=target_role FOR UPDATE;
 existing:=FOUND;
 IF existing THEN
  IF EXISTS(SELECT 1 FROM public.user_roles x WHERE x.laboratory_id=lab AND x.role_id=target_role AND x.user_id=actor)
  THEN RAISE EXCEPTION 'AUTOMODIFICACION_NO_PERMITIDA: no se modifica un rol del que el actor es miembro'; END IF;
  IF EXISTS(SELECT 1 FROM public.role_permissions x WHERE x.laboratory_id=lab AND x.role_id=target_role AND (x.scope<>'laboratorio' OR x.permission=ANY(public.protected_permissions())))
  THEN RAISE EXCEPTION 'ROL_NO_ADMINISTRABLE: el rol tiene permisos fuera de alcance laboratorio o protegidos'; END IF;
  UPDATE public.roles r SET label=btrim(role_label) WHERE r.laboratory_id=lab AND r.id=target_role;
  DELETE FROM public.role_permissions x WHERE x.laboratory_id=lab AND x.role_id=target_role;
 ELSE
  INSERT INTO public.roles(laboratory_id,id,label) VALUES(lab,target_role,btrim(role_label));
 END IF;
 INSERT INTO public.role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)
 SELECT gen_random_uuid(),lab,target_role,x,'laboratorio',NULL FROM unnest(role_permissions) x;
 -- Toda sesión de un miembro debe releer su autoridad.
 UPDATE public.users u SET auth_revision=u.auth_revision+1 FROM public.user_roles x
 WHERE x.laboratory_id=lab AND x.role_id=target_role AND u.laboratory_id=lab AND u.id=x.user_id;
 GET DIAGNOSTICS n=ROW_COUNT;
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','rol',target_role,CASE WHEN existing THEN 'rol_redefinido' ELSE 'rol_creado' END,
  jsonb_build_object('label',btrim(role_label),'permissions',to_jsonb(role_permissions),'members',n));
 RETURN QUERY SELECT NOT existing,n;
END $$;

-- 5. Suspensión o reactivación de un usuario. Suspender revoca sus sesiones.
CREATE FUNCTION public.admin_set_user_active(actor uuid,operation uuid,target uuid,make_active boolean)
RETURNS TABLE(changed boolean,revoked_sessions integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); was boolean; n integer:=0;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'cambiarEstadoUsuario','configuracion.usuarios');
 IF target IS NULL OR make_active IS NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS: argumentos nulos'; END IF;
 IF target=actor THEN RAISE EXCEPTION 'AUTOMODIFICACION_NO_PERMITIDA: no se cambia el estado propio'; END IF;
 SELECT u.active INTO was FROM public.users u WHERE u.laboratory_id=lab AND u.id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'USUARIO_INEXISTENTE: usuario ajeno al laboratorio'; END IF;
 IF NOT make_active AND (EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=target AND g.permission=ANY(public.protected_permissions()))
  OR EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=target AND p.permission=ANY(public.protected_permissions())))
 THEN RAISE EXCEPTION 'PERMISO_PROTEGIDO: un administrador de accesos solo lo suspende el propietario'; END IF;
 IF was IS DISTINCT FROM make_active THEN
  UPDATE public.users u SET active=make_active,auth_revision=u.auth_revision+1 WHERE u.laboratory_id=lab AND u.id=target;
  IF NOT make_active THEN
   UPDATE public.sessions s SET revoked=true WHERE s.laboratory_id=lab AND s.user_id=target AND NOT s.revoked;
   GET DIAGNOSTICS n=ROW_COUNT;
  END IF;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','usuario',target,CASE WHEN make_active THEN 'usuario_reactivado' ELSE 'usuario_suspendido' END,
   jsonb_build_object('revoked_sessions',n));
 END IF;
 RETURN QUERY SELECT was IS DISTINCT FROM make_active,n;
END $$;

DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['admin_set_role_membership(uuid,uuid,uuid,uuid,boolean)','admin_define_role(uuid,uuid,uuid,text,text[])','admin_set_user_active(uuid,uuid,uuid,boolean)'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;

-- 5b. Nombre visible propio (Mi cuenta). Solo el titular, con operación reservada; no toca permisos ni estado.
CREATE FUNCTION public.self_set_display_name(actor uuid,operation uuid,new_name text)
RETURNS TABLE(changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); old_name text;
BEGIN
 IF actor IS NULL OR operation IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 160
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: nombre de 1 a 160 caracteres'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='guardarPerfilPropio' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 SELECT u.display_name INTO old_name FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF old_name IS DISTINCT FROM btrim(new_name) THEN
  UPDATE public.users u SET display_name=btrim(new_name) WHERE u.laboratory_id=lab AND u.id=actor;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','usuario',actor,'nombre_propio_cambiado',jsonb_build_object('antes',old_name,'despues',btrim(new_name)));
 END IF;
 RETURN QUERY SELECT old_name IS DISTINCT FROM btrim(new_name);
END $$;
REVOKE ALL ON FUNCTION public.self_set_display_name(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.self_set_display_name(uuid,uuid,text) TO innovatech_api;

-- 6. Invitaciones: intención registrada; no crea usuario, identidad ni permisos.
CREATE TABLE public.user_invitations (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 email text NOT NULL CHECK(email ~ '^[^@\s]{1,64}@[^@\s]{1,190}$'),
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 160),
 proposed_role_ids uuid[] NOT NULL DEFAULT '{}' CHECK(cardinality(proposed_role_ids)<=20),
 status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','cancelada','vinculada')),
 invited_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 cancelled_at timestamptz, cancelled_by uuid, linked_user_id uuid,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,invited_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,cancelled_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,linked_user_id) REFERENCES public.users(laboratory_id,id),
 CHECK((status='cancelada')=(cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)),
 CHECK((status='vinculada')=(linked_user_id IS NOT NULL))
);
CREATE UNIQUE INDEX user_invitations_pending_email ON public.user_invitations(laboratory_id,lower(email)) WHERE status='pendiente';
-- El runtime solo cancela una invitación pendiente; vincularla es tarea del propietario.
CREATE FUNCTION public.guard_user_invitation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'invitations are not deleted'; END IF;
 IF current_user='innovatech_api' AND (OLD.status<>'pendiente' OR NEW.status<>'cancelada'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.email,NEW.display_name,NEW.proposed_role_ids,NEW.invited_by,NEW.operation_id,NEW.created_at,NEW.linked_user_id)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.email,OLD.display_name,OLD.proposed_role_ids,OLD.invited_by,OLD.operation_id,OLD.created_at,OLD.linked_user_id))
 THEN RAISE EXCEPTION 'runtime may only cancel a pending invitation'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_user_invitation() FROM PUBLIC;
CREATE TRIGGER guard_user_invitation BEFORE UPDATE OR DELETE ON public.user_invitations FOR EACH ROW EXECUTE FUNCTION public.guard_user_invitation();

INSERT INTO public.commands(name) VALUES ('asignarRol'),('definirRol'),('cambiarEstadoUsuario'),('invitarUsuario'),('cancelarInvitacion'),('guardarPerfilPropio');

GRANT SELECT,INSERT ON public.user_invitations TO innovatech_api;
GRANT UPDATE(status,cancelled_at,cancelled_by) ON public.user_invitations TO innovatech_api;
