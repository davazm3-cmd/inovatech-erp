-- 062 · Destajo y nómina: correcciones, doble pago y centavos (auditoría técnica del 2026-10-06, etapa 3 parte C: H-08, H-27,
-- H-41 y H-89; decisiones AUD-08, AUD-09 y AUD-16 de David del 2026-10-06, docs/ERP-DECISIONES-PENDIENTES.md §4.13).
--  1. H-08 (REQ-03) · un trabajo «parcial» se paga por las unidades hechas: la versión de la participación dice si sus unidades
--     las declaró una persona (units_declared). Un parcial vigente sin unidades declaradas no se guarda (el del tablero, que no
--     trae unidades, queda en cuarentena con el motivo y se registra a mano con sus unidades).
--  2. AUD-08 · las visitas que nacen de un adelanto o de una corrección de ubicación no generan destajo. El flujo marca su
--     evento `salida` (data.origen; un adelanto anterior a 062 se reconoce por data.omitidos) y la base no admite una
--     participación sobre esa visita.
--  3. AUD-08 · regla en la base contra el doble pago: al aprobar un periodo, cada participación pagable de su corrida vigente
--     queda LIQUIDADA en payroll_settlements, cuya llave es la participación. Liquidar dos veces la misma participación es
--     imposible aunque el código fallara (se rechaza la aprobación).
--  4. AUD-08 · un periodo abierto (sin pagos) se cancela con motivo; no cuenta para el traslape y sus participaciones quedan
--     libres para el periodo correcto. Un periodo aprobado no se edita: se corrige con un ajuste en el periodo siguiente, que
--     puede señalar el periodo que corrige (corrects_period_id).
--  5. AUD-08 · un pago equivocado se reversa con motivo (una sola vez, sin borrarlo); el empleado vuelve a tener su pago
--     pendiente y, si el periodo estaba pagado, vuelve a aprobado. Quién puede reversar lo decide la política (AUD-09, código).
--  6. AUD-16 (H-89, DAT-05) · el importe a pagar va siempre en centavos: líneas, ajustes y pagos con 2 decimales como máximo.
-- Lo demás de AUD-09 (cuatro ojos) es política del código: src/dominio/destajo.js y nomina.politica.

-- 1. Unidades declaradas (H-08). Las versiones anteriores quedan sin declarar: un parcial heredado se excluye del cálculo.
ALTER TABLE public.piecework_participation_versions ADD COLUMN units_declared boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.piecework_participation_versions.units_declared IS
 'Las unidades las capturó una persona (062, H-08). Sin declarar, son la cantidad del trabajo y un parcial no se paga.';

-- 3 (antes que la guarda de versiones, que la consulta). Participaciones liquidadas: una sola vez cada una.
CREATE TABLE public.payroll_settlements (
 laboratory_id uuid NOT NULL, participation_id uuid NOT NULL, period_id uuid NOT NULL, run integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,participation_id),
 FOREIGN KEY(laboratory_id,period_id,run,participation_id) REFERENCES public.payroll_run_items(laboratory_id,period_id,run,participation_id)
);
CREATE INDEX payroll_settlements_period ON public.payroll_settlements(laboratory_id,period_id);
CREATE TRIGGER immutable_payroll_settlement BEFORE UPDATE OR DELETE ON public.payroll_settlements FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Lo ya aprobado o pagado antes de 062 (si hubiera una participación liquidada dos veces, esta migración falla y lo dice).
INSERT INTO public.payroll_settlements(laboratory_id,participation_id,period_id,run)
SELECT i.laboratory_id,i.participation_id,i.period_id,i.run FROM public.payroll_run_items i
 JOIN public.payroll_periods p ON (p.laboratory_id,p.id,p.current_run)=(i.laboratory_id,i.period_id,i.run)
 WHERE i.outcome='pagable' AND p.status IN ('aprobado','pagado');

