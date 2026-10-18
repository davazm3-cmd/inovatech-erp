INSERT INTO public.commands(name)VALUES('registrarImpresionCaptura'),('registrarImpresionCasoCaptura'),('registrarDocumentoClinicaCaptura');
-- R189 / CLI04: entrega de documentos clínicos, no apertura de pantallas.
CREATE TABLE public.order_output_log(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,order_revision bigint NOT NULL CHECK(order_revision>0),header_revision bigint NOT NULL,
 actor_id uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('impresion','descarga')),
 subject text NOT NULL CHECK(subject IN('detalle_clinico','hoja_produccion')),
 at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,id,order_id),UNIQUE(laboratory_id,actor_id,operation_id,order_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id)
);
CREATE TABLE public.order_output_works(
 laboratory_id uuid NOT NULL,output_id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,
 PRIMARY KEY(laboratory_id,output_id,work_id),
 FOREIGN KEY(laboratory_id,output_id,order_id) REFERENCES public.order_output_log(laboratory_id,id,order_id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision)
);
CREATE INDEX order_output_order ON public.order_output_log(laboratory_id,order_id,at,id);
CREATE INDEX order_output_context ON public.order_output_log(laboratory_id,context_id);
CREATE INDEX order_output_operations ON public.order_output_log(laboratory_id,actor_id,operation_id);
CREATE INDEX order_output_work ON public.order_output_works(laboratory_id,work_id,work_revision);
CREATE TRIGGER immutable_order_output_log BEFORE UPDATE OR DELETE ON public.order_output_log FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_order_output_works BEFORE UPDATE OR DELETE ON public.order_output_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
GRANT SELECT,INSERT ON public.order_output_log,public.order_output_works TO innovatech_api;
CREATE FUNCTION public.check_order_output_command()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_contexts ctx WHERE(ctx.laboratory_id,ctx.id,ctx.user_id)=(NEW.laboratory_id,NEW.context_id,NEW.actor_id)AND ctx.active)THEN RAISE EXCEPTION 'output context mismatch';END IF;
 IF EXISTS(SELECT 1 FROM public.operations op WHERE(op.laboratory_id,op.actor_id,op.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)AND op.command='registrarDocumentoClinicaCaptura'AND op.status IS NULL)THEN
 IF NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE(g.laboratory_id,g.context_id,g.permission)=(NEW.laboratory_id,NEW.context_id,'orders.read'))THEN RAISE EXCEPTION 'output read permission required';END IF;
 ELSIF EXISTS(SELECT 1 FROM public.operations op WHERE(op.laboratory_id,op.actor_id,op.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)AND op.command='registrarImpresionCasoCaptura')THEN
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'registrarImpresionCasoCaptura','ordenes.leer');
 ELSE PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'registrarImpresionCaptura','ordenes.leer');END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE(o.laboratory_id,o.id,o.revision,o.header_revision)=(NEW.laboratory_id,NEW.order_id,NEW.order_revision,NEW.header_revision))THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='REVISION_CAMBIO';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_order_output_command BEFORE INSERT ON public.order_output_log FOR EACH ROW EXECUTE FUNCTION public.check_order_output_command();

REVOKE ALL ON FUNCTION public.check_order_output_command()FROM PUBLIC;
