-- 017: autorización protegida (incremento III-A, decisión T1-B aprobada por el responsable).
-- (1) event_state_token: ÚNICA definición autoritativa del token de estado de un evento. La usan las
--     consultas de cuarentena (lectura) y authorize_and_resume_v2 (escritura). Formato v1 idéntico
--     al de la expresión del incremento I: 'v1.' || sha256 hex de los campos separados por '|',
--     instantes en UTC con microsegundos y NULL explícito como 'null'. Independiente de la zona de
--     sesión. Describe una versión de estado: no autentica ni autoriza.
-- (2) authorize_and_resume_v2: única ruta de autorización accesible al runtime. Comprueba autoridad,
--     bloquea el evento (FOR UPDATE) y, en este orden, EVENTO_INEXISTENTE, EVENTO_PUBLICADO,
--     EVENTO_NO_ADMITIDO, ESTADO_CAMBIADO (token), EVENTO_NO_EN_CUARENTENA y ERROR_NO_RESOLUBLE
--     (solo DEMANDA_CRITICA_VACIA es admitido). Después reutiliza authorize_and_resume (014) para la
--     validación de snapshot y demanda y la persistencia atómica, bajo el mismo bloqueo.
-- (3) El runtime y PUBLIC pierden EXECUTE sobre authorize_and_resume: la ruta sin token deja de ser
--     invocable por la aplicación. El owner (superusuario local) sigue siendo una frontera
--     privilegiada: esto NO protege frente a él.
-- El laboratorio no es parámetro: sale de laboratory_context (instalación de un solo laboratorio).
-- El actor queda ligado a una operación autorizarYReanudar con status NULL, que solo existe dentro
-- de la transacción que la reservó (runCommand fija status antes de confirmar).

CREATE FUNCTION public.event_state_token(lab uuid,event uuid,published_at timestamptz,quarantined_at timestamptz,
 next_attempt_at timestamptz,attempt_count integer,selected_resolution_version integer,last_error text)
RETURNS text LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,pg_temp AS $$
 SELECT 'v1.'||encode(sha256(convert_to(concat_ws('|',lab::text,event::text,
  coalesce(to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'null'),
  coalesce(to_char(quarantined_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'null'),
  coalesce(to_char(next_attempt_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'null'),
  coalesce(attempt_count::text,'null'),coalesce(selected_resolution_version::text,'null'),
  coalesce(encode(sha256(convert_to(last_error,'UTF8')),'hex'),'null')),'UTF8')),'hex')
$$;
REVOKE ALL ON FUNCTION public.event_state_token(uuid,uuid,timestamptz,timestamptz,timestamptz,integer,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.event_state_token(uuid,uuid,timestamptz,timestamptz,timestamptz,integer,integer,text) TO innovatech_api;

CREATE FUNCTION public.authorize_and_resume_v2(event uuid,actor uuid,operation uuid,expected_state_token text,demand jsonb,reason text)
RETURNS TABLE(version integer,previous_selected_version integer,previous_attempt_count integer,previous_last_error text,
 previous_quarantined_at text,previous_next_attempt_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lab uuid; ev public.business_events; current_token text;
BEGIN
 -- Argumentos y autoridad (antes de revelar nada del evento).
 IF event IS NULL OR actor IS NULL OR operation IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: argumentos nulos'; END IF;
 IF expected_state_token IS NULL OR expected_state_token !~ '^v1\.[0-9a-f]{64}$' THEN RAISE EXCEPTION 'TOKEN_INVALIDO: token de estado ausente o con formato inválido'; END IF;
 IF (SELECT count(*) FROM public.laboratory_context) <> 1 THEN RAISE EXCEPTION 'NO_AUTORIZADO: laboratorio no configurado'; END IF;
 SELECT c.id INTO lab FROM public.laboratory_context c;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active) THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='inventario.resolver' AND g.scope='laboratorio')
  AND NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=actor AND p.permission='inventario.resolver' AND p.scope='laboratorio')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: requiere inventario.resolver con alcance laboratorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='autorizarYReanudar' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 -- Evento bajo bloqueo de fila ANTES de comparar el token.
 SELECT * INTO ev FROM public.business_events e WHERE e.laboratory_id=lab AND e.id=event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'EVENTO_INEXISTENTE: evento inexistente'; END IF;
 IF ev.published_at IS NOT NULL THEN RAISE EXCEPTION 'EVENTO_PUBLICADO: no admite resoluciones ni cambios de selección'; END IF;
 IF ev.type IS DISTINCT FROM 'orden_enviada' OR ev.schema_version IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'EVENTO_NO_ADMITIDO: tipo o esquema no admitido'; END IF;
 current_token:=public.event_state_token(ev.laboratory_id,ev.id,ev.published_at,ev.quarantined_at,ev.next_attempt_at,ev.attempt_count,ev.selected_resolution_version,ev.last_error);
 IF current_token IS DISTINCT FROM expected_state_token THEN RAISE EXCEPTION 'ESTADO_CAMBIADO: el estado del evento cambió desde la lectura'; END IF;
 IF ev.quarantined_at IS NULL THEN RAISE EXCEPTION 'EVENTO_NO_EN_CUARENTENA: el evento no está en cuarentena'; END IF;
 IF ev.last_error IS NULL OR ev.last_error !~ '^DEMANDA_CRITICA_VACIA(:|[[:space:]]|$)' THEN RAISE EXCEPTION 'ERROR_NO_RESOLUBLE: el error del evento no admite resolución de demanda'; END IF;
 -- Validación de snapshot y demanda, versión, auditoría, vinculación y reanudación: función 014,
 -- invocada por el propietario de esta función bajo el mismo bloqueo y en la misma transacción.
 RETURN QUERY SELECT r.version,r.previous_selected_version,r.previous_attempt_count,r.previous_last_error,
  to_char(r.previous_quarantined_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(r.previous_next_attempt_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
 FROM public.authorize_and_resume(lab,event,actor,operation,demand,reason) r;
END $$;
REVOKE ALL ON FUNCTION public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text) TO innovatech_api;

-- (3) Retirada del acceso a la ruta sin token. validate_demand_line ya no era ejecutable por el runtime.
REVOKE ALL ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) FROM innovatech_api;
COMMENT ON FUNCTION public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text) IS
 'Interna desde 017: solo la invoca authorize_and_resume_v2 (mismo propietario). Sin EXECUTE para runtime ni PUBLIC.';
COMMENT ON FUNCTION public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text) IS
 'Autorización protegida (contrato 2): token de estado bajo FOR UPDATE, cuarentena y error admitido. El owner no queda restringido.';
COMMENT ON FUNCTION public.event_state_token(uuid,uuid,timestamptz,timestamptz,timestamptz,integer,integer,text) IS
 'Definición única del token de estado v1. Describe el estado; no es credencial ni permiso.';
