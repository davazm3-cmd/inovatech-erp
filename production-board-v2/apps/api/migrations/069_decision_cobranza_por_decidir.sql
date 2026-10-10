-- 069 · Decisión de cobranza sobre el saldo de una orden cancelada «por decidir» (AUD-69, decisión de David del 2026-10-07,
-- sobre AUD-59, D28 y FIN-04). La orden cancelada antes de producción que conserva saldo porque tenía un pago aplicado por una
-- persona (D28 no pone la nota) queda «por decidir» hasta que cobranza registra su decisión, con motivo:
--  · «se cobra»: el saldo vuelve a los tramos de la antigüedad, a los vencidos y al DSO desde ese instante (decided_at). El cargo
--    no cambia: conserva su importe y su vencimiento;
--  · «se acredita»: nota de crédito por todo el saldo, con el mecanismo de 024 (charge_credits) en la misma operación; con saldo
--    cero la orden deja de estar por decidir.
-- Quién (decided_by), cuándo (decided_at) y por qué (reason) quedan en la decisión y en la bitácora (audit_entries). La devolución
-- de dinero sigue fuera (FIN-04): esta tabla no registra devoluciones. Libro solo de alta: nada se edita ni se borra.
--  · Una sola decisión «se cobra» por cargo: después el cargo ya no está por decidir. «Se acredita» puede repetirse solo si un
--    reverso de pago le devuelve saldo y vuelve a estar por decidir (AUD-59).
--  · La base repite las reglas del comando: el cargo es de una orden cancelada antes de producción (cancelada y sin unidades de
--    producción, el mismo dato de D28 y AUD-37); «se cobra» toma todo el saldo vigente; «se acredita» solo sobre un cargo sin
--    decisión «se cobra» (sigue por decidir) y lleva la nota de crédito de ese cargo, emitida en la misma operación, por el mismo
--    importe y deja el saldo en cero; la operación es la del comando. El instante lo pone la base.

CREATE TABLE public.collection_decisions (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 charge_id uuid NOT NULL,
 decision text NOT NULL CHECK(decision IN ('se_cobra','se_acredita')),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 credit_id uuid,
 decided_by uuid NOT NULL, operation_id uuid NOT NULL, decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((decision='se_acredita')=(credit_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,charge_id) REFERENCES public.charges(laboratory_id,id),
 FOREIGN KEY(laboratory_id,credit_id) REFERENCES public.charge_credits(laboratory_id,id),
 FOREIGN KEY(laboratory_id,decided_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.collection_decisions IS
 'Decisión de cobranza sobre el saldo de una orden cancelada antes de producción «por decidir» (069, AUD-69): se cobra o se acredita, con motivo.';
CREATE UNIQUE INDEX collection_decisions_se_cobra ON public.collection_decisions(laboratory_id,charge_id) WHERE decision='se_cobra';
CREATE UNIQUE INDEX collection_decisions_credit ON public.collection_decisions(laboratory_id,credit_id) WHERE credit_id IS NOT NULL;
CREATE INDEX collection_decisions_charge ON public.collection_decisions(laboratory_id,charge_id,decided_at);
CREATE TRIGGER immutable_collection_decision BEFORE UPDATE OR DELETE ON public.collection_decisions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE FUNCTION public.guard_collection_decision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE orden uuid; saldo numeric; nota record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=NEW.decided_by AND o.operation_id=NEW.operation_id
   AND o.command='registrarDecisionCobranza')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: la decisión de cobranza solo la registra su comando'; END IF;
 SELECT ch.order_id INTO orden FROM public.charges ch WHERE ch.laboratory_id=NEW.laboratory_id AND ch.id=NEW.charge_id;
 IF orden IS NULL
  OR NOT EXISTS(SELECT 1 FROM public.order_admin oa WHERE oa.laboratory_id=NEW.laboratory_id AND oa.order_id=orden AND oa.cancelled_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=orden)
 THEN RAISE EXCEPTION 'NO_POR_DECIDIR: solo se decide el saldo de una orden cancelada antes de producción'; END IF;
 -- Con «se cobra» el cargo ya no está por decidir: no admite «se acredita» (un segundo «se cobra» lo impide el índice único).
 IF NEW.decision='se_acredita' AND EXISTS(SELECT 1 FROM public.collection_decisions d WHERE d.laboratory_id=NEW.laboratory_id AND d.charge_id=NEW.charge_id
   AND d.decision='se_cobra')
 THEN RAISE EXCEPTION 'NO_POR_DECIDIR: cobranza ya decidió cobrar el saldo de ese cargo'; END IF;
 SELECT ch.amount-coalesce((SELECT sum(a.amount) FROM public.payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
   -coalesce((SELECT sum(x.amount) FROM public.charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)
  INTO saldo FROM public.charges ch WHERE ch.laboratory_id=NEW.laboratory_id AND ch.id=NEW.charge_id;
 IF NEW.decision='se_cobra' AND saldo IS DISTINCT FROM NEW.amount
 THEN RAISE EXCEPTION 'DECISION_INVALIDA: «se cobra» toma todo el saldo vigente del cargo'; END IF;
 IF NEW.decision='se_acredita' THEN
  SELECT x.charge_id,x.amount,x.created_by,x.operation_id INTO nota FROM public.charge_credits x WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.credit_id;
  IF nota.charge_id IS DISTINCT FROM NEW.charge_id OR nota.amount IS DISTINCT FROM NEW.amount OR saldo IS DISTINCT FROM 0
   OR nota.created_by IS DISTINCT FROM NEW.decided_by OR nota.operation_id IS DISTINCT FROM NEW.operation_id
  THEN RAISE EXCEPTION 'DECISION_INVALIDA: «se acredita» lleva la nota de crédito de ese cargo por todo su saldo, emitida en la misma operación'; END IF;
 END IF;
 NEW.decided_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_collection_decision() FROM PUBLIC;
CREATE TRIGGER guard_collection_decision BEFORE INSERT ON public.collection_decisions FOR EACH ROW EXECUTE FUNCTION public.guard_collection_decision();

-- Comando y privilegios del runtime (src/privilegios/069_decision_cobranza_por_decidir.js): solo alta, limitada por la guarda.
INSERT INTO public.commands(name) VALUES ('registrarDecisionCobranza');
GRANT SELECT,INSERT ON public.collection_decisions TO innovatech_api;
