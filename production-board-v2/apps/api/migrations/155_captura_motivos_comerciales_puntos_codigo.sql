-- R-220: 500-character commercial reasons count code points after JS-equivalent edge trim.
DO $$
DECLARE item record; old_name text; matches integer;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('capture_color_guide_versions','reason'),
  ('capture_urgency_changes','reason')
 ) AS fields(table_name,column_name) LOOP
  SELECT count(*),min(c.conname::text) INTO matches,old_name FROM pg_constraint c
  WHERE c.conrelid=format('public.%I',item.table_name)::regclass AND c.contype='c'
   AND pg_get_constraintdef(c.oid) LIKE '%length%'
   AND pg_get_constraintdef(c.oid) LIKE '%'||item.column_name||'%';
  IF matches<>1 THEN RAISE EXCEPTION 'Expected one legacy reason CHECK for %, found %',item.table_name,matches;END IF;
  EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I',item.table_name,old_name);
 END LOOP;
END $$;
ALTER TABLE public.capture_color_guide_versions ADD CONSTRAINT capture_color_guide_reason_length
 CHECK(char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
ALTER TABLE public.capture_urgency_changes ADD CONSTRAINT capture_urgency_reason_length
 CHECK(char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

CREATE OR REPLACE FUNCTION public.capture_guardar_comercial(lab uuid,actor uuid,operation uuid,ord uuid,expected bigint,
 linekey uuid,kind text,pkey text,ident jsonb,d jsonb,adj jsonb) RETURNS bigint
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current_rev bigint;next_rev bigint;x jsonb;motif text;
BEGIN
 PERFORM public.capture_require_commercial(lab,actor,operation,'guardarComercialCaptura',ord);
 IF d IS NOT NULL THEN
  IF jsonb_typeof(d)<>'object' OR ((d->>'pct') IS NULL)=((d->>'monto') IS NULL)
   OR (d->>'pct' IS NOT NULL AND (d->>'pct'!~'^(0|[1-9][0-9]?|100)(\.[0-9]{1,4})?$'))
   OR (d->>'monto' IS NOT NULL AND (d->>'monto'!~'^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$'))
   OR coalesce(char_length(btrim(d->>'motivo',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')),0) NOT BETWEEN 1 AND 500
  THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
  IF d->>'pct' IS NOT NULL AND (d->>'pct')::numeric>100 THEN
   RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
  SELECT label INTO motif FROM public.capture_system_reasons r WHERE r.kind='descuento' AND r.code=d->>'motivo_codigo';
  IF motif IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='MOTIVO_INVALIDO',MESSAGE='MOTIVO_INVALIDO';END IF;
 END IF;
 IF adj IS NULL OR jsonb_typeof(adj)<>'array' THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(adj) LOOP
  IF jsonb_typeof(x)<>'object' OR coalesce(x->>'signo','') NOT IN('mas','menos')
   OR coalesce(x->>'monto','')!~'^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$'
   OR coalesce(char_length(btrim(x->>'motivo',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')),0) NOT BETWEEN 1 AND 500 THEN
   RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
 END LOOP;
 SELECT revision INTO current_rev FROM public.capture_commercial_state WHERE laboratory_id=lab AND order_id=ord FOR UPDATE;
 current_rev:=coalesce(current_rev,0);
 IF current_rev<>expected THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO',MESSAGE='REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.works w JOIN public.work_lines l
  ON(l.laboratory_id,l.work_id,l.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=lab AND w.order_id=ord AND w.retired_at IS NULL AND l.line_key=linekey
  AND ((kind='concepto' AND (ident->>'concepto_id')::uuid=l.catalog_item_id)
    OR(kind='material' AND (ident->>'concepto_id')::uuid=l.material_item_id)))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='LINEA_INEXISTENTE',MESSAGE='LINEA_INEXISTENTE';END IF;
 next_rev:=current_rev+1;
 INSERT INTO public.capture_commercial_versions(laboratory_id,order_id,revision,work_line_key,line_kind,price_key,identity,discount,adjustments,actor_id,operation_id)
 VALUES(lab,ord,next_rev,linekey,kind,pkey,ident,d,adj,actor,operation);
 INSERT INTO public.capture_commercial_state(laboratory_id,order_id,revision) VALUES(lab,ord,next_rev)
 ON CONFLICT(laboratory_id,order_id) DO UPDATE SET revision=excluded.revision;
 RETURN next_rev;
END $$;
CREATE OR REPLACE FUNCTION public.capture_guardar_urgencia(lab uuid,actor uuid,operation uuid,ord uuid,work uuid,expected bigint,pct numeric,why text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.work_admin%ROWTYPE;newrev bigint;
BEGIN
 PERFORM public.capture_require_commercial(lab,actor,operation,'guardarUrgenciaCaptura',ord);
 IF pct IS NULL OR pct<0 OR pct>100 OR pct<>round(pct,2) OR why IS NULL OR char_length(btrim(why,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='DATOS_INVALIDOS',MESSAGE='DATOS_INVALIDOS';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.works w JOIN public.work_versions v
  ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=lab AND w.order_id=ord AND w.id=work AND w.retired_at IS NULL AND v.urgent IS TRUE)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='URGENCIA_NO_MARCADA',MESSAGE='URGENCIA_NO_MARCADA';END IF;
 SELECT * INTO a FROM public.work_admin WHERE laboratory_id=lab AND work_id=work FOR UPDATE;
 IF coalesce(a.revision,0)<>expected THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO',MESSAGE='REVISION_CAMBIO';END IF;
 IF a.work_id IS NULL THEN
  INSERT INTO public.work_admin(laboratory_id,work_id,order_id,urgency_pct,urgency_set_by,urgency_set_at)
  VALUES(lab,work,ord,pct,actor,clock_timestamp()) RETURNING revision INTO newrev;
 ELSE
  UPDATE public.work_admin SET urgency_pct=pct,urgency_set_by=actor,urgency_set_at=clock_timestamp(),revision=revision+1
  WHERE laboratory_id=lab AND work_id=work RETURNING revision INTO newrev;
 END IF;
 INSERT INTO public.capture_urgency_changes(laboratory_id,id,order_id,work_id,previous_pct,new_pct,reason,actor_id,operation_id)
 VALUES(lab,gen_random_uuid(),ord,work,a.urgency_pct,pct,btrim(why,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),actor,operation);
 RETURN newrev;
END $$;
