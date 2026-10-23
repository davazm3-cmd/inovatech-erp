-- ORD-02: versión clínica aprobada por laboratorio que entra en vigor en un nodo aún no iniciado.
-- El registro es inmutable; ni la cotización congelada ni los hechos de visitas previas se reescriben.
INSERT INTO public.commands(name) VALUES('cambiarTrabajoEnProduccion') ON CONFLICT DO NOTHING;
CREATE TABLE public.production_work_changes (
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,unit_id uuid NOT NULL,
 base_work_revision bigint NOT NULL,work_revision bigint NOT NULL CHECK(work_revision=base_work_revision+1),
 effective_node integer NOT NULL CHECK(effective_node>0),station_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL,operation_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id,base_work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX production_work_changes_unit ON public.production_work_changes(laboratory_id,unit_id,work_revision DESC);
CREATE TRIGGER immutable_production_work_change BEFORE UPDATE OR DELETE ON public.production_work_changes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_same_material_inputs(lab uuid,work uuid,old_rev bigint,new_rev bigint) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT (SELECT jsonb_agg(jsonb_build_object('line',l.line_key::text,'material',l.material_item_id::text,'material_version',l.material_item_version::text,
   'teeth',coalesce((SELECT jsonb_agg(jsonb_build_object('tooth',t.tooth,'material',t.replacement_material_item_id::text,
    'material_version',t.replacement_material_item_version::text) ORDER BY t.tooth) FROM public.work_line_teeth t
    WHERE(t.laboratory_id,t.work_id,t.work_revision,t.line_no)=(l.laboratory_id,l.work_id,l.work_revision,l.line_no)),'[]'::jsonb)) ORDER BY l.line_key)
   FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision)=(lab,work,old_rev))
 IS NOT DISTINCT FROM
 (SELECT jsonb_agg(jsonb_build_object('line',l.line_key::text,'material',l.material_item_id::text,'material_version',l.material_item_version::text,
   'teeth',coalesce((SELECT jsonb_agg(jsonb_build_object('tooth',t.tooth,'material',t.replacement_material_item_id::text,
    'material_version',t.replacement_material_item_version::text) ORDER BY t.tooth) FROM public.work_line_teeth t
    WHERE(t.laboratory_id,t.work_id,t.work_revision,t.line_no)=(l.laboratory_id,l.work_id,l.work_revision,l.line_no)),'[]'::jsonb)) ORDER BY l.line_key)
   FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision)=(lab,work,new_rev)) $$;