-- Guarda de cada versión (025) + H-08: un parcial vigente exige unidades declaradas. La participación liquidada se lee de
-- payroll_settlements (misma regla que 025, ahora con una sola fuente).
CREATE OR REPLACE FUNCTION public.guard_piecework_version() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE el jsonb; total numeric:=0; seen uuid[]:='{}'; sid uuid;
BEGIN
 FOR el IN SELECT x FROM jsonb_array_elements(NEW.collaborators) AS t(x) LOOP
  IF jsonb_typeof(el)<>'object' OR NOT (el ? 'staff_id') OR NOT (el ? 'percent') OR (SELECT count(*) FROM jsonb_object_keys(el))<>2
   OR jsonb_typeof(el->'staff_id')<>'string' OR jsonb_typeof(el->'percent')<>'string'
   OR (el->>'staff_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   OR (el->>'percent') !~ '^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$'
  THEN RAISE EXCEPTION 'COLABORADOR_INVALIDO: forma o porcentaje inválido'; END IF;
  sid:=(el->>'staff_id')::uuid;
  IF sid=NEW.responsible_staff_id OR sid=ANY(seen) THEN RAISE EXCEPTION 'COLABORADOR_INVALIDO: colaborador repetido o igual al responsable'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.staff_members s WHERE s.laboratory_id=NEW.laboratory_id AND s.id=sid)
  THEN RAISE EXCEPTION 'COLABORADOR_INVALIDO: personal inexistente'; END IF;
  seen:=seen||sid; total:=total+(el->>'percent')::numeric;
 END LOOP;
 IF total>100 THEN RAISE EXCEPTION 'COLABORADOR_INVALIDO: la suma de porcentajes excede 100'; END IF;
 IF NOT NEW.voided AND NEW.completeness='parcial' AND NOT NEW.units_declared
 THEN RAISE EXCEPTION 'UNIDADES_REQUERIDAS: un trabajo parcial se paga por las unidades hechas; regístrelo con sus unidades'; END IF;
 IF NEW.revision>1 AND EXISTS(SELECT 1 FROM public.payroll_settlements s WHERE s.laboratory_id=NEW.laboratory_id AND s.participation_id=NEW.participation_id)
 THEN RAISE EXCEPTION 'PARTICIPACION_LIQUIDADA: la participación ya forma parte de un periodo aprobado'; END IF;
 RETURN NEW;
END $$;

