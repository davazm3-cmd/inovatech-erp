-- 031: Configuración (fase 1). Corrige un DEFECTO de 020 que impedía usar las rutas controladas de escritura.
--
-- Defecto (verificado en una base nueva, 2026-10-02): en require_command_authority(lab,actor,operation,command,permission)
-- los parámetros `permission` y `command` se llaman igual que columnas de user_grants/role_permissions y operations.
-- PL/pgSQL rechaza la referencia ambigua (`column reference "permission" is ambiguous`) en la PRIMERA llamada, así que
-- fallaban todas las funciones que dependen de ella: admin_set_role_membership, admin_define_role y
-- admin_set_user_active (020) y, a través de require_command_authority_any, crm_upsert_customer, crm_upsert_dentist y
-- crm_set_dentist_link (021).
--
-- Corrección: misma firma, mismos nombres de parámetros (CREATE OR REPLACE no admite renombrarlos) y mismas reglas; solo se
-- añade `#variable_conflict use_variable` para que el nombre sin calificar sea siempre el parámetro y la columna se
-- escriba calificada (g.permission, p.permission, o.command). Sin cambios de privilegios del runtime: la función sigue
-- sin EXECUTE para PUBLIC y solo la invocan funciones SECURITY DEFINER del mismo propietario.
CREATE OR REPLACE FUNCTION public.require_command_authority(lab uuid,actor uuid,operation uuid,command text,permission text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_variable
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

-- Los comandos de Configuración y Mi cuenta ya están declarados en `commands` (019, 020 y 021) y las tablas que usan ya
-- conceden al runtime lo necesario (019, 020, 021 y 023): esta migración no crea tablas, permisos ni privilegios.
