-- R113: keep immutable clinical/version and quote lineage; compare the inputs
-- actually quoted instead of treating every clinical work_revision as financial.
-- No historical rows rewritten, no invented price or actor, no runtime grants.
CREATE FUNCTION public.captura_contenido_trabajo_cotizable(lab uuid,work uuid,rev bigint)RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('catalog_item_id',v.catalog_item_id::text,'catalog_item_version',v.catalog_item_version::text,'urgent',v.urgent,
  'lines',(SELECT jsonb_agg(jsonb_build_object(
   'line_key',l.line_key::text,'catalog_item_id',l.catalog_item_id::text,'catalog_item_version',l.catalog_item_version::text,
   'material_item_id',l.material_item_id::text,'material_item_version',l.material_item_version::text,
   'arch',l.arch,'cell_extension',l.cell_extension,'cell_from_pieces',l.cell_from_pieces,'quantity',trunc(l.quantity)::text,
   'teeth',coalesce((SELECT jsonb_agg(jsonb_build_object('tooth',t.tooth,'role',t.role) ORDER BY t.tooth,t.role NULLS FIRST)
    FROM public.work_line_teeth t WHERE(t.laboratory_id,t.work_id,t.work_revision,t.line_no)=(l.laboratory_id,l.work_id,l.work_revision,l.line_no)),'[]'::jsonb)) ORDER BY l.line_key)
   FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision)=(v.laboratory_id,v.work_id,v.work_revision)))
 FROM public.work_versions v WHERE(v.laboratory_id,v.work_id,v.work_revision)=(lab,work,rev)
 AND EXISTS(SELECT 1 FROM public.work_lines l WHERE(l.laboratory_id,l.work_id,l.work_revision)=(lab,work,rev))
$$;
REVOKE ALL ON FUNCTION public.captura_contenido_trabajo_cotizable(uuid,uuid,bigint)FROM PUBLIC;
CREATE FUNCTION public.captura_mismo_contenido_cotizable(lab uuid,work uuid,quoted bigint,current_rev bigint)RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN quoted=current_rev THEN EXISTS(SELECT 1 FROM public.work_versions WHERE laboratory_id=lab AND work_id=work AND work_revision=quoted)
 ELSE (SELECT previous IS NOT NULL AND current_value IS NOT NULL AND previous=current_value
  FROM(SELECT public.captura_contenido_trabajo_cotizable(lab,work,quoted)previous,public.captura_contenido_trabajo_cotizable(lab,work,current_rev)current_value)s) END
$$;
REVOKE ALL ON FUNCTION public.captura_mismo_contenido_cotizable(uuid,uuid,bigint,bigint)FROM PUBLIC;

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
     AND(qw.work_id IS NULL OR NOT public.captura_mismo_contenido_cotizable(lab,w.id,qw.work_revision,w.work_revision) OR qw.urgency_pct IS DISTINCT FROM wa.urgency_pct
       OR qw.urgency_requested IS DISTINCT FROM wv.urgent))
   AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w
    ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
    WHERE qw.laboratory_id=lab AND qw.order_id=item AND qw.quote_revision=rev AND(w.id IS NULL OR w.retired_at IS NOT NULL)))
$$;