REVOKE ALL ON FUNCTION public.capture_same_material_inputs(uuid,uuid,bigint,bigint) FROM PUBLIC;
CREATE FUNCTION public.capture_guard_production_work_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op public.operations;pu public.production_units;oa public.order_admin;w public.works;next_ordinal integer;next_station uuid;visited integer;
BEGIN
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'cambiarTrabajoEnProduccion','ordenes.gestionar');
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'cambiarTrabajoEnProduccion','ordenes.revisar');
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id
  AND command='cambiarTrabajoEnProduccion' AND status IS NULL AND order_id=NEW.order_id;
 SELECT * INTO oa FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT * INTO pu FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND id=NEW.unit_id FOR UPDATE;
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id FOR UPDATE;
 IF op.operation_id IS NULL OR pu.work_id IS DISTINCT FROM NEW.work_id OR pu.order_id IS DISTINCT FROM NEW.order_id
  OR w.order_id IS DISTINCT FROM NEW.order_id OR w.work_revision IS DISTINCT FROM NEW.base_work_revision OR w.retired_at IS NOT NULL
  OR oa.frozen_at IS NULL OR oa.cancelled_at IS NOT NULL OR oa.delivered_at IS NOT NULL OR pu.status<>'en_flujo'
  OR EXISTS(SELECT 1 FROM public.order_terminations WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 SELECT coalesce(max(e.from_node),0) INTO visited FROM public.production_unit_events e
  WHERE e.laboratory_id=NEW.laboratory_id AND e.unit_id=NEW.unit_id AND e.type IN('inicio','salida');
 SELECT rn.ordinal,rn.station_id INTO next_ordinal,next_station FROM public.route_nodes rn
  WHERE rn.laboratory_id=pu.laboratory_id AND rn.route_id=pu.route_id AND rn.version=pu.route_version
   AND rn.ordinal>=pu.node_ordinal AND rn.ordinal>greatest(visited,CASE WHEN pu.started_at IS NULL THEN pu.node_ordinal-1 ELSE pu.node_ordinal END)
  ORDER BY rn.ordinal LIMIT 1;
 IF next_ordinal IS NULL OR (NEW.effective_node,NEW.station_id) IS DISTINCT FROM(next_ordinal,next_station)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CAMBIO_PRODUCTIVO_PENDIENTE',MESSAGE='CAMBIO_PRODUCTIVO_PENDIENTE'; END IF;
 IF public.captura_mismo_contenido_cotizable(NEW.laboratory_id,NEW.work_id,NEW.base_work_revision,NEW.work_revision) IS DISTINCT FROM TRUE
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='PRECIO_CONGELADO',MESSAGE='PRECIO_CONGELADO'; END IF;
 IF public.capture_same_material_inputs(NEW.laboratory_id,NEW.work_id,NEW.base_work_revision,NEW.work_revision) IS DISTINCT FROM TRUE
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CAMBIO_MATERIAL_PENDIENTE',MESSAGE='CAMBIO_MATERIAL_PENDIENTE'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_production_work_change() FROM PUBLIC;
CREATE TRIGGER capture_guard_production_work_change BEFORE INSERT ON public.production_work_changes FOR EACH ROW EXECUTE FUNCTION public.capture_guard_production_work_change();
-- La revisión en works sigue protegida; una UP admite exclusivamente el comando vinculado al cambio validado arriba.
CREATE OR REPLACE FUNCTION public.guard_work_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE op public.operations;h public.order_state_changes;
BEGIN
 IF NEW.position IS DISTINCT FROM OLD.position THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 IF OLD.retired_at IS NOT NULL THEN
  IF NEW.retired_at IS NOT NULL OR NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN RAISE EXCEPTION 'retired work is immutable';END IF;
  IF EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.work_id=NEW.id) THEN RAISE EXCEPTION 'incorporated work content is immutable';END IF;
  SELECT * INTO h FROM public.order_state_changes WHERE laboratory_id=OLD.laboratory_id AND work_id=OLD.id AND kind='restauracion_trabajo' ORDER BY at DESC,id DESC LIMIT 1;
  SELECT * INTO op FROM public.operations WHERE laboratory_id=h.laboratory_id AND actor_id=h.actor_id AND operation_id=h.operation_id AND status IS NULL AND command='restaurarTrabajoCaptura';
  IF op.operation_id IS NULL OR op.order_id IS DISTINCT FROM OLD.order_id THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  PERFORM public.require_command_authority(OLD.laboratory_id,h.actor_id,h.operation_id,'restaurarTrabajoCaptura','ordenes.gestionar');
 ELSIF NEW.retired_at IS NULL THEN
  IF NEW.work_revision IS DISTINCT FROM OLD.work_revision+1 THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 ELSIF NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 IF EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.work_id=NEW.id) THEN
  IF NEW.retired_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.production_work_changes ch JOIN public.operations o
    ON(o.laboratory_id,o.actor_id,o.operation_id)=(ch.laboratory_id,ch.actor_id,ch.operation_id)
    WHERE ch.laboratory_id=NEW.laboratory_id AND ch.work_id=NEW.id AND ch.base_work_revision=OLD.work_revision AND ch.work_revision=NEW.work_revision
      AND o.command='cambiarTrabajoEnProduccion' AND o.status IS NULL AND o.order_id=NEW.order_id)
  THEN RAISE EXCEPTION 'incorporated work content is immutable';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION public.capture_work_revision_at_node(lab uuid,work uuid,node integer) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT ch.work_revision FROM public.production_work_changes ch WHERE ch.laboratory_id=lab AND ch.work_id=work AND ch.effective_node<=node ORDER BY ch.work_revision DESC LIMIT 1),
  (SELECT ch.base_work_revision FROM public.production_work_changes ch WHERE ch.laboratory_id=lab AND ch.work_id=work ORDER BY ch.work_revision LIMIT 1),
  (SELECT w.work_revision FROM public.works w WHERE w.laboratory_id=lab AND w.id=work)) $$;