-- 2. Visitas sin destajo (AUD-08). Origen de la visita a partir de los datos de su evento `salida`.
CREATE FUNCTION public.origen_sin_destajo(data jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN data->>'origen' IN ('adelanto','correccion_ubicacion') THEN data->>'origen' WHEN data ? 'omitidos' THEN 'adelanto' END
$$;
REVOKE ALL ON FUNCTION public.origen_sin_destajo(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.origen_sin_destajo(jsonb) TO innovatech_api;
COMMENT ON FUNCTION public.origen_sin_destajo(jsonb) IS
 'adelanto | correccion_ubicacion si la visita (evento salida) nace de un adelanto o de una corrección de ubicación y no genera destajo (062, AUD-08).';
CREATE FUNCTION public.guard_participation_visit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE origen text;
BEGIN
 SELECT public.origen_sin_destajo(e.data) INTO origen FROM public.production_unit_events e WHERE e.laboratory_id=NEW.laboratory_id AND e.id=NEW.source_event_id;
 IF origen IS NOT NULL THEN
  RAISE EXCEPTION 'VISITA_SIN_DESTAJO: la visita nace de %: no genera destajo', CASE origen WHEN 'adelanto' THEN 'un adelanto' ELSE 'una corrección de ubicación' END;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_participation_visit() FROM PUBLIC;
CREATE TRIGGER guard_participation_visit BEFORE INSERT ON public.piecework_participations FOR EACH ROW EXECUTE FUNCTION public.guard_participation_visit();

-- 3. Liquidar al aprobar (solo la transición en revisión → aprobado; volver de pagado a aprobado no liquida otra vez).
CREATE FUNCTION public.payroll_settle_on_approval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE repetida text;
BEGIN
 SELECT x.code INTO repetida FROM public.payroll_run_items i
  JOIN public.payroll_settlements s ON (s.laboratory_id,s.participation_id)=(i.laboratory_id,i.participation_id)
  JOIN public.piecework_participations x ON (x.laboratory_id,x.id)=(i.laboratory_id,i.participation_id)
  WHERE i.laboratory_id=NEW.laboratory_id AND i.period_id=NEW.id AND i.run=NEW.current_run AND i.outcome='pagable'
  ORDER BY x.participation_number LIMIT 1;
 IF repetida IS NOT NULL THEN
  RAISE EXCEPTION 'PARTICIPACION_YA_LIQUIDADA: % ya está liquidada en otro periodo aprobado', repetida;
 END IF;
 -- La llave de payroll_settlements es la regla: una aprobación concurrente que llegue segunda falla aquí.
 INSERT INTO public.payroll_settlements(laboratory_id,participation_id,period_id,run)
 SELECT i.laboratory_id,i.participation_id,i.period_id,i.run FROM public.payroll_run_items i
  WHERE i.laboratory_id=NEW.laboratory_id AND i.period_id=NEW.id AND i.run=NEW.current_run AND i.outcome='pagable';
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.payroll_settle_on_approval() FROM PUBLIC;
CREATE TRIGGER payroll_settle_on_approval AFTER UPDATE OF status ON public.payroll_periods FOR EACH ROW
 WHEN (OLD.status='en_revision' AND NEW.status='aprobado') EXECUTE FUNCTION public.payroll_settle_on_approval();

-- 4. Cancelación de un periodo abierto (AUD-08). Un cancelado no tuvo revisión ni necesita corrida.
ALTER TABLE public.payroll_periods
 ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancelled_by uuid, ADD COLUMN cancel_reason text, ADD COLUMN cancel_operation_id uuid,
 DROP CONSTRAINT payroll_periods_status_check, DROP CONSTRAINT payroll_periods_check1, DROP CONSTRAINT payroll_periods_check6,
 ADD CONSTRAINT payroll_periods_status_check CHECK(status IN ('abierto','en_revision','aprobado','pagado','cancelado')),
 ADD CONSTRAINT payroll_periods_sin_revision CHECK((status IN ('abierto','cancelado'))=(review_at IS NULL)),
 ADD CONSTRAINT payroll_periods_corrida CHECK(status IN ('abierto','cancelado') OR current_run IS NOT NULL),
 ADD CONSTRAINT payroll_periods_cancelacion CHECK((status='cancelado')=(cancelled_at IS NOT NULL) AND (cancelled_at IS NULL)=(cancelled_by IS NULL)
   AND (cancelled_at IS NULL)=(cancel_reason IS NULL) AND (cancelled_at IS NULL)=(cancel_operation_id IS NULL)),
 ADD CONSTRAINT payroll_periods_motivo_cancelacion CHECK(cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500),
 ADD FOREIGN KEY(laboratory_id,cancelled_by,cancel_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id);
-- Periodos consecutivos sin traslape (025), sin contar los cancelados.
CREATE OR REPLACE FUNCTION public.payroll_period_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.payroll_periods p WHERE p.laboratory_id=NEW.laboratory_id AND p.status<>'cancelado' AND p.ends_on>=NEW.starts_on)
 THEN RAISE EXCEPTION 'PERIODO_TRASLAPADO: el periodo debe empezar después del último registrado'; END IF;
 NEW.code:='NOM-'||lpad(NEW.period_number::text,greatest(4,length(NEW.period_number::text)),'0');
 RETURN NEW;
END $$;

-- 5. Reverso de un pago: columnas que se fijan una sola vez; un solo pago vigente por empleado y periodo.
ALTER TABLE public.payroll_payments
 ADD COLUMN reversed_at timestamptz, ADD COLUMN reversed_by uuid, ADD COLUMN reversal_reason text, ADD COLUMN reversal_operation_id uuid,
 DROP CONSTRAINT payroll_payments_laboratory_id_period_id_staff_id_key,
 ADD CONSTRAINT payroll_payments_reverso CHECK((reversed_at IS NULL)=(reversed_by IS NULL) AND (reversed_at IS NULL)=(reversal_reason IS NULL)
   AND (reversed_at IS NULL)=(reversal_operation_id IS NULL)),
 ADD CONSTRAINT payroll_payments_motivo_reverso CHECK(reversal_reason IS NULL OR length(btrim(reversal_reason)) BETWEEN 1 AND 500),
 ADD FOREIGN KEY(laboratory_id,reversed_by,reversal_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id);
CREATE UNIQUE INDEX payroll_payments_vigente ON public.payroll_payments(laboratory_id,period_id,staff_id) WHERE reversed_at IS NULL;
DROP TRIGGER immutable_payroll_payment ON public.payroll_payments;
CREATE FUNCTION public.guard_payroll_payment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'payroll payments are not deleted'; END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.payment_number,NEW.folio,NEW.period_id,NEW.staff_id,NEW.amount,NEW.currency,NEW.paid_on,NEW.method,NEW.reference,
   NEW.recorded_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.payment_number,OLD.folio,OLD.period_id,OLD.staff_id,OLD.amount,OLD.currency,OLD.paid_on,OLD.method,OLD.reference,
   OLD.recorded_by,OLD.operation_id,OLD.created_at)
  OR OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL
 THEN RAISE EXCEPTION 'PAGO_INMUTABLE: un pago no cambia; solo se registra su reverso, una vez'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_payment() FROM PUBLIC;
CREATE TRIGGER guard_payroll_payment BEFORE UPDATE OR DELETE ON public.payroll_payments FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_payment();

