-- R147/148: historia añadida sin cambiar contenido, clase ni retiro históricos.
ALTER TABLE public.attachments ADD COLUMN uploader_side text CHECK(uploader_side IN('clinica','laboratorio')),
 ADD COLUMN context_id uuid,ADD FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 DROP CONSTRAINT attachments_visibility_check,ADD CONSTRAINT attachments_visibility_check CHECK(visibility IN('operacional','comercial','interna','compartida'));
CREATE INDEX attachment_capture_context ON public.attachments(laboratory_id,context_id);
CREATE TABLE public.attachment_visibility_changes(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,attachment_id uuid NOT NULL,seq integer NOT NULL CHECK(seq>0),
 previous_visibility text NOT NULL CHECK(previous_visibility IN('operacional','comercial','interna','compartida')),
 visibility text NOT NULL CHECK(visibility IN('comercial','interna','compartida')),reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL,context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,attachment_id,seq),CHECK(previous_visibility<>visibility),
 FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id)
);
CREATE INDEX attachment_visibility_op ON public.attachment_visibility_changes(laboratory_id,actor_id,operation_id);
CREATE INDEX attachment_visibility_context ON public.attachment_visibility_changes(laboratory_id,context_id);
CREATE TABLE public.attachment_withdrawals(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,attachment_id uuid NOT NULL,seq integer NOT NULL CHECK(seq>0),
 kind text NOT NULL CHECK(kind IN('retiro','restauracion')),reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL,context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,attachment_id,seq),
 FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id)
);
CREATE INDEX attachment_withdrawal_op ON public.attachment_withdrawals(laboratory_id,actor_id,operation_id);
CREATE INDEX attachment_withdrawal_context ON public.attachment_withdrawals(laboratory_id,context_id);
CREATE FUNCTION public.guard_capture_attachment_history() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item public.attachments;state public.order_admin;lastseq integer;currentvisibility text;currentwithdrawn boolean;cmd text;
BEGIN
 SELECT * INTO item FROM public.attachments WHERE laboratory_id=NEW.laboratory_id AND id=NEW.attachment_id;
 IF item.entity<>'orden' THEN RAISE EXCEPTION 'capture attachment history requires order';END IF;
 SELECT * INTO state FROM public.order_admin WHERE laboratory_id=item.laboratory_id AND order_id=item.entity_id FOR UPDATE;
 SELECT * INTO item FROM public.attachments WHERE laboratory_id=NEW.laboratory_id AND id=NEW.attachment_id FOR UPDATE;
 IF state.cancelled_at IS NOT NULL OR state.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF TG_TABLE_NAME='attachment_visibility_changes' THEN
  IF cmd IS DISTINCT FROM 'reclasificarArchivoCaptura' THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  SELECT coalesce(max(seq),0) INTO lastseq FROM public.attachment_visibility_changes WHERE laboratory_id=NEW.laboratory_id AND attachment_id=NEW.attachment_id;
  SELECT visibility INTO currentvisibility FROM public.attachment_visibility_changes WHERE laboratory_id=NEW.laboratory_id AND attachment_id=NEW.attachment_id ORDER BY seq DESC LIMIT 1;
  IF NEW.seq<>lastseq+1 OR NEW.previous_visibility IS DISTINCT FROM coalesce(currentvisibility,item.visibility) THEN RAISE EXCEPTION 'CLASE_ARCHIVO_CAMBIO';END IF;
 ELSE
  IF (NEW.kind='retiro' AND cmd IS DISTINCT FROM 'retirarArchivoCaptura' AND cmd IS DISTINCT FROM 'retirarArchivo') OR(NEW.kind='restauracion' AND cmd IS DISTINCT FROM 'restaurarArchivoCaptura') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  SELECT coalesce(max(seq),0) INTO lastseq FROM public.attachment_withdrawals WHERE laboratory_id=NEW.laboratory_id AND attachment_id=NEW.attachment_id;
  SELECT(kind='retiro') INTO currentwithdrawn FROM public.attachment_withdrawals WHERE laboratory_id=NEW.laboratory_id AND attachment_id=NEW.attachment_id ORDER BY seq DESC LIMIT 1;
  IF NEW.seq<>lastseq+1 OR(NEW.kind='retiro')=coalesce(currentwithdrawn,item.withdrawn_at IS NOT NULL) THEN RAISE EXCEPTION 'RETIRO_ARCHIVO_CAMBIO';END IF;
 END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_attachment_history() FROM PUBLIC;
CREATE TRIGGER guard_capture_attachment_history BEFORE INSERT ON public.attachment_visibility_changes FOR EACH ROW EXECUTE FUNCTION public.guard_capture_attachment_history();
CREATE TRIGGER guard_capture_attachment_history BEFORE INSERT ON public.attachment_withdrawals FOR EACH ROW EXECUTE FUNCTION public.guard_capture_attachment_history();
CREATE TRIGGER immutable_attachment_visibility_change BEFORE UPDATE OR DELETE ON public.attachment_visibility_changes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_attachment_withdrawal BEFORE UPDATE OR DELETE ON public.attachment_withdrawals FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.freeze_capture_attachment_uploader() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ctx public.order_contexts;
BEGIN
 IF TG_OP='UPDATE' THEN IF ROW(NEW.uploader_side,NEW.context_id) IS DISTINCT FROM ROW(OLD.uploader_side,OLD.context_id)THEN RAISE EXCEPTION 'immutable attachment uploader side/context';END IF;RETURN NEW;END IF;
 IF NEW.entity='orden' THEN
  IF NEW.context_id IS NOT NULL THEN
   SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.uploaded_by AND active;
   IF ctx.id IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  END IF;
  NEW.uploader_side:=CASE WHEN ctx.kind IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') THEN 'clinica' ELSE 'laboratorio' END;
 END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.freeze_capture_attachment_uploader() FROM PUBLIC;
CREATE TRIGGER freeze_capture_attachment_uploader BEFORE INSERT OR UPDATE ON public.attachments FOR EACH ROW EXECUTE FUNCTION public.freeze_capture_attachment_uploader();
INSERT INTO public.commands(name)VALUES('reclasificarArchivoCaptura'),('retirarArchivoCaptura'),('restaurarArchivoCaptura');
GRANT SELECT,INSERT ON public.attachment_visibility_changes,public.attachment_withdrawals TO innovatech_api;