REVOKE ALL ON FUNCTION public.capture_work_revision_at_node(uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_work_revision_at_node(uuid,uuid,integer) TO innovatech_api;
ALTER TABLE public.production_unit_events DROP CONSTRAINT production_unit_events_type_check,
 ADD CONSTRAINT production_unit_events_type_check CHECK(type IN ('creada','entrada','inicio','salida','regreso','calidad_aprobada','calidad_rechazada',
  'retrabajo_iniciado','retrabajo_completado','lista','entregada','excepcion','cancelada','contenido_cambiado'));
GRANT SELECT,INSERT ON public.production_work_changes TO innovatech_api;
-- Instrucciones comunes: una versión nueva de cabecera y límite por cada UP afectada.
INSERT INTO public.commands(name) VALUES('cambiarCabeceraEnProduccion') ON CONFLICT DO NOTHING;
CREATE TABLE public.production_header_changes (
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,
 base_header_revision bigint NOT NULL,header_revision bigint NOT NULL CHECK(header_revision=base_header_revision+1),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),actor_id uuid NOT NULL,operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,base_header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_production_header_change BEFORE UPDATE OR DELETE ON public.production_header_changes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.production_header_change_units (
 laboratory_id uuid NOT NULL,change_id uuid NOT NULL,unit_id uuid NOT NULL,
 effective_node integer NOT NULL CHECK(effective_node>0),station_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,change_id,unit_id),
 FOREIGN KEY(laboratory_id,change_id) REFERENCES public.production_header_changes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id)
);
CREATE INDEX production_header_change_units_unit ON public.production_header_change_units(laboratory_id,unit_id,change_id);
CREATE TRIGGER immutable_production_header_change_unit BEFORE UPDATE OR DELETE ON public.production_header_change_units FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_production_header_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op public.operations;oa public.order_admin;o public.orders;old_h public.order_header_versions;new_h public.order_header_versions;
BEGIN
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'cambiarCabeceraEnProduccion','ordenes.gestionar');
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'cambiarCabeceraEnProduccion','ordenes.revisar');
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id
  AND command='cambiarCabeceraEnProduccion' AND status IS NULL AND order_id=NEW.order_id;
 SELECT * INTO oa FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id FOR UPDATE;
 SELECT * INTO old_h FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.base_header_revision;
 SELECT * INTO new_h FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.header_revision;
 IF op.operation_id IS NULL OR o.header_revision IS DISTINCT FROM NEW.base_header_revision OR oa.frozen_at IS NULL
  OR oa.cancelled_at IS NOT NULL OR oa.delivered_at IS NOT NULL OR oa.discarded_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM public.order_terminations WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)
  OR NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)
  OR EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND status<>'en_flujo')
  OR old_h.order_id IS NULL OR new_h.order_id IS NULL
  OR (old_h.instructions,old_h.received_at,old_h.requested_due_date)
     IS NOT DISTINCT FROM (new_h.instructions,new_h.received_at,new_h.requested_due_date)
  OR (to_jsonb(old_h)-'header_revision'-'instructions'-'received_at'-'requested_due_date'-'patient_comparison_key') IS DISTINCT FROM
     (to_jsonb(new_h)-'header_revision'-'instructions'-'received_at'-'requested_due_date'-'patient_comparison_key')
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_production_header_change() FROM PUBLIC;
CREATE TRIGGER capture_guard_production_header_change BEFORE INSERT ON public.production_header_changes FOR EACH ROW EXECUTE FUNCTION public.capture_guard_production_header_change();
CREATE FUNCTION public.capture_guard_production_header_change_unit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE h public.production_header_changes;pu public.production_units;visited integer;next_ordinal integer;next_station uuid;
BEGIN
 SELECT * INTO h FROM public.production_header_changes WHERE laboratory_id=NEW.laboratory_id AND id=NEW.change_id;
 SELECT * INTO pu FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND id=NEW.unit_id FOR UPDATE;
 IF h.id IS NULL OR pu.order_id IS DISTINCT FROM h.order_id OR pu.status<>'en_flujo'
  OR NOT EXISTS(SELECT 1 FROM public.operations op WHERE op.laboratory_id=h.laboratory_id AND op.actor_id=h.actor_id AND op.operation_id=h.operation_id
   AND op.command='cambiarCabeceraEnProduccion' AND op.status IS NULL AND op.order_id=h.order_id)
  OR NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.laboratory_id=h.laboratory_id AND o.id=h.order_id AND o.header_revision=h.base_header_revision)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CAMBIO_PRODUCTIVO_PENDIENTE',MESSAGE='CAMBIO_PRODUCTIVO_PENDIENTE'; END IF;
 SELECT coalesce(max(from_node),0) INTO visited FROM public.production_unit_events WHERE laboratory_id=NEW.laboratory_id AND unit_id=NEW.unit_id AND type IN('inicio','salida');
 SELECT rn.ordinal,rn.station_id INTO next_ordinal,next_station FROM public.route_nodes rn WHERE rn.laboratory_id=pu.laboratory_id AND rn.route_id=pu.route_id AND rn.version=pu.route_version
  AND rn.ordinal>=pu.node_ordinal AND rn.ordinal>greatest(visited,CASE WHEN pu.started_at IS NULL THEN pu.node_ordinal-1 ELSE pu.node_ordinal END)
  ORDER BY rn.ordinal LIMIT 1;
 IF next_ordinal IS NULL OR (NEW.effective_node,NEW.station_id) IS DISTINCT FROM (next_ordinal,next_station)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CAMBIO_PRODUCTIVO_PENDIENTE',MESSAGE='CAMBIO_PRODUCTIVO_PENDIENTE'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_production_header_change_unit() FROM PUBLIC;
