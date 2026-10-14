-- Captura F8 R-238/239/240: un hilo, mensajes inmutables y lectura individual.
-- Sin datos de ejemplo, dinero, canales externos ni cambios de históricos existentes.
CREATE TABLE public.order_messages(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid,
 seq integer NOT NULL CHECK(seq>0),side text NOT NULL CHECK(side IN('clinica','laboratorio')),
 author_id uuid NOT NULL,context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 author_name text NOT NULL CHECK(length(btrim(author_name))>0),author_role text NOT NULL CHECK(length(btrim(author_role))>0),
 body text NOT NULL,
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,seq),UNIQUE(laboratory_id,author_id,operation_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,author_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 CHECK((side='clinica')=(context_id IS NOT NULL)),
 CHECK(char_length(body)+char_length(regexp_replace(body,U&'[^\+010000-\+10FFFF]','','g')) BETWEEN 1 AND 2000),
 CHECK(body=regexp_replace(body,U&'(^[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+|[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+$)','','g'))
);
CREATE INDEX capture_messages_work ON public.order_messages(laboratory_id,order_id,work_id);
CREATE INDEX capture_messages_context ON public.order_messages(laboratory_id,context_id);
CREATE TRIGGER immutable_order_message BEFORE UPDATE OR DELETE ON public.order_messages FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.order_message_reads(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,user_id uuid NOT NULL,last_read_seq integer NOT NULL CHECK(last_read_seq>=0),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,user_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX capture_message_reads_user ON public.order_message_reads(laboratory_id,user_id,order_id);
CREATE FUNCTION public.guard_message_read() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'message reading history cannot be deleted'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.laboratory_id,NEW.order_id,NEW.user_id)<>(OLD.laboratory_id,OLD.order_id,OLD.user_id)
   OR NEW.last_read_seq<OLD.last_read_seq OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'message reading must advance revision and never move backwards'; END IF;
 IF NEW.last_read_seq>coalesce((SELECT max(seq) FROM public.order_messages WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id),0) THEN RAISE EXCEPTION 'LECTURA_FUTURA'; END IF;
 NEW.read_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_message_read() FROM PUBLIC;
CREATE TRIGGER guard_message_read BEFORE INSERT OR UPDATE OR DELETE ON public.order_message_reads FOR EACH ROW EXECUTE FUNCTION public.guard_message_read();
-- Vínculo cerrado al aviso existente: el consumidor revalida el contexto hoy, no el cuerpo congelado.
CREATE TABLE public.order_message_notice_contexts(
 laboratory_id uuid NOT NULL,notification_id uuid NOT NULL,message_id uuid NOT NULL,user_id uuid NOT NULL,context_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,notification_id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,message_id) REFERENCES public.order_messages(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id)
);
CREATE INDEX capture_message_notice_recipient ON public.order_message_notice_contexts(laboratory_id,user_id,context_id);
CREATE INDEX capture_message_notice_message ON public.order_message_notice_contexts(laboratory_id,message_id);
CREATE INDEX capture_message_notice_context ON public.order_message_notice_contexts(laboratory_id,context_id);
CREATE TRIGGER immutable_message_notice_context BEFORE UPDATE OR DELETE ON public.order_message_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_message_notice_context() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.notifications n JOIN public.order_messages m ON(m.laboratory_id,m.id)=(NEW.laboratory_id,NEW.message_id)
  JOIN public.order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(NEW.laboratory_id,NEW.context_id,NEW.user_id)
  JOIN public.orders o ON(o.laboratory_id,o.id)=(m.laboratory_id,m.order_id)
  WHERE n.laboratory_id=NEW.laboratory_id AND n.id=NEW.notification_id AND n.kind='captura.mensaje_clinica'
   AND n.audience_user_id=NEW.user_id AND n.entity='orden' AND n.entity_id=m.order_id AND ctx.customer_id=o.customer_id)
 THEN RAISE EXCEPTION 'AVISO_CONTEXTO_INVALIDO'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_message_notice_context() FROM PUBLIC;
CREATE TRIGGER guard_message_notice_context BEFORE INSERT ON public.order_message_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.guard_message_notice_context();
INSERT INTO public.commands(name) VALUES('escribirMensajeCaptura'),('marcarMensajesCapturaLeidos');
GRANT SELECT,INSERT ON public.order_messages,public.order_message_reads,public.order_message_notice_contexts TO innovatech_api;
GRANT UPDATE(last_read_seq,revision,read_at) ON public.order_message_reads TO innovatech_api;

CREATE FUNCTION public.guard_order_message() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE state public.order_admin;ctx public.order_contexts;
BEGIN
 SELECT * INTO state FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF state.cancelled_at IS NOT NULL OR state.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA'; END IF;
 IF (state.review_status='borrador' AND state.published_at IS NULL) OR state.discarded_at IS NOT NULL THEN RAISE EXCEPTION 'TRANSICION_INVALIDA'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.author_id AND operation_id=NEW.operation_id AND command='escribirMensajeCaptura' AND status IS NULL) THEN RAISE EXCEPTION 'NO_AUTORIZADO'; END IF;
 SELECT display_name INTO NEW.author_name FROM public.users WHERE laboratory_id=NEW.laboratory_id AND id=NEW.author_id AND active FOR SHARE;
 IF NEW.author_name IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO'; END IF;
 IF NEW.context_id IS NOT NULL THEN
  SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.author_id AND active FOR SHARE;
  IF ctx.id IS NULL OR ctx.kind NOT IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') THEN RAISE EXCEPTION 'NO_AUTORIZADO'; END IF;
  NEW.author_role:=CASE ctx.kind WHEN 'independent_dentist' THEN 'Dentista independiente' WHEN 'clinic_dentist' THEN 'Dentista de la clínica' WHEN 'clinic_admin' THEN 'Administración de la clínica' ELSE 'Personal de la clínica' END;
 ELSE
  SELECT coalesce(string_agg(r.label,', ' ORDER BY r.label),'Acceso del laboratorio') INTO NEW.author_role FROM public.user_roles ur JOIN public.roles r ON(r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id) WHERE ur.laboratory_id=NEW.laboratory_id AND ur.user_id=NEW.author_id;
 END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_message() FROM PUBLIC;
CREATE TRIGGER guard_order_message BEFORE INSERT ON public.order_messages FOR EACH ROW EXECUTE FUNCTION public.guard_order_message();
