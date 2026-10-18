-- P9: archivos agregados tras la aceptación, ligados a una solicitud de cambio abierta.
-- El pedido y la solicitud conservan su historia; el vínculo no se modifica ni se borra.
CREATE TABLE public.order_change_request_attachments (
 laboratory_id uuid NOT NULL,
 order_id uuid NOT NULL,
 request_id uuid NOT NULL,
 attachment_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 context_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (laboratory_id, request_id, attachment_id),
 UNIQUE (laboratory_id, attachment_id),
 FOREIGN KEY (laboratory_id, order_id, request_id) REFERENCES public.order_change_requests(laboratory_id, order_id, id),
 FOREIGN KEY (laboratory_id, attachment_id) REFERENCES public.attachments(laboratory_id, id),
 FOREIGN KEY (laboratory_id, actor_id, operation_id) REFERENCES public.operations(laboratory_id, actor_id, operation_id),
 FOREIGN KEY (laboratory_id, context_id) REFERENCES public.order_contexts(laboratory_id, id)
);
CREATE INDEX change_request_attachments_order ON public.order_change_request_attachments(laboratory_id, order_id, request_id);

CREATE FUNCTION public.capture_guard_change_request_attachment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE req public.order_change_requests; att public.attachments; adm public.order_admin; op public.operations; ctx public.order_contexts;
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'INMUTABLE'; END IF;
 SELECT * INTO req FROM public.order_change_requests
 WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND id=NEW.request_id FOR UPDATE;
 SELECT * INTO att FROM public.attachments WHERE laboratory_id=NEW.laboratory_id AND id=NEW.attachment_id;
 SELECT * INTO adm FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id;
 IF req.id IS NULL OR req.status <> 'abierta' OR req.request_kind <> 'cambio'
 OR req.requested_by <> NEW.actor_id OR req.context_id <> NEW.context_id
 OR adm.approved_at IS NULL OR adm.cancelled_at IS NOT NULL OR adm.delivered_at IS NOT NULL
 OR att.id IS NULL OR att.entity <> 'orden' OR att.entity_id <> NEW.order_id
 OR att.uploaded_by <> NEW.actor_id OR att.context_id <> NEW.context_id OR att.operation_id <> NEW.operation_id
 OR op.command <> 'subirArchivo' OR op.status IS NOT NULL
 OR ctx.user_id <> NEW.actor_id OR NOT ctx.active OR ctx.customer_id IS DISTINCT FROM
 (SELECT customer_id FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id)
 OR NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=NEW.laboratory_id AND g.context_id=NEW.context_id AND g.permission='orders.create')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO'; END IF;
 IF cardinality(req.attachment_ids)+(SELECT count(*) FROM public.order_change_request_attachments x WHERE x.laboratory_id=NEW.laboratory_id AND x.request_id=NEW.request_id)>=100
 THEN RAISE EXCEPTION 'LIMITE_ARCHIVOS_SOLICITUD'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_change_request_attachment() FROM PUBLIC;
CREATE TRIGGER capture_guard_change_request_attachment BEFORE INSERT OR UPDATE OR DELETE ON public.order_change_request_attachments
FOR EACH ROW EXECUTE FUNCTION public.capture_guard_change_request_attachment();
GRANT SELECT, INSERT ON public.order_change_request_attachments TO innovatech_api;

CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_change_request_attachments
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_change_request_attachments ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.order_change_request_attachments
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_change_request_attachments ENABLE ALWAYS TRIGGER health_record_truncate;