CREATE TRIGGER capture_guard_production_header_change_unit BEFORE INSERT ON public.production_header_change_units FOR EACH ROW EXECUTE FUNCTION public.capture_guard_production_header_change_unit();
CREATE FUNCTION public.capture_check_production_header_coverage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id
   AND NOT EXISTS(SELECT 1 FROM public.production_header_change_units x WHERE x.laboratory_id=NEW.laboratory_id AND x.change_id=NEW.id AND x.unit_id=pu.id))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COBERTURA_INCOMPLETA',MESSAGE='COBERTURA_INCOMPLETA';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_production_header_coverage() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_check_production_header_coverage AFTER INSERT ON public.production_header_changes
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_production_header_coverage();
CREATE FUNCTION public.capture_header_revision_at_node(lab uuid,unit uuid,node integer) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT h.header_revision FROM public.production_header_change_units x JOIN public.production_header_changes h
   ON(h.laboratory_id,h.id)=(x.laboratory_id,x.change_id) WHERE x.laboratory_id=lab AND x.unit_id=unit AND x.effective_node<=node ORDER BY h.header_revision DESC LIMIT 1),
  (SELECT h.base_header_revision FROM public.production_header_change_units x JOIN public.production_header_changes h
   ON(h.laboratory_id,h.id)=(x.laboratory_id,x.change_id) WHERE x.laboratory_id=lab AND x.unit_id=unit ORDER BY h.header_revision LIMIT 1),
  (SELECT o.header_revision FROM public.production_units pu JOIN public.orders o ON(o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
   WHERE pu.laboratory_id=lab AND pu.id=unit)) $$;
REVOKE ALL ON FUNCTION public.capture_header_revision_at_node(uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_header_revision_at_node(uuid,uuid,integer) TO innovatech_api;
GRANT SELECT,INSERT ON public.production_header_changes,public.production_header_change_units TO innovatech_api;
-- Las tablas nuevas participan en el horizonte de Salud, igual que las de Captura anteriores.
DO $$
DECLARE t text;
BEGIN
 FOR t IN SELECT unnest(ARRAY['production_work_changes','production_header_changes','production_header_change_units'])
 LOOP
  EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
  EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
END $$;
