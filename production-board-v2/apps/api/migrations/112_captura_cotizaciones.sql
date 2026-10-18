--105 Captura: cotizaciones versionadas; borrador revisado separado de101.
CREATE TABLE public.order_quotes(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,quote_revision bigint NOT NULL CHECK(quote_revision>0),
 kind text NOT NULL CHECK(kind IN('guardada','recotizacion','aceptada_portal','legado')),
 accepted_by uuid,accepted_context_id uuid,accepted_at timestamptz,
 base_order_revision bigint NOT NULL CHECK(base_order_revision>0),
 priced_customer_id uuid,priced_dentist_id uuid,
 default_price_list_id uuid,customer_price_list_id uuid,segment_id uuid,segment_revision bigint,
 segment_discount_pct numeric(7,4),segment_rounding_step text,
 pricing_settings_revision bigint,dentist_discount_settings_revision bigint,repetition_settings_revision bigint,
 total numeric(14,2) CHECK(total IS NULL OR total>=0),missing_count integer NOT NULL CHECK(missing_count>=0),
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 created_by uuid,context_id uuid,operation_id uuid,at timestamptz DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,quote_revision),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,priced_customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,priced_dentist_id) REFERENCES public.dentists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,default_price_list_id) REFERENCES public.price_lists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_price_list_id) REFERENCES public.price_lists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,segment_id) REFERENCES public.customer_segments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,accepted_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,accepted_context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 CHECK((kind='aceptada_portal' AND accepted_by IS NOT NULL AND accepted_context_id IS NOT NULL AND accepted_at IS NOT NULL)
  OR(kind<>'aceptada_portal' AND accepted_by IS NULL AND accepted_context_id IS NULL AND accepted_at IS NULL)),
 CHECK(kind='legado' OR(priced_customer_id IS NOT NULL AND priced_dentist_id IS NOT NULL AND created_by IS NOT NULL AND context_id IS NOT NULL
  AND operation_id IS NOT NULL AND at IS NOT NULL AND pricing_settings_revision IS NOT NULL AND dentist_discount_settings_revision IS NOT NULL)),
 CHECK(kind='legado' OR(total IS NULL)=(missing_count>0)),
 CHECK(kind<>'recotizacion' OR reason IS NOT NULL)
);

-- Solo datos demostrables de las órdenes anteriores; no autores/contextos de captura inventados.
INSERT INTO public.order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,
 priced_dentist_id,default_price_list_id,total,missing_count,created_by,at)
SELECT o.laboratory_id,o.id,1,'legado',o.revision,o.customer_id,h.requesting_dentist_id,
 a.price_list_id,a.amount,(SELECT count(*)::int FROM public.order_price_lines p
 WHERE p.laboratory_id=o.laboratory_id AND p.order_id=o.id AND p.line_amount IS NULL),NULL,
 NULL
FROM public.orders o JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
 JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
WHERE a.amount IS NOT NULL OR EXISTS(SELECT 1 FROM public.order_price_lines p WHERE p.laboratory_id=o.laboratory_id AND p.order_id=o.id);

ALTER TABLE public.order_price_lines
 ADD quote_revision bigint NOT NULL DEFAULT 1,ADD line_no integer,
 ADD work_revision bigint,ADD work_line_key uuid,
 ADD line_kind text CHECK(line_kind IN('concepto','material')),ADD material_for_line_no integer,
 ADD catalog_item_version bigint,ADD price_key text,ADD display_name text,
 ADD charge_unit text,ADD teeth smallint[],ADD tooth_roles text[],
 ADD price_status text CHECK(price_status IN('con_precio','sin_precio','sin_cargo','incluido')),
 ADD price_origin text CHECK(price_origin IN('lista','especial','segmento','segmento_excepcion')),
 ADD price_list_id uuid,ADD list_unit_price numeric(14,2),ADD carried_from_quote_revision bigint,
 ADD concept_inactive boolean,ADD gross_amount numeric(14,2),
 ADD repetition_treatment text,ADD repetition_pct numeric(7,4),ADD repetition_adjustment_amount numeric(14,2),
 ADD line_discount_pct numeric(7,4),ADD line_discount_amount numeric(14,2),ADD line_discount_reason_code text,
 ADD line_discount_reason text,ADD line_discount_by uuid,ADD line_discount_at timestamptz,
 ADD adjustment_amount numeric(14,2),ADD adjustment_reason text,ADD adjustment_by uuid,ADD adjustment_at timestamptz;
