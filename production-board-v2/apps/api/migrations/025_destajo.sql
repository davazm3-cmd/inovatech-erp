-- 025: destajo y nómina productiva (Producción → Destajo; Finanzas → Nómina productiva; Configuración → Nómina por
-- destajo). Contrato de partida: src/contracts/payroll.contract.md y REPORTE_ARQUITECTURA_ERP R3. Reglas:
--  · Una PARTICIPACIÓN es un hecho ligado a la visita de la UP a una estación = el evento `salida` del nodo
--    (production_unit_events). Nace sola desde el tablero cuando el evento trae data.participacion (disparador de esta
--    migración) o se registra después (registrarParticipacion). Nunca hay dos por visita (UNIQUE source_event_id).
--    El responsable es quien ejecutó; quien captura queda como actor de la versión.
--  · Libro append-only: cada corrección (incluida la anulación y el cambio de evidencia) es una versión nueva con
--    motivo; nada se edita ni se borra. Una participación LIQUIDADA (pagable en la corrida vigente de un periodo
--    aprobado o pagado) ya no se corrige: la diferencia se registra como ajuste del periodo abierto.
--  · Si la participación enviada por el tablero no se puede materializar, el evento NO falla: queda en cuarentena con
--    el error y un aviso, y la visita puede registrarse a mano.
--  · Tarifas, multiplicadores, reglas de pago, bonos y penalizaciones son configuración versionada con fecha de
--    vigencia (ámbitos destajo.* en settings_versions; esquemas en src/ajustes/destajo.js). Se aplica la versión
--    vigente a la FECHA DEL TRABAJO. Sin tarifa o sin configuración vigente la participación es una INCIDENCIA del
--    cálculo (nunca tarifa cero por omisión) y el periodo no se aprueba.
--  · Montos numeric con signo explícito (sin recorte a cero); redondeo por línea según configuración.
--  · Nómina: un solo periodo en curso (abierto o en revisión). abierto → en_revision → aprobado → pagado;
--    en_revision → abierto (reapertura con motivo). Cada cálculo es una corrida inmutable y el periodo apunta a la
--    vigente; solo se calcula un periodo abierto. Un periodo incluye toda participación con fecha de trabajo hasta su
--    fecha final que no esté liquidada (las tardías pasan al siguiente). Aprobado = inmutable. El pago es un registro
--    manual por empleado (sin integración bancaria ni timbrado); el periodo queda pagado al pagar a todos los que
--    tienen total positivo. Sin reglas fiscales (AGENTS.md:15).

