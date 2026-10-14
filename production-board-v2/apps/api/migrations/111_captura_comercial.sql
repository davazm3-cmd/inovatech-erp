-- R236 / DEC-CAP83: lista cerrada del sistema, nunca configurable por laboratorio.
CREATE TABLE public.capture_system_reasons(kind text NOT NULL CHECK(kind IN('descuento','fecha_compromiso')),code text NOT NULL,label text NOT NULL,PRIMARY KEY(kind,code));
INSERT INTO public.capture_system_reasons(kind,code,label)VALUES('descuento','otro','Otro'),('fecha_compromiso','otro','Otro'),('fecha_compromiso','urgencia','Urgencia');
CREATE TRIGGER immutable_capture_reason BEFORE UPDATE OR DELETE ON public.capture_system_reasons FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
GRANT SELECT ON public.capture_system_reasons TO innovatech_api;
-- Ajustes comerciales internos. Ningún precio manual, motivo ni descuento de fábrica.
CREATE TABLE public.capture_commercial_state(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 PRIMARY KEY(laboratory_id,order_id),FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id)
);
CREATE TABLE public.capture_commercial_versions(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,revision bigint NOT NULL,
 work_line_key uuid NOT NULL,line_kind text NOT NULL CHECK(line_kind IN('concepto','material')),
 price_key text NOT NULL CHECK(price_key~'^[a-z0-9][a-z0-9_.-]{0,79}$'),
 identity jsonb NOT NULL CHECK(jsonb_typeof(identity)='object'),discount jsonb,adjustments jsonb NOT NULL,
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,revision),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK(discount IS NULL OR jsonb_typeof(discount)='object'),CHECK(jsonb_typeof(adjustments)='array')
);
CREATE INDEX capture_commercial_line_history ON public.capture_commercial_versions
 (laboratory_id,order_id,work_line_key,line_kind,price_key,revision DESC);
