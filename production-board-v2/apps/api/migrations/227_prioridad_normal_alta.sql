-- 227 · La prioridad de una orden es «normal» o «alta» (David, 2026-11-18): «urgente» desaparece como prioridad.
-- La urgencia de un TRABAJO de Captura (works.urgent, recargo, urgencia por cliente) es otro concepto y no cambia:
-- solo que, donde se traducía a prioridad 'urgente' para producción y destajo, ahora se traduce a 'alta'.
--  · order_admin (mutable): 'urgente' pasa a 'alta' y el CHECK admite solo ('normal','alta').
--  · order_reviews y piecework_participations (inmutables, con triggers de solo-agregar) conservan 'urgente' en su histórico
--    y su CHECK no se toca: la instantánea de destajo ya pagada o revisada no se reescribe.
--  · destajo_materializar (180) produce 'alta' en lugar de 'urgente' para un trabajo urgente.
-- Sin datos de ejemplo: el UPDATE solo normaliza lo que ya exista.

-- 1. order_admin. Los guardas de transición (revisión +1, orden cancelada o entregada, solicitudes abiertas, etc.) protegen las
--    escrituras de la API; esta normalización de un valor retirado no es una transición, así que se apagan solo durante el UPDATE.
ALTER TABLE public.order_admin
 DISABLE TRIGGER guard_order_admin,
 DISABLE TRIGGER capture_pending_clinic_admin,
 DISABLE TRIGGER capture_guard_open_change_request,
 DISABLE TRIGGER capture_legacy_quote_approval,
 DISABLE TRIGGER capture_guard_quote_admin;
UPDATE public.order_admin SET priority='alta' WHERE priority='urgente';
-- Los disparadores diferidos (check_capture_cycle) corren ahora: ALTER TABLE no admite eventos pendientes.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.order_admin
 ENABLE TRIGGER guard_order_admin,
 ENABLE TRIGGER capture_pending_clinic_admin,
 ENABLE TRIGGER capture_guard_open_change_request,
 ENABLE TRIGGER capture_legacy_quote_approval,
 ENABLE TRIGGER capture_guard_quote_admin;
ALTER TABLE public.order_admin DROP CONSTRAINT order_admin_priority_check;
ALTER TABLE public.order_admin ADD CONSTRAINT order_admin_priority_check CHECK(priority IN ('normal','alta'));

-- 2. Destajo: misma función y trigger de 025/180; solo cambia 'urgente' por 'alta' en la prioridad derivada del trabajo urgente.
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
                          WHERE w.laboratory_id=NEW.laboratory_id AND w.id=u.work_id) IS TRUE THEN 'alta' ELSE 'normal' END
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
