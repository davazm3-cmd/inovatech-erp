-- R219 snapshot of successful clinical versions; no factory policy, price, patient or historical backfill.
CREATE TABLE public.capture_clinical_reports(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,order_revision bigint NOT NULL CHECK(order_revision>0),
 actor_id uuid NOT NULL,actor_name text NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,header_revision)REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,actor_id)REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TABLE public.capture_clinical_messages(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,message_no integer NOT NULL CHECK(message_no>0),
 code text NOT NULL CHECK(length(code)BETWEEN 1 AND 100),kind text NOT NULL CHECK(kind IN('aviso','aviso_con_motivo','sugerencia')),
 message text NOT NULL CHECK(length(message)BETWEEN 1 AND 10000),work_id uuid,work_revision bigint,line_no smallint,line_key uuid,tooth smallint CHECK(tooth BETWEEN 11 AND 85),
 blocks_acceptance boolean NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,header_revision,message_no),
 FOREIGN KEY(laboratory_id,order_id,header_revision)REFERENCES public.capture_clinical_reports(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,work_id,work_revision)REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,work_id,work_revision,line_no)REFERENCES public.work_lines(laboratory_id,work_id,work_revision,line_no),
 CHECK((work_id IS NULL)=(work_revision IS NULL)),CHECK((line_no IS NULL)=(line_key IS NULL)),CHECK(line_no IS NULL OR work_id IS NOT NULL)
);
CREATE TABLE public.capture_clinical_reasons(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,line_no smallint NOT NULL,line_key uuid NOT NULL,tooth smallint NOT NULL,
 warning_code text NOT NULL CHECK(warning_code IN('V-107','V-108','V-109')),reason text NOT NULL CHECK(length(btrim(reason))+length(regexp_replace(btrim(reason),U&'[^\+010000-\+10FFFF]','','g'))BETWEEN 1 AND 500),
 registered_by uuid NOT NULL,registered_name text NOT NULL,registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,header_revision,work_id,line_key,tooth,warning_code),
 FOREIGN KEY(laboratory_id,order_id,header_revision)REFERENCES public.capture_clinical_reports(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,work_id,work_revision,line_no,tooth)REFERENCES public.work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth),
 FOREIGN KEY(laboratory_id,registered_by)REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER capture_clinical_report_immutable BEFORE UPDATE OR DELETE ON public.capture_clinical_reports FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER capture_clinical_message_immutable BEFORE UPDATE OR DELETE ON public.capture_clinical_messages FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER capture_clinical_reason_immutable BEFORE UPDATE OR DELETE ON public.capture_clinical_reasons FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_check_clinical_report()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations op JOIN public.order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(op.laboratory_id,NEW.context_id,op.actor_id)JOIN public.orders o ON(o.laboratory_id,o.id)=(NEW.laboratory_id,NEW.order_id)
 WHERE(op.laboratory_id,op.actor_id,op.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)AND op.status IS NULL AND op.context_id=NEW.context_id AND(op.capture_schema='captura-v1'OR(op.command='resolverSolicitudCambioCaptura'AND EXISTS(SELECT 1 FROM public.capture_change_request_applications m WHERE(m.laboratory_id,m.actor_id,m.operation_id,m.order_id,m.context_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,NEW.order_id,NEW.context_id))))
 AND ctx.active AND EXISTS(SELECT 1 FROM public.users u WHERE(u.laboratory_id,u.id,u.display_name)=(NEW.laboratory_id,NEW.actor_id,NEW.actor_name))AND o.capture_schema='captura-v1' AND o.header_revision=NEW.header_revision AND o.revision=NEW.order_revision)
 THEN RAISE EXCEPTION 'REPORTE_CLINICO_NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_clinical_report()FROM PUBLIC;
CREATE TRIGGER capture_clinical_report_bound BEFORE INSERT ON public.capture_clinical_reports FOR EACH ROW EXECUTE FUNCTION public.capture_check_clinical_report();
CREATE FUNCTION public.capture_check_clinical_child()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE t public.work_line_teeth;h bigint;s text;expected text;
BEGIN
 IF NEW.work_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.works w WHERE(w.laboratory_id,w.order_id,w.id)=(NEW.laboratory_id,NEW.order_id,NEW.work_id))THEN RAISE EXCEPTION 'TRABAJO_AJENO';END IF;
 IF NEW.line_no IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision,l.line_no,l.line_key)=(NEW.laboratory_id,NEW.work_id,NEW.work_revision,NEW.line_no,NEW.line_key))THEN RAISE EXCEPTION 'LINEA_AJENA';END IF;
 IF TG_TABLE_NAME='capture_clinical_reasons' THEN
  IF NOT EXISTS(SELECT 1 FROM public.capture_clinical_reports r WHERE(r.laboratory_id,r.order_id,r.header_revision,r.actor_id,r.actor_name)=(NEW.laboratory_id,NEW.order_id,NEW.header_revision,NEW.registered_by,NEW.registered_name))THEN RAISE EXCEPTION 'MOTIVO_AUTOR_INVALIDO';END IF;
  SELECT * INTO t FROM public.work_line_teeth WHERE(laboratory_id,work_id,work_revision,line_no,tooth)=(NEW.laboratory_id,NEW.work_id,NEW.work_revision,NEW.line_no,NEW.tooth);
  SELECT state INTO s FROM public.order_tooth_states WHERE(laboratory_id,order_id,header_revision,tooth)=(NEW.laboratory_id,NEW.order_id,NEW.header_revision,NEW.tooth);s:=coalesce(s,'normal');
  expected:=CASE WHEN s='normal'AND t.role='pontico'THEN 'V-107'WHEN s='normal'AND t.role='diente_repuesto'THEN 'V-108'WHEN s='implante'AND t.role='pontico'THEN 'V-109'END;
  IF expected IS NULL OR NEW.warning_code<>expected OR btrim(t.mark_text)IS DISTINCT FROM NEW.reason THEN RAISE EXCEPTION 'MOTIVO_NO_APLICA';END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_clinical_child()FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_clinical_message_bound AFTER INSERT ON public.capture_clinical_messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_clinical_child();
CREATE CONSTRAINT TRIGGER capture_clinical_reason_bound AFTER INSERT ON public.capture_clinical_reasons DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_clinical_child();
GRANT SELECT,INSERT ON public.capture_clinical_reports,public.capture_clinical_messages,public.capture_clinical_reasons TO innovatech_api;
