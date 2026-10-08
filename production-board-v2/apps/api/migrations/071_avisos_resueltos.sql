-- 071 · Avisos resueltos: leídos para todos, también para quien recibe el permiso después (decisiones de David del 2026-10-08,
-- AUD-95 y AUD-96, sobre el mecanismo de AUD-48 de la 068 y marcarLeidoParaTodos, src/comun.js).
--  · AUD-96: un aviso que ya no pide nada (un «OC-… por aprobar» cuya OC se aprobó, se canceló, se envió, quedó en precios por
--    capturar o recibió un «por aprobar» más nuevo; un «Cancelación de la nómina … solicitada» cuya solicitud se resolvió) queda
--    marcado como resuelto (notification_resolutions). El panel lo trata como leído para cualquiera que lo vea, también para quien
--    recibió el permiso de su audiencia después de resolverse. Hasta hoy la marca era solo por persona (notification_reads, 019) y
--    la recibía quien era destinatario en ese momento: quien recibía el permiso después lo veía sin leer.
--  · Ningún aviso se borra ni se edita (los avisos siguen inmutables, 019): la resolución es su propio registro, solo de alta, con
--    el instante que pone la base. Lo registra marcarLeidoParaTodos en la misma transacción del comando que resuelve.
--  · Cada persona puede seguir dejando «no leído» un aviso resuelto, como hoy: como ya no tiene marca de lectura que retirar para
--    quien lo ve leído por estar resuelto, su «no leído» queda como marca propia (notification_unread_marks), que solo existe para
--    un aviso resuelto y que se retira al volver a marcarlo leído. Una resolución nueva del mismo aviso lo deja leído otra vez para
--    todos, como hacía marcarLeidoParaTodos con las marcas por persona.
--  · Los avisos de antes de la 071 que ya estaban resueltos se marcan aquí, a partir del estado actual de su OC o de su periodo, con
--    las mismas reglas que los comandos (AUD-77, AUD-85, AUD-92, AUD-95 y AUD-48). Una base nueva no tiene avisos: no inserta nada.
-- Privilegios del runtime: SELECT e INSERT sobre notification_resolutions (sin UPDATE ni DELETE; immutable_record lo repite, y la
-- guarda pone el instante); SELECT, INSERT y DELETE sobre notification_unread_marks, como sobre notification_reads (019).

CREATE TABLE public.notification_resolutions (
 laboratory_id uuid NOT NULL, notification_id uuid NOT NULL,
 resolved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,notification_id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notifications(laboratory_id,id)
);
COMMENT ON TABLE public.notification_resolutions IS
 'Aviso que ya no pide nada (071, AUD-96): el panel lo muestra leído a todos sus destinatarios, también a quien recibe el permiso después.';
CREATE TRIGGER immutable_notification_resolution BEFORE UPDATE OR DELETE ON public.notification_resolutions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_notification_resolution() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 NEW.resolved_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_notification_resolution() FROM PUBLIC;
CREATE TRIGGER guard_notification_resolution BEFORE INSERT ON public.notification_resolutions FOR EACH ROW EXECUTE FUNCTION public.guard_notification_resolution();

CREATE TABLE public.notification_unread_marks (
 laboratory_id uuid NOT NULL, notification_id uuid NOT NULL, user_id uuid NOT NULL,
 marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,notification_id,user_id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notification_resolutions(laboratory_id,notification_id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id)
);
COMMENT ON TABLE public.notification_unread_marks IS
 'Persona que dejó «no leído» un aviso resuelto (071, AUD-96): solo existe para un aviso resuelto; se retira al marcarlo leído.';
-- Como la marca de lectura (019): puede retirarse pero nunca editarse.
CREATE TRIGGER immutable_notification_unread_mark BEFORE UPDATE ON public.notification_unread_marks FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Avisos anteriores ya resueltos. «OC-… por aprobar» (inventario.compra sobre orden_compra): la OC dejó el borrador (enviada,
-- cancelada, recibida o cerrada), tiene una aprobación vigente, tiene precios por capturar o ya salió un «por aprobar» más nuevo de
-- ella. «Cancelación … solicitada» (nomina.cancelacion_solicitada sobre periodo_nomina): el periodo no tiene solicitud pendiente o ya
-- salió un aviso más nuevo de otra solicitud.
INSERT INTO public.notification_resolutions(laboratory_id,notification_id)
SELECT n.laboratory_id,n.id FROM public.notifications n
 JOIN public.inventory_purchase_orders o ON o.laboratory_id=n.laboratory_id AND o.id=n.entity_id
 WHERE n.kind='inventario.compra' AND n.entity='orden_compra'
  AND (o.status<>'borrador'
   OR (o.approval_status='aprobada' AND o.approval_fingerprint=public.inventory_purchase_order_fingerprint(o.laboratory_id,o.id))
   OR EXISTS(SELECT 1 FROM public.inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id AND l.unit_cost IS NULL)
   OR EXISTS(SELECT 1 FROM public.notifications m WHERE m.laboratory_id=n.laboratory_id AND m.kind=n.kind AND m.entity=n.entity AND m.entity_id=n.entity_id
     AND (m.created_at,m.id)>(n.created_at,n.id)))
UNION
SELECT n.laboratory_id,n.id FROM public.notifications n
 WHERE n.kind='nomina.cancelacion_solicitada' AND n.entity='periodo_nomina'
  AND (NOT EXISTS(SELECT 1 FROM public.payroll_cancellation_requests r WHERE r.laboratory_id=n.laboratory_id AND r.period_id=n.entity_id AND r.status='pendiente')
   OR EXISTS(SELECT 1 FROM public.notifications m WHERE m.laboratory_id=n.laboratory_id AND m.kind=n.kind AND m.entity=n.entity AND m.entity_id=n.entity_id
     AND (m.created_at,m.id)>(n.created_at,n.id)));

-- Privilegios del runtime (src/privilegios/071_avisos_resueltos.js).
GRANT SELECT,INSERT ON public.notification_resolutions TO innovatech_api;
GRANT SELECT,INSERT,DELETE ON public.notification_unread_marks TO innovatech_api;
