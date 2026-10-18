-- 173 · Destajo: la urgencia de la participación sale del trabajo de la UP (R-131, CA-131).
-- En órdenes de captura (orders.capture_schema='captura-v1') la instantánea priority es 'urgente' solo si la versión
-- vigente del trabajo de la UP está marcada urgente; en las demás órdenes sigue siendo order_admin.priority.
-- Misma función y trigger de 025: solo cambia de dónde sale la prioridad.
CREATE OR REPLACE FUNCTION public.destajo_materializar() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE p jsonb:=NEW.data->'participacion'; u record; pid uuid:=gen_random_uuid(); visita integer; prioridad text; cantidad numeric; colabs jsonb;
BEGIN
 BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NEW.from_node IS NULL OR NEW.from_station_id IS NULL THEN
   RAISE EXCEPTION 'participación sin forma de objeto o salida sin nodo de origen';
  END IF;
  SELECT pu.order_id,pu.work_id,pu.line_id,pu.route_id,pu.route_version INTO STRICT u
   FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.id=NEW.unit_id;
  SELECT CASE WHEN o.capture_schema='captura-v1' THEN
               CASE WHEN (SELECT wv.urgent FROM public.works w
                           JOIN public.work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
                          WHERE w.laboratory_id=NEW.laboratory_id AND w.id=u.work_id) IS TRUE THEN 'urgente' ELSE 'normal' END
              ELSE oa.priority END INTO STRICT prioridad
   FROM public.orders o JOIN public.order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
   WHERE o.laboratory_id=NEW.laboratory_id AND o.id=u.order_id;
  SELECT wv.quantity INTO STRICT cantidad FROM public.works w
   JOIN public.work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   WHERE w.laboratory_id=NEW.laboratory_id AND w.id=u.work_id;
  SELECT count(*)+1 INTO visita FROM public.production_unit_events e
   WHERE e.laboratory_id=NEW.laboratory_id AND e.unit_id=NEW.unit_id AND e.type='salida' AND e.from_node=NEW.from_node AND e.seq<NEW.seq;
  IF jsonb_typeof(coalesce(p->'colaboradores','[]'::jsonb))<>'array' THEN RAISE EXCEPTION 'colaboradores no es una lista'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',x->>'staff_id','percent',x->>'porcentaje') ORDER BY ord),'[]'::jsonb) INTO colabs
   FROM jsonb_array_elements(coalesce(p->'colaboradores','[]'::jsonb)) WITH ORDINALITY AS t(x,ord);
  INSERT INTO public.piecework_participations(laboratory_id,id,unit_id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,
   source_event_id,visit_number,work_at,priority,origin)
  VALUES(NEW.laboratory_id,pid,NEW.unit_id,u.order_id,u.work_id,u.line_id,u.route_id,u.route_version,NEW.from_node,NEW.from_station_id,
   NEW.id,visita,NEW.at,prioridad,'tablero');
  INSERT INTO public.piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,collaborators,complexity,
   evidence_declared,completeness,units,work_minutes,source,actor_id,operation_id)
  VALUES(NEW.laboratory_id,pid,1,(p->>'responsable_staff_id')::uuid,colabs,p->>'complejidad',coalesce((p->>'evidencia')::boolean,false),
   coalesce(p->>'completitud','completa'),cantidad,(p->>'tiempo_min')::integer,'tablero',NEW.actor_id,NEW.operation_id);
 EXCEPTION WHEN others THEN
  INSERT INTO public.piecework_quarantine(laboratory_id,event_id,unit_id,error,payload)
  VALUES(NEW.laboratory_id,NEW.id,NEW.unit_id,left(coalesce(nullif(btrim(SQLERRM),''),'error sin mensaje'),500),coalesce(p,'null'::jsonb));
  INSERT INTO public.notifications(laboratory_id,id,kind,severity,module,title,body,entity,entity_id,audience_permission)
  SELECT NEW.laboratory_id,gen_random_uuid(),'destajo.cuarentena','advertencia','destajo','Participación del tablero no registrada',
   left('La salida de la unidad se registró, pero su participación quedó en cuarentena: '||coalesce(SQLERRM,''),2000),'unidad',NEW.unit_id,'destajo.registrar'
   WHERE NOT EXISTS(SELECT 1 FROM public.notification_rules r WHERE r.laboratory_id=NEW.laboratory_id AND r.kind='destajo.cuarentena' AND NOT r.panel);
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.destajo_materializar() FROM PUBLIC;
