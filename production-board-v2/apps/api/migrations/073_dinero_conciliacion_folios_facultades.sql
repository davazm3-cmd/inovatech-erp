-- 073 · Dinero y cobranza de la etapa 5 de la auditoría del 2026-10-06 (decisiones de David del 2026-10-06: AUD-02, AUD-09 y
-- AUD-15; riesgo H-88). Una sola migración porque a este grupo se le reservó un solo número; cada sección es un tema aparte y
-- ninguna trae datos de ejemplo.
--  1. AUD-02 (H-16): «Reabrir conciliación» del efectivo de Caja. La guarda de 028 prohibía salir de «conciliado»; ahora la
--     custodia conciliada vuelve al estado que tenía antes de conciliar («recibido», o «diferencia» si el conteo difirió del
--     importe declarado) solo con su evento «conciliacion_reabierta» (motivo y pago que se desvincula) registrado por el comando
--     reabrirConciliacionEfectivo. Mientras el efectivo esté conciliado, la base rechaza el reverso del pago vinculado
--     (EFECTIVO_CONCILIADO) y nunca deja conciliar contra un pago reversado ni de otro cliente.
--  2. AUD-15 (H-56): las notas de crédito de CxC llevan su propio prefijo, «NCR-», distinto del «NC-» de las no conformidades de
--     Calidad. Los folios ya emitidos no cambian. Los folios internos (cargos, notas, pagos) pueden tener huecos cuando una
--     operación se rechaza o se reintenta: se aceptan porque no son fiscales.
--  3. H-88: la base repite la coherencia de las aplicaciones de CxC, como ya hace CxP (034): el pago y el cargo son del mismo
--     cliente y un pago reversado no conserva aplicaciones netas.
--  4. AUD-09 (H-101), facultades: nadie se concede ni se retira a sí mismo la facultad de pago manual. La regla viene encendida;
--     si el laboratorio no tiene dos personas se apaga con motivo (configuración versionada «facultades.pago_manual», comando
--     guardarReglaAutoconcesionPago, en la bitácora). La base la repite al registrar el cambio de la concesión.
-- Sin cambios de privilegios del runtime: las columnas y tablas que se tocan ya tienen sus GRANT de 004, 024 y 028.

-- ── 1. AUD-02 · Reabrir la conciliación del efectivo ────────────────────────────────────────────────────────────────────────
ALTER TABLE public.logistics_cash_events DROP CONSTRAINT logistics_cash_events_type_check;
ALTER TABLE public.logistics_cash_events ADD CONSTRAINT logistics_cash_events_type_check
 CHECK(type IN ('registrado','entregado_finanzas','recibido','diferencia','conciliado','conciliacion_reabierta'));
-- El pago que se desvincula queda en el evento de la reapertura (la custodia ya no lo apunta); el motivo va en `note`.
ALTER TABLE public.logistics_cash_events ADD COLUMN payment_id uuid;
ALTER TABLE public.logistics_cash_events ADD CONSTRAINT logistics_cash_events_payment_fk
 FOREIGN KEY(laboratory_id,payment_id) REFERENCES public.payments(laboratory_id,id);
ALTER TABLE public.logistics_cash_events ADD CONSTRAINT logistics_cash_events_reapertura
 CHECK((type='conciliacion_reabierta')=(payment_id IS NOT NULL)
  AND (type<>'conciliacion_reabierta' OR (note IS NOT NULL AND length(btrim(note)) BETWEEN 1 AND 500)));
COMMENT ON COLUMN public.logistics_cash_events.payment_id IS
 'Pago que la reapertura de la conciliación desvinculó (073, AUD-02). Solo en eventos «conciliacion_reabierta».';

-- Transiciones de 028 más la reapertura (AUD-02): conciliado → recibido | diferencia, solo si el último evento de la custodia es
-- la reapertura del pago vinculado, registrada por su comando, y la custodia queda sin pago. Conciliar exige un pago en efectivo
-- vigente (no reversado) del mismo cliente. Importe, origen, entrega y recepción siguen inmutables.
CREATE OR REPLACE FUNCTION public.guard_logistics_cash() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE ev record;
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.custody_number,NEW.folio,NEW.customer_id,NEW.order_id,NEW.shipment_id,NEW.dispatch_id,NEW.courier_staff_id,
        NEW.amount,NEW.currency,NEW.method,NEW.receipt_reference,NEW.note,NEW.collected_at,NEW.recorded_by,NEW.operation_id)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.custody_number,OLD.folio,OLD.customer_id,OLD.order_id,OLD.shipment_id,OLD.dispatch_id,OLD.courier_staff_id,
        OLD.amount,OLD.currency,OLD.method,OLD.receipt_reference,OLD.note,OLD.collected_at,OLD.recorded_by,OLD.operation_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR (OLD.received_at IS NOT NULL AND ROW(NEW.received_at,NEW.received_by,NEW.counted_amount,NEW.difference_reason)
      IS DISTINCT FROM ROW(OLD.received_at,OLD.received_by,OLD.counted_amount,OLD.difference_reason))
  OR (OLD.handed_over_at IS NOT NULL AND ROW(NEW.handed_over_at,NEW.handed_over_by,NEW.handover_note)
      IS DISTINCT FROM ROW(OLD.handed_over_at,OLD.handed_over_by,OLD.handover_note))
 THEN RAISE EXCEPTION 'cash custody transition not allowed'; END IF;
 IF OLD.status='conciliado' THEN
  SELECT e.type,e.payment_id,e.actor_id,e.operation_id INTO ev FROM public.logistics_cash_events e
   WHERE e.laboratory_id=NEW.laboratory_id AND e.custody_id=NEW.id ORDER BY e.seq DESC LIMIT 1;
  IF ev.type IS DISTINCT FROM 'conciliacion_reabierta' OR ev.payment_id IS DISTINCT FROM OLD.payment_id
   OR NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=ev.actor_id AND o.operation_id=ev.operation_id
     AND o.command='reabrirConciliacionEfectivo')
   OR NEW.status IS DISTINCT FROM (CASE WHEN OLD.counted_amount=OLD.amount THEN 'recibido' ELSE 'diferencia' END)
   OR NEW.payment_id IS NOT NULL OR NEW.reconciled_at IS NOT NULL OR NEW.reconciled_by IS NOT NULL
  THEN RAISE EXCEPTION 'cash custody transition not allowed: solo «Reabrir conciliación» saca el efectivo de conciliado'; END IF;
  RETURN NEW;
 END IF;
 IF NOT ((OLD.status='en_custodia' AND NEW.status='entregado') OR (OLD.status='entregado' AND NEW.status IN ('recibido','diferencia'))
         OR (OLD.status IN ('recibido','diferencia') AND NEW.status='conciliado'))
 THEN RAISE EXCEPTION 'cash custody transition not allowed'; END IF;
 IF NEW.status='conciliado' AND NOT EXISTS(SELECT 1 FROM public.payments p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.payment_id
   AND p.customer_id=NEW.customer_id AND p.method='efectivo' AND p.reversed_at IS NULL)
 THEN RAISE EXCEPTION 'PAGO_NO_VALIDO: solo un pago en efectivo vigente del mismo cliente concilia el efectivo'; END IF;
 RETURN NEW;
