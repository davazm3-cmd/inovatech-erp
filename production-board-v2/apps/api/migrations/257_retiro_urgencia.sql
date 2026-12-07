-- 257 · Retiro de la urgencia (David, 2026-12-06: «quita la urgencia por completo»). Sustituye N1, C5 en lo que toca al
-- recargo, CAP-10 y DP2 (DECISIONES-RESPUESTAS-LABORATORIO-20261109): ya no hay marca «Urgente» por trabajo, ni urgencia
-- habilitada por cliente, ni porcentaje ni recargo de urgencia en la cotización. La prioridad de la orden (Normal/Alta,
-- order_admin.priority) se queda y es la única que ordena producción y destajo.
-- Se borran de la base, como en la 231: las FK, CHECK e índices que tocan las columnas retiradas caen con ellas.
-- Se conservan, porque son historia inmutable de otros registros: el valor 'urgente' de priority en order_reviews y
-- piecework_participations (precedente 227), el tipo de evento 'urgencia_fijada' en la historia de la orden y el motivo
-- «Urgencia» de la fecha compromiso (catálogo confirmado por el laboratorio en la 198; no es la marca de urgencia).

-- Funciones y disparadores que solo existían para la urgencia.
DROP TRIGGER guard_capture_portal_urgency_witness ON public.order_quote_works;
DROP FUNCTION public.guard_capture_portal_urgency_witness();
DROP FUNCTION public.capture_guardar_urgencia(uuid,uuid,uuid,uuid,uuid,bigint,numeric,text);
DROP FUNCTION public.capture_vaciar_urgencia_trabajo(uuid,uuid,uuid,uuid,uuid);

-- Funciones que la mencionaban: se recrean sin ella, con la misma firma y seguridad; search_path=pg_catalog,public,pg_temp (cuerpos calificados).
CREATE OR REPLACE FUNCTION public.captura_contenido_trabajo_cotizable(lab uuid, work uuid, rev bigint)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $function$
 SELECT jsonb_build_object('catalog_item_id',v.catalog_item_id::text,'catalog_item_version',v.catalog_item_version::text,
  'lines',(SELECT jsonb_agg(jsonb_build_object(
   'line_key',l.line_key::text,'catalog_item_id',l.catalog_item_id::text,'catalog_item_version',l.catalog_item_version::text,
   'material_item_id',l.material_item_id::text,'material_item_version',l.material_item_version::text,
   'arch',l.arch,'cell_extension',l.cell_extension,'cell_from_pieces',l.cell_from_pieces,'quantity',trunc(l.quantity)::text,
   'teeth',coalesce((SELECT jsonb_agg(jsonb_build_object('tooth',t.tooth,'role',t.role) ORDER BY t.tooth,t.role NULLS FIRST)
    FROM public.work_line_teeth t WHERE(t.laboratory_id,t.work_id,t.work_revision,t.line_no)=(l.laboratory_id,l.work_id,l.work_revision,l.line_no)),'[]'::jsonb)) ORDER BY l.line_key)
   FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision)=(v.laboratory_id,v.work_id,v.work_revision)))
 FROM public.work_versions v WHERE(v.laboratory_id,v.work_id,v.work_revision)=(lab,work,rev)
 AND EXISTS(SELECT 1 FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision)=(lab,work,rev))
$function$;

CREATE OR REPLACE FUNCTION public.captura_cotizacion_vigente(lab uuid, item uuid, rev bigint)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $function$
 SELECT public.capture_frozen_retirement_quote_valid(lab,item,rev) OR EXISTS(SELECT 1 FROM public.order_quotes q JOIN public.orders o
  ON(o.laboratory_id,o.id)=(q.laboratory_id,q.order_id)
  JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE q.laboratory_id=lab AND q.order_id=item AND q.quote_revision=rev
   AND(q.kind='legado' OR coalesce(q.commercial_revision,0)=coalesce((SELECT s.revision FROM public.capture_commercial_state s WHERE s.laboratory_id=lab AND s.order_id=item),0))
   AND q.priced_customer_id IS NOT DISTINCT FROM o.customer_id AND q.priced_dentist_id=h.requesting_dentist_id
   AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_quote_works qw
    ON(qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=(w.laboratory_id,w.order_id,w.id,rev)
    WHERE w.laboratory_id=lab AND w.order_id=item AND w.retired_at IS NULL
     AND(qw.work_id IS NULL OR NOT public.captura_mismo_contenido_cotizable(lab,w.id,qw.work_revision,w.work_revision)))
   AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w
    ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
    WHERE qw.laboratory_id=lab AND qw.order_id=item AND qw.quote_revision=rev AND(w.id IS NULL OR w.retired_at IS NOT NULL)))
$function$;

