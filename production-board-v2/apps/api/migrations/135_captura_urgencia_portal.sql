-- R233: portal accepts the visible base without lab urgency surcharge.
-- Internal witness preserves freshness against lab policy; no historical rows rewritten.
ALTER TABLE public.order_quote_works ADD COLUMN source_urgency_pct numeric(5,2),
 ADD CONSTRAINT quote_source_urgency_range CHECK(source_urgency_pct IS NULL OR source_urgency_pct BETWEEN 0 AND 100);
CREATE FUNCTION public.guard_capture_portal_urgency_witness()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE k text;pct numeric;
BEGIN
 SELECT kind INTO k FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.quote_revision;
 SELECT urgency_pct INTO pct FROM public.work_admin WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id;
 IF(k='aceptada_portal' AND(NEW.source_urgency_pct IS DISTINCT FROM pct OR NEW.urgency_pct IS NOT NULL OR NEW.urgency_set_by IS NOT NULL OR NEW.urgency_set_at IS NOT NULL)) OR(k IS DISTINCT FROM 'aceptada_portal' AND NEW.source_urgency_pct IS NOT NULL)THEN
 RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='COTIZACION_URGENCIA_INVALIDA',MESSAGE='COTIZACION_URGENCIA_INVALIDA';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_portal_urgency_witness()FROM PUBLIC;
CREATE TRIGGER guard_capture_portal_urgency_witness BEFORE INSERT ON public.order_quote_works FOR EACH ROW EXECUTE FUNCTION public.guard_capture_portal_urgency_witness();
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
     AND(qw.work_id IS NULL OR NOT public.captura_mismo_contenido_cotizable(lab,w.id,qw.work_revision,w.work_revision) OR (CASE WHEN q.kind='aceptada_portal' THEN qw.source_urgency_pct ELSE qw.urgency_pct END) IS DISTINCT FROM wa.urgency_pct
       OR qw.urgency_requested IS DISTINCT FROM wv.urgent))
   AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w
    ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
    WHERE qw.laboratory_id=lab AND qw.order_id=item AND qw.quote_revision=rev AND(w.id IS NULL OR w.retired_at IS NOT NULL)))
$$;