-- Transiciones del periodo (025) + cancelar un abierto sin pagos + volver de pagado a aprobado tras reversar un pago.
CREATE OR REPLACE FUNCTION public.guard_payroll_period() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'payroll periods are not deleted'; END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.period_number,NEW.code,NEW.label,NEW.starts_on,NEW.ends_on,NEW.opened_by,NEW.opened_operation,NEW.opened_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.period_number,OLD.code,OLD.label,OLD.starts_on,OLD.ends_on,OLD.opened_by,OLD.opened_operation,OLD.opened_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT ((NEW.status=OLD.status AND OLD.status IN ('abierto','en_revision','aprobado'))
       OR (OLD.status='abierto' AND NEW.status IN ('en_revision','cancelado'))
       OR (OLD.status='en_revision' AND NEW.status IN ('abierto','aprobado'))
       OR (OLD.status='aprobado' AND NEW.status='pagado')
       OR (OLD.status='pagado' AND NEW.status='aprobado'))
  -- La corrida vigente solo cambia con el periodo abierto (recalcular); aprobado = inmutable.
  OR (NEW.current_run IS DISTINCT FROM OLD.current_run AND NOT (OLD.status='abierto' AND NEW.status='abierto'))
  OR (OLD.status IN ('aprobado','pagado') AND ROW(NEW.review_by,NEW.review_at,NEW.approved_by,NEW.approved_at)
      IS DISTINCT FROM ROW(OLD.review_by,OLD.review_at,OLD.approved_by,OLD.approved_at))
  -- Los datos de la cancelación se escriben una vez, al cancelar.
  OR (ROW(NEW.cancelled_at,NEW.cancelled_by,NEW.cancel_reason,NEW.cancel_operation_id)
      IS DISTINCT FROM ROW(OLD.cancelled_at,OLD.cancelled_by,OLD.cancel_reason,OLD.cancel_operation_id) AND NOT (OLD.status='abierto' AND NEW.status='cancelado'))
 THEN RAISE EXCEPTION 'payroll period transition not allowed'; END IF;
 IF NEW.status='cancelado' AND EXISTS(SELECT 1 FROM public.payroll_payments pp WHERE pp.laboratory_id=NEW.laboratory_id AND pp.period_id=NEW.id)
 THEN RAISE EXCEPTION 'PERIODO_CON_PAGOS: un periodo con pagos no se cancela'; END IF;
 IF OLD.status='pagado' AND NEW.status='aprobado' AND NOT EXISTS(SELECT 1 FROM public.payroll_payments pp
   WHERE pp.laboratory_id=NEW.laboratory_id AND pp.period_id=NEW.id AND pp.reversed_at IS NOT NULL AND pp.reversed_at>=OLD.paid_at)
 THEN RAISE EXCEPTION 'payroll period transition not allowed: un periodo pagado vuelve a aprobado solo al reversar un pago'; END IF;
 RETURN NEW;
END $$;

-- 4 (cont.). Ajuste que corrige un periodo aprobado o pagado anterior (opcional; el motivo sigue siendo obligatorio).
ALTER TABLE public.payroll_adjustments ADD COLUMN corrects_period_id uuid,
 ADD CONSTRAINT payroll_adjustments_corrige_otro CHECK(corrects_period_id IS DISTINCT FROM period_id),
 ADD FOREIGN KEY(laboratory_id,corrects_period_id) REFERENCES public.payroll_periods(laboratory_id,id);
CREATE FUNCTION public.guard_payroll_adjustment_correction() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.corrects_period_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.payroll_periods c
   JOIN public.payroll_periods p ON (p.laboratory_id,p.id)=(NEW.laboratory_id,NEW.period_id)
   WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.corrects_period_id AND c.status IN ('aprobado','pagado') AND c.ends_on<p.starts_on)
 THEN RAISE EXCEPTION 'CORRECCION_INVALIDA: un ajuste corrige un periodo aprobado o pagado anterior a este'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_adjustment_correction() FROM PUBLIC;
CREATE TRIGGER guard_payroll_adjustment_correction BEFORE INSERT ON public.payroll_adjustments FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_adjustment_correction();

-- 6. Centavos (AUD-16): lo que se paga y lo que lo compone.
ALTER TABLE public.payroll_lines ADD CONSTRAINT payroll_lines_centavos CHECK(amount=round(amount,2));
ALTER TABLE public.payroll_adjustments ADD CONSTRAINT payroll_adjustments_centavos CHECK(amount=round(amount,2));
ALTER TABLE public.payroll_payments ADD CONSTRAINT payroll_payments_centavos CHECK(amount=round(amount,2));

-- 7. Comandos.
INSERT INTO public.commands(name) VALUES ('cancelarPeriodoNomina'),('reversarPagoNomina');

-- 8. Privilegios del runtime (src/privilegios/062_correcciones_destajo_nomina.js): lee las liquidaciones (las escribe solo el
--    disparador de aprobación) y escribe la cancelación y el reverso en sus columnas, limitadas por sus guardas.
GRANT SELECT ON public.payroll_settlements TO innovatech_api;
GRANT UPDATE(cancelled_at,cancelled_by,cancel_reason,cancel_operation_id) ON public.payroll_periods TO innovatech_api;
GRANT UPDATE(reversed_at,reversed_by,reversal_reason,reversal_operation_id) ON public.payroll_payments TO innovatech_api;