-- 1. Participaciones (identidad del hecho). `revision` = versión vigente (concurrencia optimista).
CREATE TABLE public.piecework_participations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 participation_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 unit_id uuid NOT NULL, order_id uuid NOT NULL, work_id uuid NOT NULL, line_id uuid NOT NULL,
 route_id uuid NOT NULL, route_version integer NOT NULL, node_ordinal integer NOT NULL, station_id uuid NOT NULL,
 source_event_id uuid NOT NULL,
 visit_number integer NOT NULL CHECK(visit_number>0),
 work_at timestamptz NOT NULL,
 priority text NOT NULL CHECK(priority IN ('normal','alta','urgente')),
 origin text NOT NULL CHECK(origin IN ('tablero','registro')),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,participation_number), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,source_event_id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,line_id) REFERENCES public.production_lines(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id,route_version,node_ordinal) REFERENCES public.route_nodes(laboratory_id,route_id,version,ordinal),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,source_event_id) REFERENCES public.production_unit_events(laboratory_id,id)
);
CREATE INDEX piecework_participations_unit ON public.piecework_participations(laboratory_id,unit_id);
CREATE INDEX piecework_participations_work_at ON public.piecework_participations(laboratory_id,work_at);
CREATE FUNCTION public.participation_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='PAR-'||lpad(NEW.participation_number::text,greatest(5,length(NEW.participation_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.participation_code() FROM PUBLIC;
CREATE TRIGGER participation_code BEFORE INSERT ON public.piecework_participations FOR EACH ROW EXECUTE FUNCTION public.participation_code();
CREATE FUNCTION public.guard_piecework_participation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'participations are not deleted'; END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.participation_number,NEW.code,NEW.unit_id,NEW.order_id,NEW.work_id,NEW.line_id,NEW.route_id,NEW.route_version,
   NEW.node_ordinal,NEW.station_id,NEW.source_event_id,NEW.visit_number,NEW.work_at,NEW.priority,NEW.origin,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.participation_number,OLD.code,OLD.unit_id,OLD.order_id,OLD.work_id,OLD.line_id,OLD.route_id,OLD.route_version,
   OLD.node_ordinal,OLD.station_id,OLD.source_event_id,OLD.visit_number,OLD.work_at,OLD.priority,OLD.origin,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'participation identity is immutable; revision increases by one'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_piecework_participation() FROM PUBLIC;
CREATE TRIGGER guard_piecework_participation BEFORE UPDATE OR DELETE ON public.piecework_participations FOR EACH ROW EXECUTE FUNCTION public.guard_piecework_participation();

-- 2. Versiones inmutables del contenido. Colaboradores: [{staff_id, percent}] (porcentaje del monto de la estación;
--    el responsable recibe el resto). Marcas: hechos que activan bonos o penalizaciones configurados.
CREATE TABLE public.piecework_participation_versions (
 laboratory_id uuid NOT NULL, participation_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 responsible_staff_id uuid NOT NULL,
 collaborators jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(collaborators)='array' AND jsonb_array_length(collaborators)<=10),
 complexity text CHECK(complexity IS NULL OR complexity IN ('simple','media','alta')),
 evidence_declared boolean NOT NULL,
 completeness text NOT NULL CHECK(completeness IN ('completa','parcial')),
 units numeric(12,4) NOT NULL CHECK(units>0),
 work_minutes integer CHECK(work_minutes IS NULL OR work_minutes BETWEEN 0 AND 10000),
 marks text[] NOT NULL DEFAULT '{}' CHECK(marks <@ ARRAY['bono_calidad','penalizacion_retrabajo','penalizacion_nc']::text[] AND cardinality(marks)<=3),
 voided boolean NOT NULL DEFAULT false,
 source text NOT NULL CHECK(source IN ('tablero','registro','correccion','evidencia')),
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL, operation_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(source='tablero' OR reason IS NOT NULL), CHECK(source<>'tablero' OR revision=1),
 PRIMARY KEY(laboratory_id,participation_id,revision),
 FOREIGN KEY(laboratory_id,participation_id) REFERENCES public.piecework_participations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,responsible_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX piecework_versions_responsible ON public.piecework_participation_versions(laboratory_id,responsible_staff_id);
CREATE TRIGGER immutable_piecework_version BEFORE UPDATE OR DELETE ON public.piecework_participation_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
ALTER TABLE public.piecework_participations ADD FOREIGN KEY(laboratory_id,id,revision)
 REFERENCES public.piecework_participation_versions(laboratory_id,participation_id,revision) DEFERRABLE INITIALLY DEFERRED;

-- 3. Cuarentena: participación enviada por el tablero que no se pudo materializar (el evento de salida no falla).
CREATE TABLE public.piecework_quarantine (
 laboratory_id uuid NOT NULL, event_id uuid NOT NULL, unit_id uuid NOT NULL,
 error text NOT NULL CHECK(length(btrim(error)) BETWEEN 1 AND 500),
 payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,event_id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES public.production_unit_events(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id)
);
CREATE INDEX piecework_quarantine_unit ON public.piecework_quarantine(laboratory_id,unit_id);
CREATE TRIGGER immutable_piecework_quarantine BEFORE UPDATE OR DELETE ON public.piecework_quarantine FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 4. Nómina productiva: periodos, corridas de cálculo, líneas por empleado, ajustes manuales y pagos.
CREATE TABLE public.payroll_periods (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 period_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),
 starts_on date NOT NULL, ends_on date NOT NULL, CHECK(ends_on>=starts_on AND ends_on-starts_on<=62),
 status text NOT NULL DEFAULT 'abierto' CHECK(status IN ('abierto','en_revision','aprobado','pagado')),
 current_run integer,
 opened_by uuid NOT NULL, opened_operation uuid NOT NULL, opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 review_by uuid, review_at timestamptz, approved_by uuid, approved_at timestamptz, paid_at timestamptz,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='abierto')=(review_at IS NULL)), CHECK((review_at IS NULL)=(review_by IS NULL)),
 CHECK((status IN ('aprobado','pagado'))=(approved_at IS NOT NULL)), CHECK((approved_at IS NULL)=(approved_by IS NULL)),
 CHECK((status='pagado')=(paid_at IS NOT NULL)), CHECK(status='abierto' OR current_run IS NOT NULL),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,period_number), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,opened_by,opened_operation) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,review_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,approved_by) REFERENCES public.users(laboratory_id,id)
);
-- Un solo periodo en curso por laboratorio (los demás están aprobados o pagados).
CREATE UNIQUE INDEX payroll_periods_en_curso ON public.payroll_periods(laboratory_id) WHERE status IN ('abierto','en_revision');
CREATE INDEX payroll_periods_dates ON public.payroll_periods(laboratory_id,ends_on);
CREATE FUNCTION public.payroll_period_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 -- Periodos consecutivos sin traslape: el nuevo empieza después del último registrado.
 IF EXISTS(SELECT 1 FROM public.payroll_periods p WHERE p.laboratory_id=NEW.laboratory_id AND p.ends_on>=NEW.starts_on)
 THEN RAISE EXCEPTION 'PERIODO_TRASLAPADO: el periodo debe empezar después del último registrado'; END IF;
 NEW.code:='NOM-'||lpad(NEW.period_number::text,greatest(4,length(NEW.period_number::text)),'0');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.payroll_period_code() FROM PUBLIC;
