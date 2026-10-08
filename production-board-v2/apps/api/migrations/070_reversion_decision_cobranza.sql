-- 070 · Reversión de una decisión de cobranza «se cobra» equivocada (AUD-81, decisión de David del 2026-10-08, sobre AUD-69 y 069).
-- «Revertir decisión», con motivo: el saldo del cargo vuelve a «por decidir» (sale otra vez de los tramos, de los vencidos y del DSO)
-- y la venta que nació de la decisión (AUD-71: lo que se decidió cobrar es venta desde el día de la decisión) deja de contar desde
-- la fecha de la reversión, sin reexpresar el periodo de la decisión. La decisión original no se edita ni se borra (069, solo de
-- alta): la reversión es su propio registro, y las dos quedan en la bitácora (audit_entries). Una «se acredita» no se revierte: ya
-- emitió su nota de crédito.
--  · Una sola reversión por decisión (llave única) y solo de una «se cobra»; la operación es la del comando y el instante lo pone la
--    base (reversed_at).
--  · Revertida, el cargo vuelve a estar por decidir y cobranza decide otra vez («se cobra» o «se acredita»). Por eso la llave única
--    de 069 (una «se cobra» por cargo para siempre) pasa a una «se cobra» por cargo y ronda: la ronda de una decisión es 1 + las
--    reversiones de decisiones de su cargo que ya existían al registrarla, y la pone la guarda, nunca el comando. Con una «se cobra»
--    vigente (sin revertir) el cargo no está por decidir: la guarda no admite otra decisión, «se cobra» ni «se acredita»; y dos
--    «se cobra» simultáneas de la misma ronda las frena la llave.
-- Libro solo de alta, como 069: nada se edita ni se borra. La devolución de dinero sigue fuera (FIN-04).

CREATE TABLE public.collection_decision_reversals (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 decision_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 reversed_by uuid NOT NULL, operation_id uuid NOT NULL, reversed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,decision_id),
 FOREIGN KEY(laboratory_id,decision_id) REFERENCES public.collection_decisions(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reversed_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.collection_decision_reversals IS
 'Reversión de una decisión de cobranza «se cobra» (070, AUD-81): el saldo vuelve a por decidir y la venta de la decisión (AUD-71) deja de contar desde esta fecha.';
CREATE TRIGGER immutable_collection_decision_reversal BEFORE UPDATE OR DELETE ON public.collection_decision_reversals FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE FUNCTION public.guard_collection_decision_reversal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE tipo text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=NEW.reversed_by AND o.operation_id=NEW.operation_id
   AND o.command='revertirDecisionCobranza')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: la reversión de una decisión de cobranza solo la registra su comando'; END IF;
 SELECT d.decision INTO tipo FROM public.collection_decisions d WHERE d.laboratory_id=NEW.laboratory_id AND d.id=NEW.decision_id;
 IF tipo IS DISTINCT FROM 'se_cobra'
 THEN RAISE EXCEPTION 'NO_REVERSIBLE: solo se revierte una decisión «se cobra»; una «se acredita» ya emitió su nota de crédito'; END IF;
 NEW.reversed_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_collection_decision_reversal() FROM PUBLIC;
CREATE TRIGGER guard_collection_decision_reversal BEFORE INSERT ON public.collection_decision_reversals FOR EACH ROW EXECUTE FUNCTION public.guard_collection_decision_reversal();

-- La ronda de cada decisión. Las de 069 son de la ronda 1: antes de 070 no había reversiones (y su llave admitía una sola «se cobra»
-- por cargo).
ALTER TABLE public.collection_decisions ADD COLUMN decision_round integer NOT NULL DEFAULT 1 CHECK(decision_round>=1);
COMMENT ON COLUMN public.collection_decisions.decision_round IS
 'Ronda de la decisión (070, AUD-81): 1 + las reversiones de decisiones del mismo cargo que existían al registrarla. La pone la guarda.';
DROP INDEX public.collection_decisions_se_cobra;
CREATE UNIQUE INDEX collection_decisions_se_cobra_ronda ON public.collection_decisions(laboratory_id,charge_id,decision_round) WHERE decision='se_cobra';

-- Guarda de cada decisión (069) con la reversión: el cargo está por decidir si no tiene una «se cobra» vigente (sin revertir). Lo demás
-- sigue como en 069: solo el comando, solo sobre una cancelada antes de producción, «se cobra» por todo el saldo vigente y «se
-- acredita» con su nota de crédito por ese saldo, emitida en la misma operación; el instante lo pone la base.
CREATE OR REPLACE FUNCTION public.guard_collection_decision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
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
 -- Con una «se cobra» vigente el cargo ya no está por decidir: ni otra «se cobra» ni «se acredita» (AUD-69); revertida, sí (AUD-81).
 IF EXISTS(SELECT 1 FROM public.collection_decisions d WHERE d.laboratory_id=NEW.laboratory_id AND d.charge_id=NEW.charge_id AND d.decision='se_cobra'
   AND NOT EXISTS(SELECT 1 FROM public.collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id))
 THEN RAISE EXCEPTION 'NO_POR_DECIDIR: cobranza ya decidió cobrar el saldo de ese cargo'; END IF;
 NEW.decision_round:=1+(SELECT count(*) FROM public.collection_decision_reversals r JOIN public.collection_decisions d ON (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id)
   WHERE r.laboratory_id=NEW.laboratory_id AND d.charge_id=NEW.charge_id);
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

-- Comando y privilegios del runtime (src/privilegios/070_reversion_decision_cobranza.js): solo alta, limitada por la guarda.
INSERT INTO public.commands(name) VALUES ('revertirDecisionCobranza');
GRANT SELECT,INSERT ON public.collection_decision_reversals TO innovatech_api;
