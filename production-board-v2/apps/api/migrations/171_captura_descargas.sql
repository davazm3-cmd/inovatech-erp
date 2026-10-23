-- R-189: salida binaria de adjuntos de orden, con identidad y metadatos congelados.
INSERT INTO public.commands(name) VALUES ('registrarDescargaArchivoCaptura'),('registrarDescargaHojaCaptura'),('registrarDescargaCasoCaptura'),('registrarDescargaDocumentoClinicaCaptura') ON CONFLICT DO NOTHING;
ALTER TABLE public.order_output_log ALTER COLUMN context_id DROP NOT NULL;
ALTER TABLE public.order_output_log DROP CONSTRAINT order_output_log_subject_check;
ALTER TABLE public.order_output_log ADD CONSTRAINT order_output_log_subject_check CHECK(subject IN('detalle_clinico','hoja_produccion','archivo'));
ALTER TABLE public.order_output_log ADD COLUMN attachment_id uuid,
 ADD COLUMN file_name text,
 ADD COLUMN byte_size integer,
 ADD COLUMN sha256 text,
 ADD CONSTRAINT output_attachment_shape CHECK(
  (subject='archivo' AND kind='descarga' AND attachment_id IS NOT NULL AND file_name IS NOT NULL AND byte_size>0 AND sha256 IS NOT NULL AND sha256 ~ '^[0-9a-f]{64}$')
  OR (subject<>'archivo' AND attachment_id IS NULL AND file_name IS NULL AND byte_size IS NULL AND sha256 IS NULL)),
 ADD FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id);
CREATE INDEX order_output_attachment ON public.order_output_log(laboratory_id,attachment_id) WHERE attachment_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.check_order_output_command()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.subject='archivo' THEN
  IF NEW.kind<>'descarga' OR NOT EXISTS(SELECT 1 FROM public.attachments a WHERE(a.laboratory_id,a.id,a.entity_id,a.file_name,a.byte_size,a.sha256)=(NEW.laboratory_id,NEW.attachment_id,NEW.order_id,NEW.file_name,NEW.byte_size,NEW.sha256) AND a.entity='orden')
   THEN RAISE EXCEPTION 'output attachment mismatch';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.operations op WHERE(op.laboratory_id,op.actor_id,op.operation_id,op.order_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,NEW.order_id) AND op.command='registrarDescargaArchivoCaptura' AND op.status IS NULL)
   THEN RAISE EXCEPTION 'download operation mismatch';END IF;
  IF NEW.context_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.order_contexts ctx JOIN public.order_context_grants g ON(g.laboratory_id,g.context_id)=(ctx.laboratory_id,ctx.id) WHERE(ctx.laboratory_id,ctx.id,ctx.user_id)=(NEW.laboratory_id,NEW.context_id,NEW.actor_id) AND ctx.active AND g.permission='orders.read')
    THEN RAISE EXCEPTION 'output read permission required';END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=NEW.laboratory_id AND g.user_id=NEW.actor_id AND g.scope='laboratorio' AND g.permission IN('ordenes.leer','produccion.leer','calidad.leer'))
   AND NOT EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.role_permissions p ON(p.laboratory_id,p.role_id)=(ur.laboratory_id,ur.role_id) WHERE ur.laboratory_id=NEW.laboratory_id AND ur.user_id=NEW.actor_id AND p.scope='laboratorio' AND p.permission IN('ordenes.leer','produccion.leer','calidad.leer'))
   THEN RAISE EXCEPTION 'output laboratory permission required';END IF;
 ELSE
  IF NEW.context_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.order_contexts ctx WHERE(ctx.laboratory_id,ctx.id,ctx.user_id)=(NEW.laboratory_id,NEW.context_id,NEW.actor_id)AND ctx.active)THEN RAISE EXCEPTION 'output context mismatch';END IF;
  IF EXISTS(SELECT 1 FROM public.operations op WHERE(op.laboratory_id,op.actor_id,op.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)AND op.command=CASE WHEN NEW.kind='descarga' THEN 'registrarDescargaDocumentoClinicaCaptura' ELSE 'registrarDocumentoClinicaCaptura' END AND op.status IS NULL)THEN
   IF NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE(g.laboratory_id,g.context_id,g.permission)=(NEW.laboratory_id,NEW.context_id,'orders.read'))THEN RAISE EXCEPTION 'output read permission required';END IF;
  ELSIF EXISTS(SELECT 1 FROM public.operations op WHERE(op.laboratory_id,op.actor_id,op.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)AND op.command=CASE WHEN NEW.kind='descarga' THEN 'registrarDescargaCasoCaptura' ELSE 'registrarImpresionCasoCaptura' END AND op.status IS NULL)THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,CASE WHEN NEW.kind='descarga' THEN 'registrarDescargaCasoCaptura' ELSE 'registrarImpresionCasoCaptura' END,'ordenes.leer');
  ELSE PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,CASE WHEN NEW.kind='descarga' THEN 'registrarDescargaHojaCaptura' ELSE 'registrarImpresionCaptura' END,'ordenes.leer');END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE(o.laboratory_id,o.id,o.revision,o.header_revision)=(NEW.laboratory_id,NEW.order_id,NEW.order_revision,NEW.header_revision))THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='REVISION_CAMBIO';END IF;
 RETURN NEW;
END $$;
