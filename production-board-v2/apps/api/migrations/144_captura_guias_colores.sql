-- R47/R58: authoritative configured guides and tones. No seeds, clinical defaults or rewritten history.
INSERT INTO public.commands(name)VALUES('guardarGuiaColorCaptura');
CREATE TABLE public.capture_color_guides(laboratory_id uuid NOT NULL,id uuid NOT NULL,current_revision bigint NOT NULL CHECK(current_revision>0),PRIMARY KEY(laboratory_id,id),FOREIGN KEY(laboratory_id)REFERENCES public.laboratory_context(id));
CREATE TABLE public.capture_color_guide_versions(laboratory_id uuid NOT NULL,guide_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 160),active boolean NOT NULL,actor_id uuid NOT NULL,operation_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason))+length(regexp_replace(btrim(reason),U&'[^\+010000-\+10FFFF]','','g')) BETWEEN 1 AND 500),at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(laboratory_id,guide_id,revision),FOREIGN KEY(laboratory_id,guide_id)REFERENCES public.capture_color_guides(laboratory_id,id) DEFERRABLE INITIALLY DEFERRED,FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id));
ALTER TABLE public.capture_color_guides ADD FOREIGN KEY(laboratory_id,id,current_revision)REFERENCES public.capture_color_guide_versions(laboratory_id,guide_id,revision) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE public.capture_color_tones(laboratory_id uuid NOT NULL,guide_id uuid NOT NULL,guide_revision bigint NOT NULL,code text NOT NULL CHECK(code~'^[a-z0-9][a-z0-9_.-]{0,39}$'),label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 100),ordinal integer NOT NULL CHECK(ordinal>=0),PRIMARY KEY(laboratory_id,guide_id,guide_revision,code),FOREIGN KEY(laboratory_id,guide_id,guide_revision)REFERENCES public.capture_color_guide_versions(laboratory_id,guide_id,revision));
CREATE TRIGGER capture_color_version_immutable BEFORE UPDATE OR DELETE ON public.capture_color_guide_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER capture_color_tone_immutable BEFORE UPDATE OR DELETE ON public.capture_color_tones FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_color_guide_authority()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'guardarGuiaColorCaptura','catalogo.gestionar');RETURN NEW;END $$;
CREATE TRIGGER capture_color_guide_authority BEFORE INSERT ON public.capture_color_guide_versions FOR EACH ROW EXECUTE FUNCTION public.capture_color_guide_authority();
CREATE FUNCTION public.capture_color_guide_complete()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN IF NEW.active AND NOT EXISTS(SELECT 1 FROM public.capture_color_tones WHERE(laboratory_id,guide_id,guide_revision)=(NEW.laboratory_id,NEW.guide_id,NEW.revision))THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='GUIA_SIN_TONOS',MESSAGE='GUIA_SIN_TONOS';END IF;RETURN NEW;END $$;
CREATE CONSTRAINT TRIGGER capture_color_guide_complete AFTER INSERT ON public.capture_color_guide_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_color_guide_complete();

CREATE FUNCTION public.capture_color_head_bound()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ DECLARE v public.capture_color_guide_versions%ROWTYPE;BEGIN
 IF TG_OP='UPDATE' AND (NEW.laboratory_id<>OLD.laboratory_id OR NEW.id<>OLD.id OR NEW.current_revision<>OLD.current_revision+1) OR TG_OP='INSERT' AND NEW.current_revision<>1 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO',MESSAGE='REVISION_CAMBIO';END IF;
 SELECT * INTO v FROM public.capture_color_guide_versions WHERE(laboratory_id,guide_id,revision)=(NEW.laboratory_id,NEW.id,NEW.current_revision);IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='GUIA_INVALIDA',MESSAGE='GUIA_INVALIDA';END IF;
 PERFORM public.require_command_authority(v.laboratory_id,v.actor_id,v.operation_id,'guardarGuiaColorCaptura','catalogo.gestionar');RETURN NEW;END $$;
CREATE TRIGGER capture_color_head_bound BEFORE INSERT OR UPDATE ON public.capture_color_guides FOR EACH ROW EXECUTE FUNCTION public.capture_color_head_bound();

CREATE FUNCTION public.capture_color_tone_authority()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ DECLARE v public.capture_color_guide_versions%ROWTYPE;BEGIN SELECT * INTO v FROM public.capture_color_guide_versions WHERE(laboratory_id,guide_id,revision)=(NEW.laboratory_id,NEW.guide_id,NEW.guide_revision);IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='GUIA_INVALIDA',MESSAGE='GUIA_INVALIDA';END IF;PERFORM public.require_command_authority(v.laboratory_id,v.actor_id,v.operation_id,'guardarGuiaColorCaptura','catalogo.gestionar');RETURN NEW;END $$;
CREATE TRIGGER capture_color_tone_authority BEFORE INSERT ON public.capture_color_tones FOR EACH ROW EXECUTE FUNCTION public.capture_color_tone_authority();
CREATE FUNCTION public.capture_work_colors_closed()RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ DECLARE k text;v jsonb;g uuid;r bigint;BEGIN
 IF NEW.details_schema_version<>'captura-colores-v1' THEN RETURN NEW;END IF;
 IF jsonb_typeof(NEW.details)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.details)key WHERE key<>'colors')THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DETALLE_CLINICO_INVALIDO',MESSAGE='DETALLE_CLINICO_INVALIDO';END IF;
 IF NOT(NEW.details?'colors')THEN RETURN NEW;END IF;
 IF jsonb_typeof(NEW.details->'colors')<>'object' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 FOR k,v IN SELECT * FROM jsonb_each(NEW.details->'colors')LOOP
 IF k NOT IN('work','substrate','gum') OR jsonb_typeof(v)<>'object' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 IF v?'other' THEN
  IF jsonb_typeof(v->'other')<>'string' OR EXISTS(SELECT 1 FROM jsonb_object_keys(v)key WHERE key<>'other')OR(length(btrim(v->>'other'))+length(regexp_replace(btrim(v->>'other'),U&'[^\+010000-\+10FFFF]','','g'))) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(v)key WHERE key NOT IN('guide','guide_revision','tone'))OR jsonb_typeof(v->'guide')IS DISTINCT FROM'string'OR jsonb_typeof(v->'guide_revision')IS DISTINCT FROM'string'OR jsonb_typeof(v->'tone')IS DISTINCT FROM'string'OR(v->>'guide_revision')!~'^[1-9][0-9]*$'THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
  BEGIN g:=(v->>'guide')::uuid;r:=(v->>'guide_revision')::bigint;EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END;
  IF NOT EXISTS(SELECT 1 FROM public.capture_color_tones WHERE(laboratory_id,guide_id,guide_revision,code)=(NEW.laboratory_id,g,r,v->>'tone'))THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 END IF;END LOOP;RETURN NEW;END $$;
CREATE TRIGGER capture_work_colors_closed BEFORE INSERT ON public.work_versions FOR EACH ROW EXECUTE FUNCTION public.capture_work_colors_closed();

REVOKE ALL ON FUNCTION public.capture_color_guide_authority(),public.capture_color_guide_complete(),public.capture_color_head_bound(),public.capture_color_tone_authority(),public.capture_work_colors_closed() FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON public.capture_color_guides TO innovatech_api;
GRANT SELECT,INSERT ON public.capture_color_guide_versions,public.capture_color_tones TO innovatech_api;