DROP TRIGGER immutable_order_price_line ON public.order_price_lines;
WITH numbered AS(SELECT p.laboratory_id,p.order_id,p.work_id,
 row_number() OVER(PARTITION BY p.laboratory_id,p.order_id ORDER BY w.position,w.id)::int AS line_no
 FROM public.order_price_lines p JOIN public.works w ON(w.laboratory_id,w.id)=(p.laboratory_id,p.work_id))
UPDATE public.order_price_lines p SET line_no=n.line_no,work_revision=w.work_revision,
 catalog_item_version=CASE WHEN v.catalog_item_id=p.catalog_item_id THEN v.catalog_item_version END,display_name=CASE WHEN v.catalog_item_id=p.catalog_item_id THEN cv.display_name END
FROM numbered n JOIN public.works w ON(w.laboratory_id,w.id)=(n.laboratory_id,n.work_id)
 JOIN public.work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
 JOIN public.catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
WHERE(p.laboratory_id,p.order_id,p.work_id)=(n.laboratory_id,n.order_id,n.work_id);
CREATE TRIGGER immutable_order_price_line BEFORE UPDATE OR DELETE ON public.order_price_lines
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
ALTER TABLE public.order_price_lines ALTER line_no SET NOT NULL,
 DROP CONSTRAINT order_price_lines_pkey,
 ADD PRIMARY KEY(laboratory_id,order_id,quote_revision,line_no),
 ADD FOREIGN KEY(laboratory_id,order_id,quote_revision) REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision) DEFERRABLE INITIALLY DEFERRED,
 ADD FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 ADD FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version) REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 ADD FOREIGN KEY(laboratory_id,price_list_id) REFERENCES public.price_lists(laboratory_id,id),
 ADD FOREIGN KEY(laboratory_id,order_id,quote_revision,material_for_line_no)
  REFERENCES public.order_price_lines(laboratory_id,order_id,quote_revision,line_no) DEFERRABLE INITIALLY DEFERRED,
 ADD CHECK(line_amount IS NULL OR line_amount>=0),
 ADD CHECK(gross_amount IS NULL OR gross_amount>=0),
 ADD CHECK(line_discount_amount IS NULL OR line_discount_amount>=0);

CREATE TABLE public.order_quote_works(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,quote_revision bigint NOT NULL,work_id uuid NOT NULL,
 work_revision bigint NOT NULL,subtotal numeric(14,2),dentist_discount_pct numeric(7,4),
 dentist_discount_base numeric(14,2),dentist_discount_amount numeric(14,2),
 urgency_requested boolean,urgency_pct numeric(5,2),urgency_base numeric(14,2),urgency_amount numeric(14,2),
 urgency_set_by uuid,urgency_set_at timestamptz,total numeric(14,2),
 PRIMARY KEY(laboratory_id,order_id,quote_revision,work_id),
 FOREIGN KEY(laboratory_id,order_id,quote_revision) REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,urgency_set_by) REFERENCES public.users(laboratory_id,id),
 CHECK(total IS NULL OR total>=0),CHECK(subtotal IS NULL OR subtotal>=0),
 CHECK(dentist_discount_pct IS NULL OR dentist_discount_pct BETWEEN 0 AND 100),
 CHECK(urgency_pct IS NULL OR urgency_pct BETWEEN 0 AND 100)
);
INSERT INTO public.order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,total)
SELECT p.laboratory_id,p.order_id,1,p.work_id,p.work_revision,p.line_amount,p.line_amount FROM public.order_price_lines p;

CREATE TRIGGER immutable_order_quote BEFORE UPDATE OR DELETE ON public.order_quotes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_order_quote_work BEFORE UPDATE OR DELETE ON public.order_quote_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
ALTER TABLE public.order_admin ADD current_quote_revision bigint,ADD frozen_quote_revision bigint,
 ADD frozen_at timestamptz,ADD frozen_by uuid,
 ADD FOREIGN KEY(laboratory_id,order_id,current_quote_revision) REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision),
 ADD FOREIGN KEY(laboratory_id,order_id,frozen_quote_revision) REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision),
 ADD FOREIGN KEY(laboratory_id,frozen_by) REFERENCES public.users(laboratory_id,id),
 ADD CHECK((frozen_at IS NULL)=(frozen_quote_revision IS NULL) AND(frozen_at IS NULL)=(frozen_by IS NULL));