END $$;

-- Mientras el efectivo esté conciliado con un pago, ese pago no se reversa: primero se reabre la conciliación (AUD-02).
CREATE FUNCTION public.guard_payment_cash_reconciled() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.logistics_cash_custody x
   WHERE x.laboratory_id=NEW.laboratory_id AND x.payment_id=NEW.id AND x.status='conciliado')
 THEN RAISE EXCEPTION 'EFECTIVO_CONCILIADO: el pago concilia efectivo de Caja; primero se reabre la conciliación'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payment_cash_reconciled() FROM PUBLIC;
CREATE TRIGGER guard_payment_cash_reconciled BEFORE UPDATE OF reversed_at ON public.payments FOR EACH ROW EXECUTE FUNCTION public.guard_payment_cash_reconciled();

-- ── 2. AUD-15 · Prefijo propio de las notas de crédito de CxC ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.credit_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='NCR-'||lpad(NEW.credit_number::text,greatest(5,length(NEW.credit_number::text)),'0'); RETURN NEW; END $$;

-- ── 3. H-88 · Coherencia de las aplicaciones de CxC en la base ──────────────────────────────────────────────────────────────
-- Como 024 más: el pago y el cargo son del mismo cliente, y un pago reversado no conserva aplicaciones netas (su reverso las
-- restituye todas, en la misma transacción que lo marca). Se comprueba al cierre de la transacción o al adelantarlo con
-- SET CONSTRAINTS ... IMMEDIATE (comprobarSaldos).
CREATE OR REPLACE FUNCTION public.check_application_balances() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE applied numeric; credited numeric; ch record; pay record;
BEGIN
 SELECT c.amount,c.customer_id INTO ch FROM public.charges c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.charge_id;
 SELECT p.amount,p.customer_id,p.reversed_at INTO pay FROM public.payments p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.payment_id;
 IF ch.customer_id IS DISTINCT FROM pay.customer_id THEN RAISE EXCEPTION 'SALDO_INVALIDO: el pago y el cargo son de clientes distintos'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.charge_id=NEW.charge_id;
 SELECT coalesce(sum(x.amount),0) INTO credited FROM public.charge_credits x WHERE x.laboratory_id=NEW.laboratory_id AND x.charge_id=NEW.charge_id;
 IF applied+credited>ch.amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: aplicación excede el saldo del cargo'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.payment_id=NEW.payment_id;
 IF applied>pay.amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: aplicación excede el importe del pago'; END IF;
 IF pay.reversed_at IS NOT NULL AND applied<>0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: el pago está reversado'; END IF;
 RETURN NULL;
END $$;

-- ── 4. AUD-09 · Nadie se concede a sí mismo la facultad de pago manual ──────────────────────────────────────────────────────
-- El cambio de la concesión (manual_payment_grant_events, 004) no puede tener como destino un contexto de quien lo registra,
-- salvo que la regla esté apagada en la versión vigente de «facultades.pago_manual» (sin versión guardada: encendida).
CREATE FUNCTION public.guard_manual_grant_self() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_contexts c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.target_context_id AND c.user_id=NEW.actor_id)
  AND coalesce((SELECT v.payload->>'prohibir_autoconcesion' FROM public.settings_current s
     JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
     WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='facultades.pago_manual'),'true')<>'false'
 THEN RAISE EXCEPTION 'AUTOCONCESION_NO_PERMITIDA: nadie se concede ni se retira a sí mismo la facultad de pago manual'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_manual_grant_self() FROM PUBLIC;
CREATE TRIGGER guard_manual_grant_self BEFORE INSERT ON public.manual_payment_grant_events FOR EACH ROW EXECUTE FUNCTION public.guard_manual_grant_self();

INSERT INTO public.commands(name) VALUES ('reabrirConciliacionEfectivo'),('guardarReglaAutoconcesionPago');