CREATE TRIGGER immutable_capture_commercial_version BEFORE UPDATE OR DELETE ON public.capture_commercial_versions
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.capture_urgency_changes(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,
 previous_pct numeric(5,2),new_pct numeric(5,2) NOT NULL CHECK(new_pct BETWEEN 0 AND 100),
 reason text NOT NULL CHECK((char_length(btrim(reason))+char_length(regexp_replace(btrim(reason),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_capture_urgency_change BEFORE UPDATE OR DELETE ON public.capture_urgency_changes
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
INSERT INTO public.commands(name) VALUES('guardarComercialCaptura'),('guardarUrgenciaCaptura');
CREATE FUNCTION public.capture_require_commercial(lab uuid,actor uuid,operation uuid,command text,ord uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.order_admin%ROWTYPE;o public.orders%ROWTYPE;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,command,'ordenes.revisar');
 BEGIN
  PERFORM public.require_command_authority(lab,actor,operation,command,'ordenes.economia');
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'NO_AUTORIZADO:%' THEN RAISE;END IF;
  PERFORM public.require_command_authority(lab,actor,operation,command,'finanzas.leer');
 END;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=lab AND id=ord FOR UPDATE;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=lab AND order_id=ord FOR UPDATE;
 IF o.id IS NULL OR o.capture_schema<>'captura-v1' OR
  (a.review_status='borrador' AND a.published_at IS NULL AND o.captured_by<>actor) OR a.discarded_at IS NOT NULL
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_ENCONTRADO',MESSAGE='NO_ENCONTRADO';END IF;
 IF a.frozen_at IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='PRECIO_CONGELADO',MESSAGE='PRECIO_CONGELADO';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORDEN_CERRADA',MESSAGE='ORDEN_CERRADA';END IF;
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM LIKE 'NO_AUTORIZADO:%' THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';
 END IF;
 RAISE;
END $$;
REVOKE ALL ON FUNCTION public.capture_require_commercial(uuid,uuid,uuid,text,uuid) FROM PUBLIC;
CREATE FUNCTION public.capture_guardar_comercial(lab uuid,actor uuid,operation uuid,ord uuid,expected bigint,
 linekey uuid,kind text,pkey text,ident jsonb,d jsonb,adj jsonb) RETURNS bigint
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current_rev bigint;next_rev bigint;x jsonb;motif text;
BEGIN
 PERFORM public.capture_require_commercial(lab,actor,operation,'guardarComercialCaptura',ord);
 IF d IS NOT NULL THEN
  IF jsonb_typeof(d)<>'object' OR ((d->>'pct') IS NULL)=((d->>'monto') IS NULL)
   OR (d->>'pct' IS NOT NULL AND (d->>'pct'!~'^(0|[1-9][0-9]?|100)(\.[0-9]{1,4})?$'))
   OR (d->>'monto' IS NOT NULL AND (d->>'monto'!~'^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$'))
   OR coalesce((char_length(d->>'motivo')+char_length(regexp_replace(d->>'motivo',U&'[^\+010000-\+10FFFF]','','g'))),0) NOT BETWEEN 1 AND 500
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
   OR coalesce((char_length(btrim(x->>'motivo'))+char_length(regexp_replace(btrim(x->>'motivo'),U&'[^\+010000-\+10FFFF]','','g'))),0) NOT BETWEEN 1 AND 500 THEN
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
REVOKE ALL ON FUNCTION public.capture_guardar_comercial(uuid,uuid,uuid,uuid,bigint,uuid,text,text,jsonb,jsonb,jsonb) FROM PUBLIC;
GRANT SELECT ON public.capture_commercial_state,public.capture_commercial_versions,public.capture_urgency_changes TO innovatech_api;
GRANT EXECUTE ON FUNCTION public.capture_guardar_comercial(uuid,uuid,uuid,uuid,bigint,uuid,text,text,jsonb,jsonb,jsonb) TO innovatech_api;
CREATE FUNCTION public.capture_guardar_urgencia(lab uuid,actor uuid,operation uuid,ord uuid,work uuid,expected bigint,pct numeric,why text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.work_admin%ROWTYPE;newrev bigint;
BEGIN
 PERFORM public.capture_require_commercial(lab,actor,operation,'guardarUrgenciaCaptura',ord);
 IF pct IS NULL OR pct<0 OR pct>100 OR pct<>round(pct,2) OR why IS NULL OR (char_length(btrim(why))+char_length(regexp_replace(btrim(why),U&'[^\+010000-\+10FFFF]','','g'))) NOT BETWEEN 1 AND 500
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
 VALUES(lab,gen_random_uuid(),ord,work,a.urgency_pct,pct,btrim(why),actor,operation);
 RETURN newrev;
END $$;
REVOKE ALL ON FUNCTION public.capture_guardar_urgencia(uuid,uuid,uuid,uuid,uuid,bigint,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_guardar_urgencia(uuid,uuid,uuid,uuid,uuid,bigint,numeric,text) TO innovatech_api;

ALTER TABLE public.order_quotes ADD commercial_revision bigint CHECK(commercial_revision>=0);
CREATE OR REPLACE FUNCTION public.captura_cotizacion_vigente(lab uuid,item uuid,rev bigint) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_quotes q JOIN public.orders o
  ON(o.laboratory_id,o.id)=(q.laboratory_id,q.order_id)
  JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE q.laboratory_id=lab AND q.order_id=item AND q.quote_revision=rev
   AND(q.kind='legado' OR coalesce(q.commercial_revision,0)=coalesce((SELECT s.revision FROM public.capture_commercial_state s WHERE s.laboratory_id=lab AND s.order_id=item),0))
   AND q.priced_customer_id IS NOT DISTINCT FROM o.customer_id AND q.priced_dentist_id=h.requesting_dentist_id
   AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_quote_works qw
    ON(qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=(w.laboratory_id,w.order_id,w.id,rev)
    LEFT JOIN public.work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
    JOIN public.work_versions wv ON(wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=lab AND w.order_id=item AND w.retired_at IS NULL
     AND(qw.work_id IS NULL OR qw.work_revision<>w.work_revision OR qw.urgency_pct IS DISTINCT FROM wa.urgency_pct
       OR qw.urgency_requested IS DISTINCT FROM wv.urgent))
   AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w
    ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
    WHERE qw.laboratory_id=lab AND qw.order_id=item AND qw.quote_revision=rev AND(w.id IS NULL OR w.retired_at IS NOT NULL)))
$$;
