-- R132-135: elementos fuera de precios/materiales, asociados a la cabecera histórica.
CREATE TABLE public.order_sent_items(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,item_no smallint NOT NULL CHECK(item_no>0),
 kind text NOT NULL CHECK(kind IN('catalogo','otro')),item_catalog text,item_code text,label text NOT NULL,
 other_text text,PRIMARY KEY(laboratory_id,order_id,header_revision,item_no),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,item_catalog,item_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 CHECK((kind='catalogo' AND item_catalog='elementos_enviados' AND item_code IS NOT NULL AND other_text IS NULL)
 OR(kind='otro' AND item_catalog IS NULL AND item_code IS NULL AND label='Otro' AND other_text IS NOT NULL AND (char_length(btrim(other_text))+char_length(regexp_replace(btrim(other_text),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 100))
);
CREATE TRIGGER immutable_sent_item BEFORE UPDATE OR DELETE ON public.order_sent_items FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_sent_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE t public.tech_catalog_items;
BEGIN
 IF NEW.kind='catalogo' THEN
  SELECT * INTO t FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key=NEW.item_catalog AND code=NEW.item_code;
  -- Una copia histórica conserva etiqueta aun si el catálogo cambió o fue desactivado.
  IF NOT EXISTS(SELECT 1 FROM public.order_sent_items p WHERE p.laboratory_id=NEW.laboratory_id AND p.order_id=NEW.order_id AND p.header_revision<NEW.header_revision AND p.kind=NEW.kind AND p.item_code=NEW.item_code AND p.label=NEW.label) THEN
   IF NOT t.active OR NOT EXISTS(SELECT 1 FROM public.works w JOIN public.work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) JOIN public.catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id) WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=NEW.order_id AND w.retired_at IS NULL AND t.attributes->'tipos_trabajo' ? i.category) THEN RAISE EXCEPTION 'ELEMENTO_NO_VALIDO';END IF;
   NEW.label:=t.label;
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_sent_item() FROM PUBLIC;
CREATE TRIGGER guard_sent_item BEFORE INSERT ON public.order_sent_items FOR EACH ROW EXECUTE FUNCTION public.guard_sent_item();
CREATE TABLE public.order_sent_item_corrections(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,
 requested_by_kind text NOT NULL CHECK(requested_by_kind IN('dentista','usuario_clinica')),
 requested_by_dentist_id uuid,requested_by_user_id uuid,requested_by_context_id uuid,
 channel_catalog text NOT NULL CHECK(channel_catalog='canales_contacto'),channel_code text NOT NULL,note text NOT NULL CHECK((char_length(btrim(note))+char_length(regexp_replace(btrim(note),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 500),
 captured_by uuid NOT NULL,context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,requested_by_dentist_id) REFERENCES public.dentists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requested_by_user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requested_by_context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,channel_catalog,channel_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,captured_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK((requested_by_kind='dentista' AND requested_by_dentist_id IS NOT NULL AND requested_by_user_id IS NULL AND requested_by_context_id IS NULL)OR(requested_by_kind='usuario_clinica' AND requested_by_dentist_id IS NULL AND requested_by_user_id IS NOT NULL AND requested_by_context_id IS NOT NULL))
);
CREATE INDEX sent_correction_actor_op ON public.order_sent_item_corrections(laboratory_id,captured_by,operation_id);
CREATE INDEX sent_correction_context ON public.order_sent_item_corrections(laboratory_id,context_id);
CREATE INDEX sent_correction_requester ON public.order_sent_item_corrections(laboratory_id,requested_by_user_id,requested_by_context_id);
CREATE INDEX sent_correction_channel ON public.order_sent_item_corrections(laboratory_id,channel_catalog,channel_code);
CREATE INDEX sent_correction_dentist ON public.order_sent_item_corrections(laboratory_id,requested_by_dentist_id);
CREATE TRIGGER immutable_sent_correction BEFORE UPDATE OR DELETE ON public.order_sent_item_corrections FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Guard R133 deferred: los elementos pueden insertarse después de actualizar el envío en la misma TRX.
CREATE FUNCTION public.capture_require_sent_items() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.id;
 IF o.capture_schema='captura-v1' AND o.submitted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_sent_items WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND header_revision=o.header_revision)
 AND NOT EXISTS(SELECT 1 FROM public.order_scan_links l WHERE l.laboratory_id=o.laboratory_id AND l.order_id=o.id AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))
 AND NOT EXISTS(SELECT 1 FROM public.attachments a LEFT JOIN LATERAL(SELECT kind FROM public.attachment_withdrawals w WHERE w.laboratory_id=a.laboratory_id AND w.attachment_id=a.id ORDER BY seq DESC LIMIT 1)last ON true WHERE a.laboratory_id=o.laboratory_id AND a.entity='orden' AND a.entity_id=o.id AND a.category='escaneo' AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL))
 THEN RAISE EXCEPTION 'ELEMENTO_REQUERIDO' USING ERRCODE='23514',CONSTRAINT='capture_sent_item_required';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_require_sent_items() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_sent_item_required AFTER INSERT OR UPDATE ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_require_sent_items();
GRANT SELECT,INSERT ON public.order_sent_items,public.order_sent_item_corrections TO innovatech_api;
INSERT INTO public.commands(name)VALUES('corregirElementosCaptura');

CREATE INDEX sent_items_catalog ON public.order_sent_items(laboratory_id,item_catalog,item_code);
CREATE FUNCTION public.guard_sent_correction() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders;h public.order_header_versions;ctx public.order_contexts;
BEGIN
 PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.captured_by,NEW.operation_id,ARRAY['corregirElementosCaptura'],'ordenes.gestionar');
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO h FROM public.order_header_versions WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND header_revision=NEW.header_revision;
 IF h.received_at IS NULL THEN RAISE EXCEPTION 'RECEPCION_NO_REGISTRADA';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='canales_contacto' AND code=NEW.channel_code AND active)THEN RAISE EXCEPTION 'CANAL_INVALIDO';END IF;
 IF NEW.requested_by_kind='dentista' THEN
  IF NEW.requested_by_dentist_id IS DISTINCT FROM h.requesting_dentist_id THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 ELSE
  SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.requested_by_context_id AND user_id=NEW.requested_by_user_id AND active;
  IF ctx.id IS NULL OR ctx.customer_id IS DISTINCT FROM o.customer_id OR ctx.kind NOT IN('clinic_admin','clinic_staff') OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.read')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF ctx.kind='clinic_staff' AND((ctx.dentist_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_dentist_scope d WHERE d.laboratory_id=ctx.laboratory_id AND d.context_id=ctx.id AND d.dentist_id=h.requesting_dentist_id))OR(ctx.branch_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_branch_scope b WHERE b.laboratory_id=ctx.laboratory_id AND b.context_id=ctx.id AND b.branch_id=h.customer_branch_id)))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_sent_correction() FROM PUBLIC;
CREATE TRIGGER guard_sent_correction BEFORE INSERT ON public.order_sent_item_corrections FOR EACH ROW EXECUTE FUNCTION public.guard_sent_correction();