-- Una línea incompleta puede no tener todavía unidad/cantidad deducible (celda inactiva).
ALTER TABLE public.order_price_lines ALTER quantity DROP NOT NULL;
ALTER TABLE public.order_price_lines ADD source_metadata jsonb,
 ADD CONSTRAINT capture_price_line_complete CHECK(price_status IS NULL OR
  (price_status='sin_precio' AND unit_price IS NULL AND line_amount IS NULL) OR
  (price_status IN('con_precio','sin_cargo') AND quantity IS NOT NULL AND unit_price IS NOT NULL AND line_amount IS NOT NULL)),
 ADD CONSTRAINT capture_price_line_not_included CHECK(price_status IS DISTINCT FROM 'incluido');
ALTER TABLE public.order_price_lines ADD FOREIGN KEY(laboratory_id,work_id,work_revision,work_line_key)
 REFERENCES public.work_lines(laboratory_id,work_id,work_revision,line_key),
 ADD UNIQUE(laboratory_id,order_id,quote_revision,work_id,work_line_key,line_kind,price_key);

CREATE FUNCTION public.captura_cotizacion_vigente(lab uuid,item uuid,rev bigint) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_quotes q JOIN public.orders o
  ON(o.laboratory_id,o.id)=(q.laboratory_id,q.order_id)
  JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE q.laboratory_id=lab AND q.order_id=item AND q.quote_revision=rev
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
REVOKE ALL ON FUNCTION public.captura_cotizacion_vigente(uuid,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_cotizacion_vigente(uuid,uuid,bigint) TO innovatech_api;

CREATE FUNCTION public.capture_check_quote_total() RETURNS trigger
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
   OR (w.total IS NOT NULL AND w.total IS DISTINCT FROM w.subtotal-coalesce(w.dentist_discount_amount,0)+coalesce(w.urgency_amount,0))
  THEN RAISE EXCEPTION 'COTIZACION_TRABAJO_INVALIDO';END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_quote_total() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_quote_total AFTER INSERT ON public.order_quotes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_quote_total();
CREATE CONSTRAINT TRIGGER capture_quote_work_total AFTER INSERT ON public.order_quote_works DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_quote_total();
CREATE CONSTRAINT TRIGGER capture_quote_line_total AFTER INSERT ON public.order_price_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_quote_total();

-- Compatibilidad: la API anterior inserta sus líneas antes de actualizar la aprobación.
-- Su FK a quote se difiere; BEFORE UPDATE crea un legado con valores demostrables
-- y asigna NEW.current_quote_revision sin UPDATE adicional ni revisión de negocio.
CREATE FUNCTION public.capture_legacy_price_defaults() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE legacy boolean;work_rev bigint;
BEGIN
 SELECT capture_schema IS DISTINCT FROM 'captura-v1' INTO legacy FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF legacy AND NEW.line_no IS NULL THEN
  SELECT coalesce(max(line_no),0)+1 INTO NEW.line_no FROM public.order_price_lines WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.quote_revision;
  SELECT work_revision INTO work_rev FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id;NEW.work_revision:=work_rev;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_legacy_price_defaults() FROM PUBLIC;
CREATE TRIGGER capture_legacy_price_defaults BEFORE INSERT ON public.order_price_lines FOR EACH ROW EXECUTE FUNCTION public.capture_legacy_price_defaults();
CREATE FUNCTION public.capture_legacy_quote_approval() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE h public.order_header_versions;
BEGIN
 IF OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.orders o
  WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.order_id AND o.capture_schema IS DISTINCT FROM 'captura-v1') THEN
  SELECT hv.* INTO h FROM public.orders o JOIN public.order_header_versions hv
   ON(hv.laboratory_id,hv.order_id,hv.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.order_id;
  INSERT INTO public.order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
   total,missing_count,at)
  SELECT o.laboratory_id,o.id,1,'legado',o.revision,o.customer_id,h.requesting_dentist_id,NEW.amount,
    (SELECT count(*)::int FROM public.order_price_lines p WHERE p.laboratory_id=o.laboratory_id AND p.order_id=o.id AND p.line_amount IS NULL),NULL
   FROM public.orders o WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.order_id;
  INSERT INTO public.order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,total)
   SELECT laboratory_id,order_id,quote_revision,work_id,work_revision,line_amount,line_amount FROM public.order_price_lines
   WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=1;
  NEW.current_quote_revision:=1;
 END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_legacy_quote_approval() FROM PUBLIC;
CREATE TRIGGER capture_legacy_quote_approval BEFORE UPDATE ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.capture_legacy_quote_approval();

