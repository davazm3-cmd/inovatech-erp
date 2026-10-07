-- 056 · Reintentar un evento en cuarentena sin resolución de demanda (auditoría técnica del 2026-10-06, H-14: TRX-06 y FUN-22).
-- Hasta aquí la única salida de la cuarentena era authorize_and_resume_v2 (017), que solo admite DEMANDA_CRITICA_VACIA: un
-- evento que agotaba sus intentos por otra causa (un error técnico repetido, un almacén o un artículo desactivado y luego
-- reactivado, contención) quedaba en cuarentena para siempre y su orden, sin reserva. Ahora:
--  · quien puede resolver la cuarentena (inventario.resolver) la reintenta con motivo: el evento vuelve a la cola con el
--    contador en cero, sin cambiar su contenido ni su resolución seleccionada. El despachador lo procesa como cualquier otro;
--  · cada reintento queda en event_retries (append-only): quién, cuándo, por qué, con qué operación y el estado previo (intentos,
--    error, cuarentena, próximo intento). Además el comando registra su entrada en audit_entries;
--  · un evento cuyo error es DEMANDA_CRITICA_VACIA no se reintenta (volvería a fallar igual: su snapshot es inmutable): se
--    resuelve con una resolución autorizada (REQUIERE_RESOLUCION);
--  · misma frontera que 017: token de estado bajo FOR UPDATE del evento, permiso y operación reservada por el comando.
-- Los errores pasajeros ya no cuentan para la cuarentena (src/dispatcher.js): esto es para los demás.

-- 1. Bitácora de reintentos, append-only.
CREATE TABLE public.event_retries (
 laboratory_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), event_id uuid NOT NULL,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 previous_attempt_count integer NOT NULL CHECK(previous_attempt_count>=0), previous_last_error text,
 previous_quarantined_at timestamptz NOT NULL, previous_next_attempt_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES public.business_events(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX event_retries_event ON public.event_retries(laboratory_id,event_id,created_at);
CREATE TRIGGER immutable_event_retry BEFORE UPDATE OR DELETE ON public.event_retries FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 2. Comando.
INSERT INTO public.commands(name) VALUES ('reintentarEvento');

-- 3. Ruta de escritura controlada. Los errores llevan su código estable al inicio del mensaje (src/resolutions.js los traduce).
CREATE FUNCTION public.retry_quarantined_event(event uuid,actor uuid,operation uuid,expected_state_token text,reason text)
RETURNS TABLE(previous_attempt_count integer,previous_last_error text,previous_quarantined_at text,previous_next_attempt_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lab uuid; ev public.business_events; current_token text;
BEGIN
 -- Argumentos y autoridad (antes de revelar nada del evento).
 IF event IS NULL OR actor IS NULL OR operation IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: argumentos nulos'; END IF;
 IF expected_state_token IS NULL OR expected_state_token !~ '^v1\.[0-9a-f]{64}$' THEN RAISE EXCEPTION 'TOKEN_INVALIDO: token de estado ausente o con formato inválido'; END IF;
 IF reason IS NULL OR length(btrim(reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO: el reintento exige un motivo (1 a 500 caracteres)'; END IF;
 IF (SELECT count(*) FROM public.laboratory_context) <> 1 THEN RAISE EXCEPTION 'NO_AUTORIZADO: laboratorio no configurado'; END IF;
 SELECT c.id INTO lab FROM public.laboratory_context c;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active) THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='inventario.resolver' AND g.scope='laboratorio')
  AND NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   WHERE r.laboratory_id=lab AND r.user_id=actor AND p.permission='inventario.resolver' AND p.scope='laboratorio')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: requiere inventario.resolver con alcance laboratorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='reintentarEvento' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 -- Evento bajo bloqueo de fila ANTES de comparar el token.
 SELECT * INTO ev FROM public.business_events e WHERE e.laboratory_id=lab AND e.id=event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'EVENTO_INEXISTENTE: evento inexistente'; END IF;
 IF ev.published_at IS NOT NULL THEN RAISE EXCEPTION 'EVENTO_PUBLICADO: el evento ya fue procesado'; END IF;
 current_token:=public.event_state_token(ev.laboratory_id,ev.id,ev.published_at,ev.quarantined_at,ev.next_attempt_at,ev.attempt_count,ev.selected_resolution_version,ev.last_error);
 IF current_token IS DISTINCT FROM expected_state_token THEN RAISE EXCEPTION 'ESTADO_CAMBIADO: el estado del evento cambió desde la lectura'; END IF;
 IF ev.quarantined_at IS NULL THEN RAISE EXCEPTION 'EVENTO_NO_EN_CUARENTENA: el evento no está en cuarentena'; END IF;
 IF ev.last_error ~ '^DEMANDA_CRITICA_VACIA(:|[[:space:]]|$)' THEN
  RAISE EXCEPTION 'REQUIERE_RESOLUCION: un trabajo crítico sin demanda se libera con una resolución autorizada; reintentar volvería a fallar';
 END IF;
 INSERT INTO public.event_retries(laboratory_id,event_id,actor_id,operation_id,reason,previous_attempt_count,previous_last_error,previous_quarantined_at,previous_next_attempt_at)
 VALUES(lab,event,actor,operation,btrim(reason),ev.attempt_count,ev.last_error,ev.quarantined_at,ev.next_attempt_at);
 UPDATE public.business_events e SET quarantined_at=NULL,next_attempt_at=NULL,last_error=NULL,attempt_count=0 WHERE e.laboratory_id=lab AND e.id=event;
 RETURN QUERY SELECT ev.attempt_count,ev.last_error,
  to_char(ev.quarantined_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(ev.next_attempt_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
END $$;
REVOKE ALL ON FUNCTION public.retry_quarantined_event(uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.retry_quarantined_event(uuid,uuid,uuid,text,text) TO innovatech_api;
COMMENT ON FUNCTION public.retry_quarantined_event(uuid,uuid,uuid,text,text) IS
 'Reintento de un evento en cuarentena (056): token de estado bajo FOR UPDATE, inventario.resolver, motivo y bitácora en event_retries.';

-- 4. Privilegios del runtime (src/privilegios/056_reintento_cuarentena.js): lectura de la bitácora; escribe solo la función.
GRANT SELECT ON public.event_retries TO innovatech_api;
