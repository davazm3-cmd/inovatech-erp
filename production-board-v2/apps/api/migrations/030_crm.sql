-- 030: CRM de clínicas y dentistas (módulo Dentistas). Sin tablas nuevas: reutiliza 021 (perfiles, contactos,
-- configuración del portal, vínculos y notas CRM mediante las funciones crm_*), 019 (archivos, auditoría, avisos,
-- configuración versionada) y 024 (cuentas por cobrar, SOLO lectura desde este módulo).
-- Reglas:
--  (1) El estado comercial del cliente (prospecto|activo|suspendido|inactivo) cambia solo por transiciones declaradas.
--      Las transiciones NO están confirmadas por el negocio: viven en la configuración versionada `clientes.transiciones`
--      (src/ajustes/dentistas.js; la semilla carga valores de EJEMPLO). El módulo las valida y este disparador las
--      repite para el runtime; sin configuración vigente el runtime no cambia estados (CONFIGURACION_PENDIENTE).
--      El propietario (migraciones, herramientas controladas) no queda restringido, igual que en 020.
--  (2) Índices de lectura del directorio: vínculos por dentista y alertas abiertas.
--  (3) Comandos nuevos del módulo (operations.command tiene FK a commands).
-- No concede privilegios nuevos al runtime (src/privilegios/030_crm.js declara un contrato vacío).

-- 0. DEFECTO de 020 (verificado en base nueva, 2026-10-02): en require_command_authority los parámetros `permission` y
--    `command` se llaman igual que columnas de user_grants/role_permissions y operations; PL/pgSQL rechaza la referencia
--    ambigua en la primera llamada y fallaban crm_upsert_customer, crm_upsert_dentist y crm_set_dentist_link (021), que
--    este módulo necesita. Corrección IDÉNTICA a la de la copia de Configuración (031_configuracion.sql): misma firma,
--    mismas reglas, solo `#variable_conflict use_variable`. Si ambas migraciones se integran, la segunda deja el mismo
--    cuerpo. Sin cambios de privilegios: sigue sin EXECUTE para PUBLIC y solo la invocan funciones SECURITY DEFINER.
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

-- 1. Transición del estado comercial repetida en la base.
CREATE FUNCTION public.guard_customer_status() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cfg jsonb;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status OR current_user<>'innovatech_api' THEN RETURN NEW; END IF;
 SELECT v.payload INTO cfg FROM public.settings_current s
  JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
  WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='clientes.transiciones';
 IF cfg IS NULL THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE: el laboratorio no ha configurado clientes.transiciones'; END IF;
 IF jsonb_typeof(cfg->'transiciones'->OLD.status) IS DISTINCT FROM 'array' OR NOT ((cfg->'transiciones'->OLD.status) ? NEW.status)
 THEN RAISE EXCEPTION 'TRANSICION_INVALIDA: % → % no permitido por la configuración vigente',OLD.status,NEW.status; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_customer_status() FROM PUBLIC;
CREATE TRIGGER guard_customer_status BEFORE UPDATE OF status ON public.customer_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_customer_status();

-- 2. Índices de lectura.
CREATE INDEX customer_dentists_dentist ON public.customer_dentists(laboratory_id,dentist_id);
CREATE INDEX crm_notes_open_alerts ON public.crm_notes(laboratory_id,entity,entity_id) WHERE kind='alerta' AND resolved_at IS NULL;
CREATE INDEX crm_notes_recent ON public.crm_notes(laboratory_id,created_at DESC,id DESC);

-- 3. Comandos del módulo (los de alta/edición, vínculos, contactos, portal y notas ya existen desde 021).
INSERT INTO public.commands(name) VALUES ('cambiarEstadoClienteCrm'),('guardarPreferenciasDentista');
