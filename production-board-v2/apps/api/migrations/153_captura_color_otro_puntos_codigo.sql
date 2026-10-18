-- R-220: color Otro counts Unicode code points after the same edge trim as JS.
CREATE OR REPLACE FUNCTION public.capture_work_colors_closed()RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ DECLARE k text;v jsonb;g uuid;r bigint;BEGIN
 IF NEW.details_schema_version<>'captura-colores-v1' THEN RETURN NEW;END IF;
 IF jsonb_typeof(NEW.details)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.details)key WHERE key<>'colors')THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DETALLE_CLINICO_INVALIDO',MESSAGE='DETALLE_CLINICO_INVALIDO';END IF;
 IF NOT(NEW.details?'colors')THEN RETURN NEW;END IF;
 IF jsonb_typeof(NEW.details->'colors')<>'object' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 FOR k,v IN SELECT * FROM jsonb_each(NEW.details->'colors')LOOP
 IF k NOT IN('work','substrate','gum') OR jsonb_typeof(v)<>'object' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 IF v?'other' THEN
  IF jsonb_typeof(v->'other')<>'string' OR EXISTS(SELECT 1 FROM jsonb_object_keys(v)key WHERE key<>'other') OR char_length(btrim(v->>'other',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(v)key WHERE key NOT IN('guide','guide_revision','tone'))OR jsonb_typeof(v->'guide')IS DISTINCT FROM'string'OR jsonb_typeof(v->'guide_revision')IS DISTINCT FROM'string'OR jsonb_typeof(v->'tone')IS DISTINCT FROM'string'OR(v->>'guide_revision')!~'^[1-9][0-9]*$'THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
  BEGIN g:=(v->>'guide')::uuid;r:=(v->>'guide_revision')::bigint;EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END;
  IF NOT EXISTS(SELECT 1 FROM public.capture_color_tones WHERE(laboratory_id,guide_id,guide_revision,code)=(NEW.laboratory_id,g,r,v->>'tone'))THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COLOR_INVALIDO',MESSAGE='COLOR_INVALIDO';END IF;
 END IF;END LOOP;RETURN NEW;END $$;
