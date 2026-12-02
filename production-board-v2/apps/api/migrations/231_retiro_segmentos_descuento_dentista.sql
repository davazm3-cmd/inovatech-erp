-- Retiro de segmentos de cliente (C1) y del descuento del dentista (C5) (David, 2026-11-27): se borran de la base. El precio
-- ya no los usa (DP1: redondeo al centavo, sin descuento de dentista); la cotización guardada tampoco los registra.
-- Las FK y CHECK que tocan las columnas retiradas caen con ellas; capture_check_quote_total se recrea sin mencionarlas:
-- total del trabajo = subtotal + urgencia. Los ejemplos viven en las semillas, no aquí.
ALTER TABLE public.order_quotes DROP COLUMN segment_id,DROP COLUMN segment_revision,DROP COLUMN segment_discount_pct,
 DROP COLUMN segment_rounding_step,DROP COLUMN dentist_discount_settings_revision;
ALTER TABLE public.order_quote_works DROP COLUMN dentist_discount_pct,DROP COLUMN dentist_discount_base,DROP COLUMN dentist_discount_amount;
ALTER TABLE public.customer_profiles DROP COLUMN segment_id;
ALTER TABLE public.dentist_profiles DROP COLUMN discount_pct;
DROP TABLE public.customer_segment_scopes;
DROP TABLE public.customer_segments;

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
   OR (w.total IS NOT NULL AND w.total IS DISTINCT FROM w.subtotal+coalesce(w.urgency_amount,0))
  THEN RAISE EXCEPTION 'COTIZACION_TRABAJO_INVALIDO';END IF;
 END LOOP;
 RETURN NULL;
END $$;