CREATE TRIGGER payroll_period_code BEFORE INSERT ON public.payroll_periods FOR EACH ROW EXECUTE FUNCTION public.payroll_period_code();
CREATE FUNCTION public.guard_payroll_period() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'payroll periods are not deleted'; END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.period_number,NEW.code,NEW.label,NEW.starts_on,NEW.ends_on,NEW.opened_by,NEW.opened_operation,NEW.opened_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.period_number,OLD.code,OLD.label,OLD.starts_on,OLD.ends_on,OLD.opened_by,OLD.opened_operation,OLD.opened_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT ((NEW.status=OLD.status AND OLD.status IN ('abierto','en_revision','aprobado'))
       OR (OLD.status='abierto' AND NEW.status='en_revision')
       OR (OLD.status='en_revision' AND NEW.status IN ('abierto','aprobado'))
       OR (OLD.status='aprobado' AND NEW.status='pagado'))
  -- La corrida vigente solo cambia con el periodo abierto (recalcular); aprobado = inmutable.
  OR (NEW.current_run IS DISTINCT FROM OLD.current_run AND NOT (OLD.status='abierto' AND NEW.status='abierto'))
  OR (OLD.status IN ('aprobado','pagado') AND ROW(NEW.review_by,NEW.review_at,NEW.approved_by,NEW.approved_at)
      IS DISTINCT FROM ROW(OLD.review_by,OLD.review_at,OLD.approved_by,OLD.approved_at))
 THEN RAISE EXCEPTION 'payroll period transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_period() FROM PUBLIC;
CREATE TRIGGER guard_payroll_period BEFORE UPDATE OR DELETE ON public.payroll_periods FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_period();

