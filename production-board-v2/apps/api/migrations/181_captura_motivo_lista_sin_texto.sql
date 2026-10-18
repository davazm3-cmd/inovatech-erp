-- S30-T5 · R-236: el texto del motivo de la lista del sistema es opcional (hasta 500); solo «Otro» lo exige.
-- Redefine las dos funciones que hoy exigían 1 a 500 siempre (fecha compromiso: 169; descuento por línea: 148).
CREATE OR REPLACE FUNCTION public.capture_change_commitment(actor uuid,operation uuid,context_id uuid,target_order uuid,target_work uuid,new_date date,reason_code text,reason_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_variable
DECLARE lab uuid:=public.single_laboratory(); ord public.order_admin; old_date date; label text; permission text;
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='ordenes.gestionar' AND g.scope='laboratorio')
  OR EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON(rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
   WHERE ur.laboratory_id=lab AND ur.user_id=actor AND rp.permission='ordenes.gestionar' AND rp.scope='laboratorio')
  THEN 'ordenes.gestionar' ELSE 'ordenes.revisar' END INTO permission;
 PERFORM public.require_command_authority(lab,actor,operation,'ajustarAdministracionCaptura',permission);
 IF NOT EXISTS(SELECT 1 FROM public.order_contexts ctx JOIN public.orders o ON o.laboratory_id=ctx.laboratory_id AND o.id=target_order
   JOIN public.order_context_grants gr ON(gr.laboratory_id,gr.context_id)=(ctx.laboratory_id,ctx.id) AND gr.permission='orders.read'
   WHERE ctx.laboratory_id=lab AND ctx.id=context_id AND ctx.user_id=actor AND ctx.active AND ctx.kind='lab_staff'
   AND (ctx.customer_id=o.customer_id OR ctx.capture_duty='reception' AND ctx.customer_id IS NULL)) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT * INTO ord FROM public.order_admin WHERE laboratory_id=lab AND order_id=target_order FOR UPDATE;
 IF ord.approved_at IS NULL OR ord.review_status<>'revisada_conforme' OR ord.cancelled_at IS NOT NULL OR ord.delivered_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM public.order_terminations t WHERE t.laboratory_id=lab AND t.order_id=target_order) THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
 SELECT wa.committed_due_date INTO old_date FROM public.work_admin wa JOIN public.works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=lab AND wa.order_id=target_order AND wa.work_id=target_work AND w.retired_at IS NULL FOR UPDATE OF wa;
 IF NOT FOUND THEN RAISE EXCEPTION 'TRABAJO_AJENO';END IF;
 IF old_date=new_date THEN RAISE EXCEPTION 'SIN_CAMBIOS';END IF;
 SELECT r.label INTO label FROM public.capture_system_reasons r WHERE r.kind='fecha_compromiso' AND r.code=reason_code;
 IF label IS NULL OR coalesce(length(btrim(reason_text)),0)>500
  OR(reason_code='otro' AND coalesce(length(btrim(reason_text)),0)=0) THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO';END IF;
 UPDATE public.work_admin SET committed_due_date=new_date,revision=revision+1 WHERE laboratory_id=lab AND work_id=target_work;
 INSERT INTO public.work_commitment_changes(laboratory_id,id,order_id,work_id,previous_date,new_date,proposed_date,reason_code,reason_label,reason,actor_id,operation_id)
  SELECT lab,gen_random_uuid(),target_order,target_work,old_date,new_date,wa.proposed_due_date,reason_code,label,nullif(btrim(reason_text),''),actor,operation
  FROM public.work_admin wa WHERE wa.laboratory_id=lab AND wa.work_id=target_work;
 UPDATE public.order_admin SET committed_due_date=(SELECT max(wa.committed_due_date) FROM public.work_admin wa JOIN public.works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=lab AND wa.order_id=target_order AND w.retired_at IS NULL),revision=revision+1
  WHERE laboratory_id=lab AND order_id=target_order;
END $$;
REVOKE ALL ON FUNCTION public.capture_change_commitment(uuid,uuid,uuid,uuid,uuid,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_change_commitment(uuid,uuid,uuid,uuid,uuid,date,text,text) TO innovatech_api;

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
   OR (CASE WHEN d->>'motivo_codigo' IS NOT DISTINCT FROM 'otro' THEN coalesce(char_length(btrim(d->>'motivo',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')),0) NOT BETWEEN 1 AND 500
        ELSE coalesce(char_length(btrim(d->>'motivo',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')),0)>500 END)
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
REVOKE ALL ON FUNCTION public.capture_guardar_comercial(uuid,uuid,uuid,uuid,bigint,uuid,text,text,jsonb,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_guardar_comercial(uuid,uuid,uuid,uuid,bigint,uuid,text,text,jsonb,jsonb,jsonb) TO innovatech_api;

-- R-130 (DEC-CAP-93): al quitar la marca de urgencia de un trabajo, el % fijado se vacía en la misma operación.
-- El API solo lee work_admin; esta función es el único camino y solo vacía el % de un trabajo cuya versión vigente no es urgente.
CREATE FUNCTION public.capture_vaciar_urgencia_trabajo(lab uuid,actor uuid,operation uuid,ord uuid,work uuid) RETURNS numeric
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.work_admin%ROWTYPE;
BEGIN
 IF lab IS DISTINCT FROM public.single_laboratory() OR NOT EXISTS(SELECT 1 FROM public.operations o
  WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF EXISTS(SELECT 1 FROM public.works w JOIN public.work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=lab AND w.order_id=ord AND w.id=work AND v.urgent IS TRUE) OR NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=lab AND w.order_id=ord AND w.id=work)
 THEN RAISE EXCEPTION 'TRABAJO_AJENO';END IF;
 SELECT * INTO a FROM public.work_admin WHERE laboratory_id=lab AND work_id=work FOR UPDATE;
 IF a.work_id IS NULL OR a.urgency_pct IS NULL THEN RETURN NULL;END IF;
 UPDATE public.work_admin SET urgency_pct=NULL,urgency_set_by=NULL,urgency_set_at=NULL,revision=revision+1 WHERE laboratory_id=lab AND work_id=work;
 RETURN a.urgency_pct;
END $$;
REVOKE ALL ON FUNCTION public.capture_vaciar_urgencia_trabajo(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_vaciar_urgencia_trabajo(uuid,uuid,uuid,uuid,uuid) TO innovatech_api;
