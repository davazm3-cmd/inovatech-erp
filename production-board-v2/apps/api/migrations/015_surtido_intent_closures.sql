-- Close an unrecorded dispatch intention, never a confirmed dispatch. The key is the
-- same identity as operations. A durable tombstone rejects even a request arriving later.
CREATE TABLE public.surtido_intent_closures (
 laboratory_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 order_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id)
);
CREATE TRIGGER immutable_surtido_closure BEFORE UPDATE OR DELETE ON public.surtido_intent_closures
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Separate namespace from stock locks. Collision only adds serialization; it cannot
-- allow two operations through. Both writers acquire this lock before their INSERT.
CREATE FUNCTION public.intent_key_lock(lab uuid,actor uuid,op uuid) RETURNS void
 LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
 SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('operation-intent:'||lab::text||':'||actor::text||':'||op::text,0));
$$;
REVOKE ALL ON FUNCTION public.intent_key_lock(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.intent_key_lock(uuid,uuid,uuid) TO innovatech_api;

CREATE FUNCTION public.guard_intent_exclusion() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM public.intent_key_lock(NEW.laboratory_id,NEW.actor_id,NEW.operation_id);
 IF TG_TABLE_NAME='operations' THEN
  IF EXISTS(SELECT 1 FROM public.surtido_intent_closures c
    WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C01', MESSAGE='OPERACION_CERRADA';
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.operations o
    WHERE (o.laboratory_id,o.actor_id,o.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C02', MESSAGE='OPERACION_YA_REGISTRADA';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_intent_exclusion() FROM PUBLIC;
CREATE TRIGGER guard_operation_intent BEFORE INSERT ON public.operations
 FOR EACH ROW EXECUTE FUNCTION public.guard_intent_exclusion();
CREATE TRIGGER guard_surtido_closure BEFORE INSERT ON public.surtido_intent_closures
 FOR EACH ROW EXECUTE FUNCTION public.guard_intent_exclusion();
GRANT SELECT,INSERT ON public.surtido_intent_closures TO innovatech_api;
