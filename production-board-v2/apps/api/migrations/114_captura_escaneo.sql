-- R149/246: sin descarga, dominios de fábrica ni cambios de revisión de la orden.
CREATE TABLE public.order_scan_links(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,url text NOT NULL,
 added_by uuid NOT NULL,context_id uuid,operation_id uuid NOT NULL,added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 replaces_link_id uuid,withdrawn_at timestamptz,withdrawn_by uuid,withdraw_reason text,withdraw_operation_id uuid,
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,added_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,replaces_link_id) REFERENCES public.order_scan_links(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,withdrawn_by,withdraw_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK(replaces_link_id IS DISTINCT FROM id),
 CHECK(char_length(url)+char_length(regexp_replace(url,U&'[^\+010000-\+10FFFF]','','g')) BETWEEN 1 AND 2048),
 CHECK(url~*'^https://(\[[0-9a-f:.]+\]|[^:/?#@]+)([/\?#]|$)' AND url !~ '[[:cntrl:][:space:]]' AND strpos(url,chr(92))=0),
 CHECK((withdrawn_at IS NULL)=(withdrawn_by IS NULL) AND(withdrawn_at IS NULL)=(withdraw_reason IS NULL) AND(withdrawn_at IS NULL)=(withdraw_operation_id IS NULL)),
 CHECK(withdraw_reason IS NULL OR char_length(btrim(withdraw_reason)) BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX scan_link_replaced_once ON public.order_scan_links(laboratory_id,replaces_link_id) WHERE replaces_link_id IS NOT NULL;
CREATE INDEX scan_links_order ON public.order_scan_links(laboratory_id,order_id,added_at,id);
CREATE INDEX scan_links_actor_op ON public.order_scan_links(laboratory_id,added_by,operation_id);
CREATE INDEX scan_links_context ON public.order_scan_links(laboratory_id,context_id);
CREATE INDEX scan_links_withdraw_op ON public.order_scan_links(laboratory_id,withdrawn_by,withdraw_operation_id);
CREATE FUNCTION public.guard_scan_link() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE state public.order_admin;oldlink public.order_scan_links;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable scan link history';END IF;
 SELECT * INTO state FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF state.cancelled_at IS NOT NULL OR state.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.url,NEW.added_by,NEW.context_id,NEW.operation_id,NEW.added_at,NEW.replaces_link_id)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.url,OLD.added_by,OLD.context_id,OLD.operation_id,OLD.added_at,OLD.replaces_link_id)
   OR OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NULL THEN RAISE EXCEPTION 'scan link permits one withdrawal only';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.withdrawn_by AND operation_id=NEW.withdraw_operation_id AND command='retirarEnlaceEscaneo' AND status IS NULL)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF EXISTS(SELECT 1 FROM public.order_scan_links WHERE laboratory_id=NEW.laboratory_id AND replaces_link_id=NEW.id)THEN RAISE EXCEPTION 'ENLACE_NO_VIGENTE';END IF;
  NEW.withdrawn_at:=clock_timestamp();RETURN NEW;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.added_by AND operation_id=NEW.operation_id AND command='agregarEnlaceEscaneo' AND status IS NULL)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.replaces_link_id IS NOT NULL THEN
  SELECT * INTO oldlink FROM public.order_scan_links WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND id=NEW.replaces_link_id;
  IF oldlink.id IS NULL OR oldlink.withdrawn_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.order_scan_links WHERE laboratory_id=NEW.laboratory_id AND replaces_link_id=oldlink.id)THEN RAISE EXCEPTION 'ENLACE_NO_VIGENTE';END IF;
 END IF;
 NEW.added_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_scan_link() FROM PUBLIC;
CREATE TRIGGER guard_scan_link BEFORE INSERT OR UPDATE OR DELETE ON public.order_scan_links FOR EACH ROW EXECUTE FUNCTION public.guard_scan_link();
INSERT INTO public.commands(name)VALUES('agregarEnlaceEscaneo'),('retirarEnlaceEscaneo');
GRANT SELECT,INSERT ON public.order_scan_links TO innovatech_api;
GRANT UPDATE(withdrawn_at,withdrawn_by,withdraw_reason,withdraw_operation_id) ON public.order_scan_links TO innovatech_api;
