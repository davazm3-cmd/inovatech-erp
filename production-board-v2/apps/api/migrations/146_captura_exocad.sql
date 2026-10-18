--139 R150-158: explicit versioned catalog equivalences and native export evidence. No sample mappings or business defaults.
INSERT INTO public.permissions(code)VALUES('ordenes.exportar')ON CONFLICT DO NOTHING;
INSERT INTO public.commands(name)VALUES('guardarEquivalenciaExocadCaptura'),('exportarExocadCaptura'),('guardarWorkParamsExocadCaptura');
CREATE TABLE public.catalog_exocad_versions(
 laboratory_id uuid NOT NULL,item_id uuid NOT NULL,item_version bigint NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 expected_revision bigint NOT NULL CHECK(expected_revision>=0),payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason))BETWEEN 1 AND 500),at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,item_id,item_version,revision),UNIQUE(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,item_id,item_version)REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id));
CREATE TRIGGER immutable_catalog_exocad BEFORE UPDATE OR DELETE ON public.catalog_exocad_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_catalog_exocad()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE latest bigint;
BEGIN
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'guardarEquivalenciaExocadCaptura','catalogo.gestionar');
 PERFORM 1 FROM public.catalog_item_versions WHERE laboratory_id=NEW.laboratory_id AND item_id=NEW.item_id AND version=NEW.item_version FOR UPDATE;
 SELECT coalesce(max(revision),0)INTO latest FROM public.catalog_exocad_versions WHERE laboratory_id=NEW.laboratory_id AND item_id=NEW.item_id AND item_version=NEW.item_version;
 IF NEW.expected_revision<>latest OR NEW.revision<>latest+1 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO',MESSAGE='REVISION_CAMBIO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_catalog_exocad()FROM PUBLIC;
CREATE TRIGGER guard_catalog_exocad BEFORE INSERT ON public.catalog_exocad_versions FOR EACH ROW EXECUTE FUNCTION public.guard_catalog_exocad();
CREATE TABLE public.order_exports(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,order_revision bigint NOT NULL,header_revision bigint NOT NULL,
 actor_id uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,attachment_id uuid NOT NULL,sha256 text NOT NULL CHECK(sha256~'^[0-9a-f]{64}$'),
 config_revision bigint NOT NULL,scope text NOT NULL DEFAULT'exocad.exportacion'CHECK(scope='exocad.exportacion'),pending_verification boolean NOT NULL CHECK(pending_verification),at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,id,order_id),UNIQUE(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,order_id,header_revision)REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,attachment_id)REFERENCES public.attachments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,scope,config_revision)REFERENCES public.settings_versions(laboratory_id,scope,revision));
CREATE TABLE public.order_export_works(
 laboratory_id uuid NOT NULL,export_id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,
 PRIMARY KEY(laboratory_id,export_id,work_id),
 FOREIGN KEY(laboratory_id,export_id,order_id)REFERENCES public.order_exports(laboratory_id,id,order_id),
 FOREIGN KEY(laboratory_id,order_id,work_id)REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision)REFERENCES public.work_versions(laboratory_id,work_id,work_revision));
CREATE INDEX order_exports_order ON public.order_exports(laboratory_id,order_id,at,id);
CREATE INDEX order_exports_attachment ON public.order_exports(laboratory_id,attachment_id);
CREATE INDEX order_exports_context ON public.order_exports(laboratory_id,context_id);
CREATE INDEX order_exports_config ON public.order_exports(laboratory_id,scope,config_revision);
CREATE INDEX order_export_work_revision ON public.order_export_works(laboratory_id,work_id,work_revision);
CREATE TRIGGER immutable_order_exports BEFORE UPDATE OR DELETE ON public.order_exports FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_order_export_works BEFORE UPDATE OR DELETE ON public.order_export_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_order_export()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.order_admin;o public.orders;
BEGIN
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'exportarExocadCaptura','ordenes.exportar');
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'exportarExocadCaptura','ordenes.leer');
 IF NOT EXISTS(SELECT 1 FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active AND kind IN('lab_staff','lab_admin','technician'))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF a.approved_at IS NULL OR a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR a.discarded_at IS NOT NULL OR a.published_at IS NOT NULL AND o.submitted_at IS NULL THEN RAISE EXCEPTION 'ESTADO_NO_PERMITE';END IF;
 IF o.revision IS DISTINCT FROM NEW.order_revision OR o.header_revision IS DISTINCT FROM NEW.header_revision THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND context_id=NEW.context_id AND status IS NULL)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.attachments WHERE laboratory_id=NEW.laboratory_id AND id=NEW.attachment_id AND entity='orden'AND entity_id=NEW.order_id AND visibility='interna'AND category='exocad'AND sha256=NEW.sha256 AND uploaded_by=NEW.actor_id AND operation_id=NEW.operation_id AND context_id=NEW.context_id)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_export()FROM PUBLIC;
CREATE TRIGGER guard_order_export BEFORE INSERT ON public.order_exports FOR EACH ROW EXECUTE FUNCTION public.guard_order_export();
GRANT SELECT,INSERT ON public.catalog_exocad_versions,public.order_exports,public.order_export_works TO innovatech_api;
CREATE FUNCTION public.guard_order_export_work()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE parent public.order_exports;
BEGIN
 SELECT * INTO parent FROM public.order_exports WHERE laboratory_id=NEW.laboratory_id AND id=NEW.export_id;
 PERFORM public.require_command_authority(NEW.laboratory_id,parent.actor_id,parent.operation_id,'exportarExocadCaptura','ordenes.exportar');
 IF parent.order_id IS DISTINCT FROM NEW.order_id OR NOT EXISTS(SELECT 1 FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id AND order_id=NEW.order_id AND work_revision=NEW.work_revision AND retired_at IS NULL) THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_export_work()FROM PUBLIC;
CREATE TRIGGER guard_order_export_work BEFORE INSERT ON public.order_export_works FOR EACH ROW EXECUTE FUNCTION public.guard_order_export_work();
