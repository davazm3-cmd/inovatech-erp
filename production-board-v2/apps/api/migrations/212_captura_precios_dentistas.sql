-- Respuesta 27c del cuestionario de Captura (David, 2026-10-22): la administración de la clínica decide si sus
-- dentistas y asistentes ven los precios. Sin fila vigente (o con falso) solo la administración ve importes.
-- Historia propia y de solo alta (la política del laboratorio, customer_portal_settings, no cambia ni se versiona aquí):
-- la fila de mayor revisión es la vigente. Sin valor de fábrica: la ausencia de fila equivale a «apagada».
CREATE TABLE public.customer_price_visibility_versions(
 laboratory_id uuid NOT NULL,customer_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 dentists_see_prices boolean NOT NULL,context_id uuid NOT NULL,actor_id uuid NOT NULL,
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,customer_id,revision),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id));
CREATE TRIGGER immutable_customer_price_visibility BEFORE UPDATE OR DELETE ON public.customer_price_visibility_versions
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.customer_price_visibility_versions
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.customer_price_visibility_versions ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.customer_price_visibility_versions
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.customer_price_visibility_versions ENABLE ALWAYS TRIGGER health_record_truncate;
INSERT INTO public.commands(name) VALUES('fijarPreciosDentistasCaptura') ON CONFLICT DO NOTHING;

CREATE FUNCTION public.capture_set_dentists_see_prices(actor uuid,operation uuid,context uuid,visible boolean,expected bigint,why text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();customer uuid;actual bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation
  AND o.command='fijarPreciosDentistasCaptura' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada'; END IF;
 SELECT c.customer_id INTO customer FROM public.order_contexts c
  JOIN public.users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)
  JOIN public.customers x ON(x.laboratory_id,x.id)=(c.laboratory_id,c.customer_id)
 WHERE c.laboratory_id=lab AND c.id=context AND c.user_id=actor AND c.kind='clinic_admin' AND c.active AND u.active AND x.active AND x.kind='clinic'
 FOR SHARE OF c,u FOR UPDATE OF x;
 IF customer IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO: solo administrador de clínica'; END IF;
 IF visible IS NULL OR expected IS NULL OR expected<0 OR (why IS NOT NULL AND length(btrim(why)) NOT BETWEEN 1 AND 500)
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: valor y revisión obligatorios'; END IF;
 SELECT coalesce(max(revision),0) INTO actual FROM public.customer_price_visibility_versions WHERE laboratory_id=lab AND customer_id=customer;
 IF actual<>expected THEN RAISE EXCEPTION 'REVISION_CAMBIO: la casilla cambió'; END IF;
 actual:=actual+1;
 INSERT INTO public.customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id,reason)
 VALUES(lab,customer,actual,visible,context,actor,nullif(btrim(why),''));
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
 VALUES(lab,gen_random_uuid(),actor,operation,'captura','precios_dentistas',customer,
  CASE WHEN visible THEN 'precios_dentistas_encendido' ELSE 'precios_dentistas_apagado' END,
  jsonb_build_object('customer_id',customer,'context_id',context,'dentists_see_prices',visible,'revision',actual));
 RETURN actual;
END $$;
REVOKE ALL ON FUNCTION public.capture_set_dentists_see_prices(uuid,uuid,uuid,boolean,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_set_dentists_see_prices(uuid,uuid,uuid,boolean,bigint,text) TO innovatech_api;
GRANT SELECT ON public.customer_price_visibility_versions TO innovatech_api;