CREATE FUNCTION public.capture_guard_quote_admin() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE native boolean;q public.order_quotes;
BEGIN
 SELECT capture_schema='captura-v1' INTO native FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF NOT coalesce(native,false) THEN RETURN NEW;END IF;
 IF OLD.frozen_at IS NOT NULL AND (NEW.frozen_at,NEW.frozen_quote_revision,NEW.frozen_by,NEW.amount,NEW.amount_source,NEW.current_quote_revision)
  IS DISTINCT FROM(OLD.frozen_at,OLD.frozen_quote_revision,OLD.frozen_by,OLD.amount,OLD.amount_source,OLD.current_quote_revision)
 THEN RAISE EXCEPTION 'PRECIO_CONGELADO';END IF;
 IF (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL) OR(OLD.frozen_at IS NULL AND NEW.frozen_at IS NOT NULL) THEN
  IF OLD.frozen_at IS NULL AND NEW.frozen_at IS NOT NULL AND NEW.review_status<>'revisada_conforme' THEN RAISE EXCEPTION 'REVISION_PENDIENTE';END IF;
  SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.current_quote_revision;
  IF q.quote_revision IS NULL OR q.total IS NULL OR q.missing_count<>0 THEN RAISE EXCEPTION 'ACEPTACION_INCOMPLETA';END IF;
  IF NOT public.captura_cotizacion_vigente(NEW.laboratory_id,NEW.order_id,NEW.current_quote_revision) THEN RAISE EXCEPTION 'COTIZACION_DESACTUALIZADA';END IF;
  IF NEW.frozen_at IS NOT NULL AND (NEW.frozen_quote_revision IS DISTINCT FROM NEW.current_quote_revision OR NEW.amount IS DISTINCT FROM q.total)
   THEN RAISE EXCEPTION 'COTIZACION_TOTAL_INVALIDO';END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_quote_admin() FROM PUBLIC;
CREATE TRIGGER capture_guard_quote_admin BEFORE UPDATE ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.capture_guard_quote_admin();
ALTER TABLE public.order_admin DROP CONSTRAINT order_admin_amount_source_check,
 ADD CONSTRAINT order_admin_amount_source_check CHECK(amount_source IN('lista','manual','cotizacion'));
INSERT INTO public.commands(name) VALUES('guardarCotizacionCaptura');
GRANT SELECT,INSERT ON public.order_quotes,public.order_quote_works TO innovatech_api;
GRANT UPDATE(current_quote_revision,frozen_quote_revision,frozen_at,frozen_by) ON public.order_admin TO innovatech_api;

CREATE FUNCTION public.capture_guard_new_quote() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a public.order_admin;actual bigint;schema text;cmd text;
BEGIN
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT capture_schema INTO schema FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF NEW.kind='legado' THEN
  IF schema='captura-v1' THEN RAISE EXCEPTION 'LEGADO_NO_PERMITIDO';END IF;RETURN NEW;
 END IF;
 IF a.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'PRECIO_CONGELADO';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT coalesce(max(quote_revision),0)+1 INTO actual FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF NEW.quote_revision<>actual THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=NEW.created_by
  AND o.operation_id=NEW.operation_id AND o.status IS NULL) OR NOT EXISTS(SELECT 1 FROM public.order_contexts oc
  WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND oc.user_id=NEW.created_by AND oc.active)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind='aceptada_portal' AND (NEW.accepted_by<>NEW.created_by OR NEW.accepted_context_id<>NEW.context_id)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id;
 IF NEW.kind<>'aceptada_portal' THEN
  BEGIN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.economia');
  EXCEPTION WHEN OTHERS THEN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'finanzas.leer');END;
 ELSIF NOT EXISTS(SELECT 1 FROM public.order_contexts oc JOIN public.orders o ON(o.laboratory_id,o.customer_id)=(oc.laboratory_id,oc.customer_id)
  JOIN public.order_context_grants cg ON(cg.laboratory_id,cg.context_id)=(oc.laboratory_id,oc.id)
  WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND o.id=NEW.order_id
   AND oc.kind IN('independent_dentist','clinic_admin') AND cg.permission='orders.economy.read')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_new_quote() FROM PUBLIC;
CREATE TRIGGER capture_guard_new_quote BEFORE INSERT ON public.order_quotes FOR EACH ROW EXECUTE FUNCTION public.capture_guard_new_quote();
ALTER TABLE public.order_quote_works ADD included_annotations jsonb NOT NULL DEFAULT '[]'
 CHECK(jsonb_typeof(included_annotations)='array');