-- Total del trabajo = subtotal (sin descuento desde la 231, sin recargo desde aquí).
CREATE OR REPLACE FUNCTION public.capture_check_quote_total() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE q public.order_quotes;total_work numeric;missing boolean;w record;line_total numeric;line_missing boolean;
BEGIN
 SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.quote_revision;
 IF q.kind='legado' THEN RETURN NULL;END IF;
 IF NOT public.captura_cotizacion_vigente(q.laboratory_id,q.order_id,q.quote_revision) THEN RAISE EXCEPTION 'COTIZACION_DESACTUALIZADA';END IF;
 IF EXISTS(SELECT 1 FROM public.order_price_lines p LEFT JOIN public.order_price_lines main
  ON(main.laboratory_id,main.order_id,main.quote_revision,main.line_no)=(p.laboratory_id,p.order_id,p.quote_revision,p.material_for_line_no)
  WHERE p.laboratory_id=q.laboratory_id AND p.order_id=q.order_id AND p.quote_revision=q.quote_revision AND p.line_kind='material'
   AND(main.line_no IS NULL OR main.line_kind<>'concepto' OR main.work_id<>p.work_id OR main.work_line_key<>p.work_line_key))
 THEN RAISE EXCEPTION 'MATERIAL_SIN_LINEA_PRINCIPAL';END IF;
 SELECT sum(total),bool_or(total IS NULL) INTO total_work,missing FROM public.order_quote_works
  WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id AND quote_revision=q.quote_revision;
 IF (NOT coalesce(missing,false) AND q.total IS DISTINCT FROM coalesce(total_work,0))
  OR (coalesce(missing,false) AND q.total IS NOT NULL)
 THEN RAISE EXCEPTION 'COTIZACION_TOTAL_INVALIDO';END IF;
 FOR w IN SELECT * FROM public.order_quote_works WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id AND quote_revision=q.quote_revision LOOP
  SELECT sum(line_amount),bool_or(line_amount IS NULL) INTO line_total,line_missing FROM public.order_price_lines
   WHERE laboratory_id=q.laboratory_id AND order_id=q.order_id AND quote_revision=q.quote_revision AND work_id=w.work_id;
  IF (coalesce(line_missing,false) AND (w.subtotal IS NOT NULL OR w.total IS NOT NULL))
   OR (NOT coalesce(line_missing,false) AND w.subtotal IS DISTINCT FROM coalesce(line_total,0))
   OR (w.total IS NOT NULL AND w.total IS DISTINCT FROM w.subtotal)
  THEN RAISE EXCEPTION 'COTIZACION_TRABAJO_INVALIDO';END IF;
 END LOOP;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.guard_captura_work_admin() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $function$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.revision<>OLD.revision+1 OR (NEW.laboratory_id,NEW.work_id,NEW.order_id) IS DISTINCT FROM (OLD.laboratory_id,OLD.work_id,OLD.order_id)
   OR (OLD.frozen_at IS NOT NULL AND (NEW.frozen_at,NEW.frozen_quote_revision) IS DISTINCT FROM (OLD.frozen_at,OLD.frozen_quote_revision)))
 THEN RAISE EXCEPTION 'REVISION_CAMBIO'; END IF;
 RETURN NEW;
END $function$;

-- Destajo: la prioridad de la participación sale de la prioridad de la orden también en Captura (antes, de la marca urgente).
CREATE OR REPLACE FUNCTION public.destajo_materializar() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $function$
DECLARE p jsonb:=NEW.data->'participacion'; u record; pid uuid:=gen_random_uuid(); visita integer; prioridad text; cantidad numeric; colabs jsonb;
BEGIN
 BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NEW.from_node IS NULL OR NEW.from_station_id IS NULL THEN
   RAISE EXCEPTION 'participación sin forma de objeto o salida sin nodo de origen';
  END IF;
  SELECT pu.order_id,pu.work_id,pu.line_id,pu.route_id,pu.route_version INTO STRICT u
   FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.id=NEW.unit_id;
  SELECT oa.priority INTO STRICT prioridad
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
END $function$;

-- Columnas y tablas.
ALTER TABLE public.order_quote_works DROP COLUMN urgency_requested,DROP COLUMN urgency_pct,DROP COLUMN urgency_base,
 DROP COLUMN urgency_amount,DROP COLUMN urgency_set_by,DROP COLUMN urgency_set_at,DROP COLUMN source_urgency_pct;
ALTER TABLE public.work_admin DROP COLUMN urgency_pct,DROP COLUMN urgency_set_by,DROP COLUMN urgency_set_at;
ALTER TABLE public.work_versions DROP COLUMN urgent_marked_by,DROP COLUMN urgent;
DROP TABLE public.capture_urgency_changes;
DROP TABLE public.customer_urgency_versions;

-- Esta migración altera tablas fuente de Historial (100) y Unidades (101): se recertifican como en la 254.
SELECT public.history_change_rebuild();
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