-- Corrida de cálculo: qué configuración había (revisión máxima por ámbito) y el resultado agregado.
CREATE TABLE public.payroll_runs (
 laboratory_id uuid NOT NULL, period_id uuid NOT NULL, run integer NOT NULL CHECK(run>0),
 settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object'),
 participations integer NOT NULL CHECK(participations>=0), payable integer NOT NULL CHECK(payable>=0),
 excluded integer NOT NULL CHECK(excluded>=0), incidents integer NOT NULL CHECK(incidents>=0),
 lines integer NOT NULL CHECK(lines>=0), total numeric(14,4) NOT NULL,
 calculated_by uuid NOT NULL, operation_id uuid NOT NULL, calculated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(participations=payable+excluded+incidents),
 PRIMARY KEY(laboratory_id,period_id,run),
 FOREIGN KEY(laboratory_id,period_id) REFERENCES public.payroll_periods(laboratory_id,id),
 FOREIGN KEY(laboratory_id,calculated_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_payroll_run BEFORE UPDATE OR DELETE ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
ALTER TABLE public.payroll_periods ADD FOREIGN KEY(laboratory_id,id,current_run) REFERENCES public.payroll_runs(laboratory_id,period_id,run);

-- Cada participación considerada en una corrida: pagable, excluida (regla de pago) o incidencia (sin tarifa…).
CREATE TABLE public.payroll_run_items (
 laboratory_id uuid NOT NULL, period_id uuid NOT NULL, run integer NOT NULL,
 participation_id uuid NOT NULL, participation_revision integer NOT NULL,
 work_date date NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('pagable','excluida','incidencia')),
 reason text CHECK(reason IS NULL OR reason ~ '^[A-Z][A-Z_]{2,40}$'),
 detail text CHECK(detail IS NULL OR length(detail)<=500),
 settings jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(settings)='object'),
 rate numeric(14,4), multiplier numeric(8,4), station_amount numeric(14,4),
 complexity text CHECK(complexity IS NULL OR complexity IN ('simple','media','alta')),
 CHECK((outcome='pagable')=(reason IS NULL)),
 CHECK(outcome<>'pagable' OR (rate IS NOT NULL AND multiplier IS NOT NULL AND station_amount IS NOT NULL)),
 PRIMARY KEY(laboratory_id,period_id,run,participation_id),
 FOREIGN KEY(laboratory_id,period_id,run) REFERENCES public.payroll_runs(laboratory_id,period_id,run),
 FOREIGN KEY(laboratory_id,participation_id,participation_revision) REFERENCES public.piecework_participation_versions(laboratory_id,participation_id,revision)
);
CREATE INDEX payroll_run_items_participation ON public.payroll_run_items(laboratory_id,participation_id);
CREATE TRIGGER immutable_payroll_run_item BEFORE UPDATE OR DELETE ON public.payroll_run_items FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Línea de destajo por persona: trazable a la participación y a la versión de configuración aplicada.
CREATE TABLE public.payroll_lines (
 laboratory_id uuid NOT NULL, period_id uuid NOT NULL, run integer NOT NULL, participation_id uuid NOT NULL, staff_id uuid NOT NULL,
 role text NOT NULL CHECK(role IN ('responsable','colaborador')),
 share_pct numeric(7,4) NOT NULL CHECK(share_pct>=0 AND share_pct<=100),
 gross numeric(14,4) NOT NULL,
 adjustments jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(adjustments)='array'),
 adjustment_pct numeric(9,4) NOT NULL DEFAULT 0,
 amount numeric(14,4) NOT NULL,
 rounding text NOT NULL CHECK(rounding IN ('exacto','centavo','entero','decena')),
 PRIMARY KEY(laboratory_id,period_id,run,participation_id,staff_id),
 FOREIGN KEY(laboratory_id,period_id,run,participation_id) REFERENCES public.payroll_run_items(laboratory_id,period_id,run,participation_id),
 FOREIGN KEY(laboratory_id,staff_id) REFERENCES public.staff_members(laboratory_id,id)
);
CREATE INDEX payroll_lines_staff ON public.payroll_lines(laboratory_id,period_id,run,staff_id);
CREATE TRIGGER immutable_payroll_line BEFORE UPDATE OR DELETE ON public.payroll_lines FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Ajuste manual (bono o descuento) por empleado y periodo, con signo y motivo. Una corrección es otro ajuste.
CREATE TABLE public.payroll_adjustments (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, period_id uuid NOT NULL, staff_id uuid NOT NULL,
 amount numeric(14,4) NOT NULL CHECK(amount<>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,period_id) REFERENCES public.payroll_periods(laboratory_id,id),
 FOREIGN KEY(laboratory_id,staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX payroll_adjustments_period ON public.payroll_adjustments(laboratory_id,period_id,staff_id);
CREATE TRIGGER immutable_payroll_adjustment BEFORE UPDATE OR DELETE ON public.payroll_adjustments FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Pago registrado (manual; el importe es el total aprobado calculado por el servidor). Uno por empleado y periodo.
CREATE TABLE public.payroll_payments (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 payment_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 period_id uuid NOT NULL, staff_id uuid NOT NULL,
 amount numeric(14,4) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 paid_on date NOT NULL, method text NOT NULL CHECK(method IN ('transferencia','efectivo')),
 reference text CHECK(reference IS NULL OR length(btrim(reference)) BETWEEN 1 AND 120),
 recorded_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,payment_number), UNIQUE(laboratory_id,folio), UNIQUE(laboratory_id,period_id,staff_id),
 FOREIGN KEY(laboratory_id,period_id) REFERENCES public.payroll_periods(laboratory_id,id),
 FOREIGN KEY(laboratory_id,staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX payroll_payments_recent ON public.payroll_payments(laboratory_id,created_at DESC,id DESC);
CREATE FUNCTION public.payroll_payment_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='PN-'||lpad(NEW.payment_number::text,greatest(5,length(NEW.payment_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.payroll_payment_folio() FROM PUBLIC;
CREATE TRIGGER payroll_payment_folio BEFORE INSERT ON public.payroll_payments FOR EACH ROW EXECUTE FUNCTION public.payroll_payment_folio();
CREATE TRIGGER immutable_payroll_payment BEFORE UPDATE OR DELETE ON public.payroll_payments FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Estado del periodo exigido por la base para cada escritura (repite las transiciones del módulo).
CREATE FUNCTION public.guard_payroll_write() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st text;
BEGIN
 SELECT p.status INTO st FROM public.payroll_periods p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.period_id;
 IF TG_TABLE_NAME IN ('payroll_runs','payroll_run_items','payroll_lines') AND st IS DISTINCT FROM 'abierto'
 THEN RAISE EXCEPTION 'PERIODO_NO_ABIERTO: solo se calcula un periodo abierto'; END IF;
 IF TG_TABLE_NAME='payroll_adjustments' AND (st IS NULL OR st NOT IN ('abierto','en_revision'))
 THEN RAISE EXCEPTION 'PERIODO_CERRADO: los ajustes solo se registran antes de aprobar'; END IF;
 IF TG_TABLE_NAME='payroll_payments' AND st IS DISTINCT FROM 'aprobado'
 THEN RAISE EXCEPTION 'PERIODO_NO_APROBADO: solo se paga un periodo aprobado'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_write() FROM PUBLIC;
CREATE TRIGGER guard_payroll_write BEFORE INSERT ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_write();
CREATE TRIGGER guard_payroll_write BEFORE INSERT ON public.payroll_run_items FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_write();
CREATE TRIGGER guard_payroll_write BEFORE INSERT ON public.payroll_lines FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_write();
CREATE TRIGGER guard_payroll_write BEFORE INSERT ON public.payroll_adjustments FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_write();
CREATE TRIGGER guard_payroll_write BEFORE INSERT ON public.payroll_payments FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_write();

-- 5. Validación de cada versión de participación (también protege las escrituras del disparador del tablero):
--    colaboradores existentes, sin repetir, distintos del responsable, porcentajes 0–100 con suma ≤ 100; y ninguna
--    corrección sobre una participación liquidada.
CREATE FUNCTION public.guard_piecework_version() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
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
 IF NEW.revision>1 AND EXISTS(SELECT 1 FROM public.payroll_run_items i
   JOIN public.payroll_periods p ON (p.laboratory_id,p.id,p.current_run)=(i.laboratory_id,i.period_id,i.run)
   WHERE i.laboratory_id=NEW.laboratory_id AND i.participation_id=NEW.participation_id AND i.outcome='pagable' AND p.status IN ('aprobado','pagado'))
 THEN RAISE EXCEPTION 'PARTICIPACION_LIQUIDADA: la participación ya forma parte de un periodo aprobado'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_piecework_version() FROM PUBLIC;
CREATE TRIGGER guard_piecework_version BEFORE INSERT ON public.piecework_participation_versions FOR EACH ROW EXECUTE FUNCTION public.guard_piecework_version();

-- 6. Materialización desde el tablero: el evento `salida` con data.participacion (contrato de
--    POST /api/v1/produccion/unidades/:id/avance) se vuelve una participación en la misma transacción. Unidades de
--    pago = cantidad del trabajo de la UP; prioridad = la de la orden en ese momento; visita = nº de pasada por el nodo.
--    Un error NO interrumpe el avance: el evento queda en cuarentena con el error y se avisa a destajo.registrar.
CREATE FUNCTION public.destajo_materializar() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE p jsonb:=NEW.data->'participacion'; u record; pid uuid:=gen_random_uuid(); visita integer; prioridad text; cantidad numeric; colabs jsonb;
BEGIN
 BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NEW.from_node IS NULL OR NEW.from_station_id IS NULL THEN
   RAISE EXCEPTION 'participación sin forma de objeto o salida sin nodo de origen';
  END IF;
  SELECT pu.order_id,pu.work_id,pu.line_id,pu.route_id,pu.route_version INTO STRICT u
   FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.id=NEW.unit_id;
  SELECT oa.priority INTO STRICT prioridad FROM public.order_admin oa WHERE oa.laboratory_id=NEW.laboratory_id AND oa.order_id=u.order_id;
  SELECT wv.quantity INTO STRICT cantidad FROM public.works w
   JOIN public.work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   WHERE w.laboratory_id=NEW.laboratory_id AND w.id=u.work_id;
  SELECT count(*)+1 INTO visita FROM public.production_unit_events e
   WHERE e.laboratory_id=NEW.laboratory_id AND e.unit_id=NEW.unit_id AND e.type='salida' AND e.from_node=NEW.from_node AND e.seq<NEW.seq;
  IF jsonb_typeof(coalesce(p->'colaboradores','[]'::jsonb))<>'array' THEN RAISE EXCEPTION 'colaboradores no es una lista'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',x->>'staff_id','percent',x->>'porcentaje') ORDER BY ord),'[]'::jsonb) INTO colabs
   FROM jsonb_array_elements(coalesce(p->'colaboradores','[]'::jsonb)) WITH ORDINALITY AS t(x,ord);
  INSERT INTO public.piecework_participations(laboratory_id,id,unit_id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,
   source_event_id,visit_number,work_at,priority,origin)
  VALUES(NEW.laboratory_id,pid,NEW.unit_id,u.order_id,u.work_id,u.line_id,u.route_id,u.route_version,NEW.from_node,NEW.from_station_id,
   NEW.id,visita,NEW.at,prioridad,'tablero');
  INSERT INTO public.piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,collaborators,complexity,
   evidence_declared,completeness,units,work_minutes,source,actor_id,operation_id)
  VALUES(NEW.laboratory_id,pid,1,(p->>'responsable_staff_id')::uuid,colabs,p->>'complejidad',coalesce((p->>'evidencia')::boolean,false),
   coalesce(p->>'completitud','completa'),cantidad,(p->>'tiempo_min')::integer,'tablero',NEW.actor_id,NEW.operation_id);
 EXCEPTION WHEN others THEN
  INSERT INTO public.piecework_quarantine(laboratory_id,event_id,unit_id,error,payload)
  VALUES(NEW.laboratory_id,NEW.id,NEW.unit_id,left(coalesce(nullif(btrim(SQLERRM),''),'error sin mensaje'),500),coalesce(p,'null'::jsonb));
  INSERT INTO public.notifications(laboratory_id,id,kind,severity,module,title,body,entity,entity_id,audience_permission)
  SELECT NEW.laboratory_id,gen_random_uuid(),'destajo.cuarentena','advertencia','destajo','Participación del tablero no registrada',
   left('La salida de la unidad se registró, pero su participación quedó en cuarentena: '||coalesce(SQLERRM,''),2000),'unidad',NEW.unit_id,'destajo.registrar'
   WHERE NOT EXISTS(SELECT 1 FROM public.notification_rules r WHERE r.laboratory_id=NEW.laboratory_id AND r.kind='destajo.cuarentena' AND NOT r.panel);
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.destajo_materializar() FROM PUBLIC;
CREATE TRIGGER destajo_materializar AFTER INSERT ON public.production_unit_events FOR EACH ROW
 WHEN (NEW.type='salida' AND NEW.data ? 'participacion') EXECUTE FUNCTION public.destajo_materializar();

-- 7. Comandos.
INSERT INTO public.commands(name) VALUES ('registrarParticipacion'),('corregirParticipacion'),('abrirPeriodoNomina'),('calcularPeriodoNomina'),
 ('enviarPeriodoRevision'),('reabrirPeriodoNomina'),('registrarAjusteNomina'),('aprobarPeriodoNomina'),('registrarPagoNomina');

-- 8. Privilegios del runtime (src/privilegios/025_destajo.js).
GRANT SELECT,INSERT ON public.piecework_participations,public.piecework_participation_versions,public.piecework_quarantine,
 public.payroll_periods,public.payroll_runs,public.payroll_run_items,public.payroll_lines,public.payroll_adjustments,public.payroll_payments TO innovatech_api;
GRANT UPDATE(revision) ON public.piecework_participations TO innovatech_api;
GRANT UPDATE(status,current_run,review_by,review_at,approved_by,approved_at,paid_at,revision) ON public.payroll_periods TO innovatech_api;
