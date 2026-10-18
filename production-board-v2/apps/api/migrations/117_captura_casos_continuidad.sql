-- R200/208/202: preferencias por persona y relaciones inmutables; no copia datos ni dinero.
CREATE TABLE public.order_archive_events(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,user_id uuid NOT NULL,seq bigint NOT NULL CHECK(seq>0),
 action text NOT NULL CHECK(action IN('archivar','restaurar')),context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,user_id,seq),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id)
);
CREATE INDEX order_archives_user ON public.order_archive_events(laboratory_id,user_id,order_id,seq DESC);
CREATE INDEX order_archives_context ON public.order_archive_events(laboratory_id,context_id);
CREATE INDEX order_archives_op ON public.order_archive_events(laboratory_id,user_id,operation_id);
CREATE TABLE public.order_groups(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,group_number bigint GENERATED ALWAYS AS IDENTITY,
 customer_id uuid NOT NULL,patient_match_key text NOT NULL CHECK(length(patient_match_key)>0),created_by uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,group_number),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX order_groups_customer ON public.order_groups(laboratory_id,customer_id);
CREATE INDEX order_groups_op ON public.order_groups(laboratory_id,created_by,operation_id);
CREATE TABLE public.order_group_members(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,group_id uuid NOT NULL,order_id uuid NOT NULL,seq bigint NOT NULL CHECK(seq>0),
 action text NOT NULL CHECK(action IN('agregar','quitar')),removed_reason text,
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,seq),
 FOREIGN KEY(laboratory_id,group_id) REFERENCES public.order_groups(laboratory_id,id),FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK((action='quitar')=(removed_reason IS NOT NULL)),CHECK(removed_reason IS NULL OR(length(btrim(removed_reason))>0 AND char_length(removed_reason)+char_length(regexp_replace(removed_reason,U&'[^\+010000-\+10FFFF]','','g'))<=500))
);
CREATE INDEX order_group_members_group ON public.order_group_members(laboratory_id,group_id,order_id,seq DESC);
CREATE INDEX order_group_members_op ON public.order_group_members(laboratory_id,actor_id,operation_id);
CREATE FUNCTION public.guard_capture_archive() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lastseq bigint;lastaction text;cmd text;ctx public.order_contexts;state public.order_admin;
BEGIN
 SELECT * INTO state FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.user_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS DISTINCT FROM (CASE WHEN NEW.action='archivar' THEN 'archivarOrden' ELSE 'restaurarOrdenArchivada' END)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.context_id IS NOT NULL THEN
  SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.user_id AND active;
  IF ctx.id IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF ctx.kind IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') AND NEW.action='archivar' AND state.approved_at IS NOT NULL THEN RAISE EXCEPTION 'PEDIDO_ACEPTADO';END IF;
 END IF;
 SELECT coalesce(max(seq),0) INTO lastseq FROM public.order_archive_events WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND user_id=NEW.user_id;
 SELECT action INTO lastaction FROM public.order_archive_events WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND user_id=NEW.user_id ORDER BY seq DESC LIMIT 1;
 IF NEW.seq<>lastseq+1 OR NEW.action=coalesce(lastaction,'restaurar')THEN RAISE EXCEPTION 'ARCHIVO_VISTA_CAMBIO';END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_archive() FROM PUBLIC;
CREATE TRIGGER guard_capture_archive BEFORE INSERT ON public.order_archive_events FOR EACH ROW EXECUTE FUNCTION public.guard_capture_archive();
CREATE TRIGGER immutable_order_archive_event BEFORE UPDATE OR DELETE ON public.order_archive_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_capture_group_member() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE grp public.order_groups;item record;lastseq bigint;lastrow public.order_group_members;cmd text;
BEGIN
 SELECT a.review_status,a.published_at,o.customer_id,h.patient_comparison_key INTO item FROM public.orders o JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.order_id FOR UPDATE OF o,a;
 SELECT * INTO grp FROM public.order_groups WHERE laboratory_id=NEW.laboratory_id AND id=NEW.group_id;
 IF item.customer_id<>grp.customer_id THEN RAISE EXCEPTION 'CLIENTE_INCOMPATIBLE';END IF;
 IF item.patient_comparison_key<>grp.patient_match_key THEN RAISE EXCEPTION 'PACIENTE_INCOMPATIBLE';END IF;
 IF item.review_status='borrador' AND item.published_at IS NULL THEN RAISE EXCEPTION 'ESTADO_NO_PERMITE';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS DISTINCT FROM (CASE WHEN NEW.action='agregar' THEN 'agruparOrdenes' ELSE 'quitarDeGrupo' END)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT coalesce(max(seq),0) INTO lastseq FROM public.order_group_members WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 SELECT * INTO lastrow FROM public.order_group_members WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id ORDER BY seq DESC LIMIT 1;
 IF NEW.seq<>lastseq+1 OR(NEW.action='agregar' AND lastrow.action='agregar')OR(NEW.action='quitar' AND (lastrow.action IS DISTINCT FROM 'agregar' OR lastrow.group_id<>NEW.group_id))THEN RAISE EXCEPTION 'CASO_VIGENTE_CAMBIO';END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_group_member() FROM PUBLIC;
CREATE TRIGGER guard_capture_group_member BEFORE INSERT ON public.order_group_members FOR EACH ROW EXECUTE FUNCTION public.guard_capture_group_member();
CREATE TRIGGER immutable_order_group BEFORE UPDATE OR DELETE ON public.order_groups FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_order_group_member BEFORE UPDATE OR DELETE ON public.order_group_members FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
INSERT INTO public.commands(name)VALUES('archivarOrden'),('restaurarOrdenArchivada'),('agruparOrdenes'),('quitarDeGrupo');
GRANT SELECT,INSERT ON public.order_archive_events,public.order_groups,public.order_group_members TO innovatech_api;

-- Una nueva cabecera no puede romper la identidad del caso vigente.
CREATE FUNCTION public.check_capture_group_patient() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE member public.order_group_members;grp public.order_groups;item record;
BEGIN
 SELECT * INTO member FROM public.order_group_members WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.id ORDER BY seq DESC LIMIT 1;
 IF member.action IS DISTINCT FROM 'agregar' THEN RETURN NULL;END IF;
 SELECT * INTO grp FROM public.order_groups WHERE laboratory_id=NEW.laboratory_id AND id=member.group_id;
 SELECT o.customer_id,h.patient_comparison_key INTO item FROM public.orders o JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.id;
 IF item.customer_id IS DISTINCT FROM grp.customer_id OR item.patient_comparison_key IS DISTINCT FROM grp.patient_match_key THEN RAISE EXCEPTION 'PACIENTE_INCOMPATIBLE';END IF;RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_capture_group_patient() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_capture_group_patient AFTER UPDATE ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_capture_group_patient();
