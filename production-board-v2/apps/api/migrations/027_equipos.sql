-- 027: Equipos del laboratorio (Equipos → Catálogo, Ficha técnica, Mantenimiento, Uso real, Alertas, Historial,
-- Bloqueos, Vida útil y Financiero; Inventarios → Equipos y mantenimiento).
-- Reglas:
--  (1) El estado operativo del equipo es DERIVADO, nunca un campo editable: retirado (baja lógica) > bloqueado
--      (bloqueo vigente) > fallando (orden correctiva abierta por falla) > mantenimiento (orden en proceso) >
--      disponible. Así no hay estados contradictorios entre catálogo, órdenes y bloqueos.
--  (2) Mantenimiento: planes preventivos con periodicidad configurable por equipo (días, semanas o meses) y umbrales
--      de uso opcionales; órdenes de trabajo preventivas o correctivas con transiciones declaradas y repetidas por
--      disparador; cerrar exige resolución (y evidencia adjunta si la configuración `equipos.mantenimiento` lo pide).
--      Las refacciones y costos son líneas append-only (texto, cantidad, importe opcional); un error se corrige con
--      una línea de anulación (contramovimiento), nunca editando. Equipos NO mueve existencias de Inventarios.
--  (3) Historial append-only (equipment_events): cada comando deja su hecho con actor y operación.
--  (4) Uso real: registro manual explícito de horas y ciclos (append-only, ajustes con motivo). Lo que se deriva de
--      producción (salidas de UP de la estación asignada) se calcula en la consulta desde production_unit_events.
--  (5) Bloqueo: equipo fuera de servicio que bloquea su estación durante una vigencia; las UP afectadas se calculan
--      en la consulta. El bloqueo es INFORMATIVO: no impide avanzar UP en el tablero (cambio pendiente en dominio/flujo).
--  (6) Vida útil y montos: sin reglas fiscales ni depreciación contable. Las estimaciones son operativas y usan la
--      configuración versionada `equipos.vida_util`; los importes solo se proyectan con permiso económico.

-- 1. Equipos (datos maestros con revisión). El tipo es un elemento del catálogo técnico `tipos_equipo`.
CREATE TABLE public.equipment (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{1,39}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
 type_catalog text NOT NULL GENERATED ALWAYS AS ('tipos_equipo') STORED,
 type_code text NOT NULL,
 site_id uuid, station_id uuid, responsible_staff_id uuid,
 location text CHECK(location IS NULL OR length(btrim(location)) BETWEEN 1 AND 200),
 brand text CHECK(brand IS NULL OR length(btrim(brand)) BETWEEN 1 AND 120),
 model text CHECK(model IS NULL OR length(btrim(model)) BETWEEN 1 AND 120),
 serial_number text CHECK(serial_number IS NULL OR length(btrim(serial_number)) BETWEEN 1 AND 120),
 supplier text CHECK(supplier IS NULL OR length(btrim(supplier)) BETWEEN 1 AND 160),
 purchase_date date, installation_date date, warranty_end date,
 acquisition_cost numeric(14,2) CHECK(acquisition_cost IS NULL OR acquisition_cost>=0),
 useful_life_years integer CHECK(useful_life_years IS NULL OR useful_life_years BETWEEN 1 AND 50),
 wear_level text CHECK(wear_level IS NULL OR wear_level IN ('bajo','moderado','alto')),
 wear_assessed_at timestamptz, wear_note text CHECK(wear_note IS NULL OR length(btrim(wear_note)) BETWEEN 1 AND 1000),
 replacement_target_date date, replacement_note text CHECK(replacement_note IS NULL OR length(btrim(replacement_note)) BETWEEN 1 AND 1000),
 notes text CHECK(notes IS NULL OR length(notes)<=2000),
 retired_at timestamptz, retired_by uuid, retirement_reason text,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((retired_at IS NULL AND retired_by IS NULL AND retirement_reason IS NULL)
  OR (retired_at IS NOT NULL AND retired_by IS NOT NULL AND length(btrim(retirement_reason)) BETWEEN 1 AND 500)),
 CHECK(installation_date IS NULL OR purchase_date IS NULL OR installation_date>=purchase_date),
 CHECK((wear_level IS NULL)=(wear_assessed_at IS NULL)),
 PRIMARY KEY(laboratory_id,id), CONSTRAINT equipment_code_unique UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,type_catalog,type_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,responsible_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,retired_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX equipment_station ON public.equipment(laboratory_id,station_id) WHERE station_id IS NOT NULL;
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.equipment FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 2. Planes de mantenimiento preventivo. Periodicidad configurable por plan; el próximo servicio se guarda (se
--    recalcula al cerrar una orden preventiva y se reprograma con motivo). Checklist: [{id,label}] validado por la app.
CREATE TABLE public.equipment_maintenance_plans (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, equipment_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 frequency_unit text NOT NULL CHECK(frequency_unit IN ('dias','semanas','meses')),
 frequency_value integer NOT NULL CHECK(frequency_value BETWEEN 1 AND 1000),
 cycles_threshold integer CHECK(cycles_threshold IS NULL OR cycles_threshold>0),
 hours_threshold numeric(12,2) CHECK(hours_threshold IS NULL OR hours_threshold>0),
 checklist jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(checklist)='array' AND jsonb_array_length(checklist)<=40),
 last_done_on date, next_due_on date NOT NULL,
 -- Instante del cierre del último servicio: el uso del mismo día registrado después del servicio cuenta para el siguiente periodo.
 last_service_at timestamptz, CHECK(last_service_at IS NULL OR last_done_on IS NOT NULL),
 active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,id), CONSTRAINT equipment_plans_name_unique UNIQUE(laboratory_id,equipment_id,name),
 FOREIGN KEY(laboratory_id,equipment_id) REFERENCES public.equipment(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.equipment_maintenance_plans FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 3. Órdenes de trabajo de mantenimiento. Folio visible OTM-#### derivado de la identidad. Transiciones:
--    abierta → en_proceso | cerrada | cancelada; en_proceso → cerrada | cancelada. Cerrada y cancelada son terminales.
CREATE TABLE public.equipment_work_orders (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 wo_number bigint GENERATED ALWAYS AS IDENTITY,
 code text NOT NULL GENERATED ALWAYS AS ('OTM-'||lpad(wo_number::text,greatest(4,length(wo_number::text)),'0')) STORED,
 equipment_id uuid NOT NULL, plan_id uuid,
 kind text NOT NULL CHECK(kind IN ('preventivo','correctivo')),
 origin text NOT NULL CHECK(origin IN ('plan','falla','incidencia','manual')),
 severity text CHECK(severity IS NULL OR severity IN ('alta','media','baja')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 description text CHECK(description IS NULL OR length(description)<=4000),
 scheduled_for date, assigned_staff_id uuid, reported_by_staff_id uuid,
 checklist jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(checklist)='array' AND jsonb_array_length(checklist)<=40),
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','en_proceso','cerrada','cancelada')),
 started_at timestamptz, started_by uuid,
 checklist_results jsonb CHECK(checklist_results IS NULL OR jsonb_typeof(checklist_results)='array'),
 resolution text CHECK(resolution IS NULL OR length(btrim(resolution)) BETWEEN 1 AND 4000),
 closed_at timestamptz, closed_by uuid, closed_on date,
 cancel_reason text CHECK(cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500),
 cancelled_at timestamptz, cancelled_by uuid,
 opened_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK(origin<>'plan' OR plan_id IS NOT NULL), CHECK(plan_id IS NULL OR kind='preventivo'),
 CHECK((kind='preventivo' AND origin IN ('plan','manual')) OR (kind='correctivo' AND origin IN ('falla','incidencia','manual'))),
 CHECK(origin NOT IN ('falla','incidencia') OR severity IS NOT NULL),
 CHECK((status='cerrada')=(closed_at IS NOT NULL AND closed_by IS NOT NULL AND closed_on IS NOT NULL AND resolution IS NOT NULL)),
 CHECK((status='cancelada')=(cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL)),
 CHECK(status IN ('abierta','cancelada') OR started_at IS NOT NULL), CHECK((started_at IS NULL)=(started_by IS NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,wo_number), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,equipment_id) REFERENCES public.equipment(laboratory_id,id),
 FOREIGN KEY(laboratory_id,plan_id) REFERENCES public.equipment_maintenance_plans(laboratory_id,id),
 FOREIGN KEY(laboratory_id,assigned_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reported_by_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,started_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,closed_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,cancelled_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,opened_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX equipment_work_orders_equipment ON public.equipment_work_orders(laboratory_id,equipment_id,created_at DESC);
CREATE INDEX equipment_work_orders_open ON public.equipment_work_orders(laboratory_id,equipment_id) WHERE status IN ('abierta','en_proceso');
-- A lo sumo una orden abierta o en proceso por plan preventivo.
CREATE UNIQUE INDEX equipment_work_orders_one_open_per_plan ON public.equipment_work_orders(laboratory_id,plan_id)
 WHERE plan_id IS NOT NULL AND status IN ('abierta','en_proceso');
CREATE FUNCTION public.guard_equipment_work_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.wo_number,NEW.equipment_id,NEW.plan_id,NEW.kind,NEW.origin,NEW.severity,NEW.title,NEW.description,
        NEW.reported_by_staff_id,NEW.checklist,NEW.opened_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.wo_number,OLD.equipment_id,OLD.plan_id,OLD.kind,OLD.origin,OLD.severity,OLD.title,OLD.description,
        OLD.reported_by_staff_id,OLD.checklist,OLD.opened_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('cerrada','cancelada')
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierta' AND NEW.status IN ('en_proceso','cerrada','cancelada'))
          OR (OLD.status='en_proceso' AND NEW.status IN ('cerrada','cancelada')))
  OR (OLD.started_at IS NOT NULL AND ROW(NEW.started_at,NEW.started_by) IS DISTINCT FROM ROW(OLD.started_at,OLD.started_by))
 THEN RAISE EXCEPTION 'equipment work order transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_equipment_work_order() FROM PUBLIC;
CREATE TRIGGER guard_equipment_work_order BEFORE UPDATE ON public.equipment_work_orders FOR EACH ROW EXECUTE FUNCTION public.guard_equipment_work_order();

-- 4. Refacciones y costos de la orden (append-only). Importe opcional solo en refacciones (puede registrarse la pieza
--    sin costo); los demás conceptos lo exigen. Anular = línea con reverses_line_id y valores opuestos (una sola vez).
CREATE TABLE public.equipment_work_order_lines (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, work_order_id uuid NOT NULL,
 concept text NOT NULL CHECK(concept IN ('refaccion','mano_obra','servicio_externo','otro')),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 200),
 quantity numeric(14,4) CHECK(quantity IS NULL OR quantity>0),
 amount numeric(14,2),
 reverses_line_id uuid, reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 recorded_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(reverses_line_id IS NOT NULL OR amount IS NULL OR amount>=0),
 CHECK(reverses_line_id IS NOT NULL OR concept='refaccion' OR amount IS NOT NULL),
 CHECK((reverses_line_id IS NULL)=(reason IS NULL)),
 PRIMARY KEY(laboratory_id,id), CONSTRAINT equipment_line_reversal_unique UNIQUE(laboratory_id,reverses_line_id),
 FOREIGN KEY(laboratory_id,work_order_id) REFERENCES public.equipment_work_orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reverses_line_id) REFERENCES public.equipment_work_order_lines(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX equipment_work_order_lines_order ON public.equipment_work_order_lines(laboratory_id,work_order_id,created_at);
CREATE TRIGGER immutable_equipment_work_order_line BEFORE UPDATE OR DELETE ON public.equipment_work_order_lines FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_equipment_work_order_line() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE o record; st text;
BEGIN
 SELECT w.status INTO st FROM public.equipment_work_orders w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_order_id;
 IF st IS NULL OR st='cancelada' THEN RAISE EXCEPTION 'cost lines require an active or closed work order'; END IF;
 IF NEW.reverses_line_id IS NOT NULL THEN
  SELECT l.work_order_id,l.concept,l.quantity,l.amount,l.reverses_line_id INTO o FROM public.equipment_work_order_lines l
   WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.reverses_line_id;
  IF NOT FOUND OR o.reverses_line_id IS NOT NULL OR o.work_order_id<>NEW.work_order_id OR o.concept<>NEW.concept
   OR NEW.quantity IS DISTINCT FROM o.quantity OR NEW.amount IS DISTINCT FROM -o.amount
  THEN RAISE EXCEPTION 'invalid cost line reversal'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_equipment_work_order_line() FROM PUBLIC;
CREATE TRIGGER guard_equipment_work_order_line BEFORE INSERT ON public.equipment_work_order_lines FOR EACH ROW EXECUTE FUNCTION public.guard_equipment_work_order_line();

-- 5. Registro de uso (append-only): horas y ciclos de un día. Los ajustes (con motivo) pueden ser negativos.
CREATE TABLE public.equipment_usage_records (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, equipment_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('registro','ajuste')),
 used_on date NOT NULL,
 hours numeric(12,2) NOT NULL DEFAULT 0 CHECK(hours BETWEEN -100000 AND 100000),
 cycles integer NOT NULL DEFAULT 0 CHECK(cycles BETWEEN -10000000 AND 10000000),
 operator_staff_id uuid, note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 recorded_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(kind='ajuste' OR (hours>=0 AND cycles>=0)), CHECK(hours<>0 OR cycles<>0),
 CHECK(kind='registro' OR note IS NOT NULL),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,equipment_id) REFERENCES public.equipment(laboratory_id,id),
 FOREIGN KEY(laboratory_id,operator_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX equipment_usage_records_equipment ON public.equipment_usage_records(laboratory_id,equipment_id,used_on);
CREATE TRIGGER immutable_equipment_usage_record BEFORE UPDATE OR DELETE ON public.equipment_usage_records FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 6. Bloqueos productivos: el equipo queda fuera de servicio y su estación asignada (copiada al registrar) bloqueada
--    entre starts_at y ends_at (sin fin = hasta liberar). Vigente: no liberado, ya iniciado y sin vencer.
--    Liberar es una sola vez, con nota; nada más cambia.
CREATE TABLE public.equipment_blocks (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 block_number bigint GENERATED ALWAYS AS IDENTITY,
 code text NOT NULL GENERATED ALWAYS AS ('BLQ-'||lpad(block_number::text,greatest(3,length(block_number::text)),'0')) STORED,
 equipment_id uuid NOT NULL, station_id uuid, work_order_id uuid,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 reported_by_staff_id uuid,
 starts_at timestamptz NOT NULL, ends_at timestamptz, CHECK(ends_at IS NULL OR ends_at>starts_at),
 released_at timestamptz, released_by uuid, release_note text,
 CHECK((released_at IS NULL AND released_by IS NULL AND release_note IS NULL)
  OR (released_at IS NOT NULL AND released_by IS NOT NULL AND length(btrim(release_note)) BETWEEN 1 AND 1000)),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,block_number), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,equipment_id) REFERENCES public.equipment(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_order_id) REFERENCES public.equipment_work_orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reported_by_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,released_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX equipment_blocks_equipment ON public.equipment_blocks(laboratory_id,equipment_id,starts_at DESC);
CREATE INDEX equipment_blocks_open_station ON public.equipment_blocks(laboratory_id,station_id) WHERE released_at IS NULL;
CREATE FUNCTION public.guard_equipment_block() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.block_number,NEW.equipment_id,NEW.station_id,NEW.work_order_id,NEW.reason,NEW.reported_by_staff_id,
        NEW.starts_at,NEW.ends_at,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.block_number,OLD.equipment_id,OLD.station_id,OLD.work_order_id,OLD.reason,OLD.reported_by_staff_id,
        OLD.starts_at,OLD.ends_at,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.released_at IS NOT NULL OR NEW.released_at IS NULL
 THEN RAISE EXCEPTION 'equipment block can only be released once'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_equipment_block() FROM PUBLIC;
CREATE TRIGGER guard_equipment_block BEFORE UPDATE ON public.equipment_blocks FOR EACH ROW EXECUTE FUNCTION public.guard_equipment_block();

-- 7. Historial del equipo (append-only). Resumen cerrado en `data`; nunca importes (la economía no se proyecta aquí).
CREATE TABLE public.equipment_events (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 event_number bigint GENERATED ALWAYS AS IDENTITY,
 equipment_id uuid NOT NULL,
 type text NOT NULL CHECK(type IN ('alta','edicion','falla','incidencia','orden_abierta','orden_iniciada','mantenimiento','reparacion',
  'orden_cerrada','orden_cancelada','bloqueo','liberacion','plan','reprogramacion','vida_util','baja','reactivacion')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 description text CHECK(description IS NULL OR length(description)<=4000),
 work_order_id uuid, block_id uuid, reported_by_staff_id uuid,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object' AND pg_column_size(data)<=8192),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,event_number),
 FOREIGN KEY(laboratory_id,equipment_id) REFERENCES public.equipment(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_order_id) REFERENCES public.equipment_work_orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,block_id) REFERENCES public.equipment_blocks(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reported_by_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX equipment_events_equipment ON public.equipment_events(laboratory_id,equipment_id,at DESC);
CREATE INDEX equipment_events_recent ON public.equipment_events(laboratory_id,at DESC,event_number DESC);
CREATE INDEX equipment_events_work_order ON public.equipment_events(laboratory_id,work_order_id) WHERE work_order_id IS NOT NULL;
CREATE TRIGGER immutable_equipment_event BEFORE UPDATE OR DELETE ON public.equipment_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 8. Avisos de alertas ya emitidos (deduplicación de notify por clave de alerta; append-only).
CREATE TABLE public.equipment_alert_notices (
 laboratory_id uuid NOT NULL, alert_key text NOT NULL CHECK(alert_key ~ '^[a-z0-9][a-z0-9:_.-]{0,159}$'),
 equipment_id uuid NOT NULL, notification_id uuid,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,alert_key),
 FOREIGN KEY(laboratory_id,equipment_id) REFERENCES public.equipment(laboratory_id,id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_equipment_alert_notice BEFORE UPDATE OR DELETE ON public.equipment_alert_notices FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 9. Comandos.
INSERT INTO public.commands(name) VALUES ('crearEquipo'),('actualizarEquipo'),('retirarEquipo'),('reactivarEquipo'),
 ('crearPlanMantenimiento'),('actualizarPlanMantenimiento'),('reprogramarMantenimiento'),
 ('abrirOrdenMantenimiento'),('registrarFallaEquipo'),('iniciarOrdenMantenimiento'),('cerrarOrdenMantenimiento'),('cancelarOrdenMantenimiento'),
 ('registrarCostoMantenimiento'),('anularCostoMantenimiento'),('registrarUsoEquipo'),('registrarBloqueoEquipo'),('liberarBloqueoEquipo'),
 ('evaluarVidaUtilEquipo'),('notificarAlertasEquipos');

-- 10. Privilegios del runtime (src/privilegios/027_equipos.js).
GRANT SELECT,INSERT ON public.equipment,public.equipment_maintenance_plans,public.equipment_work_orders,public.equipment_work_order_lines,
 public.equipment_usage_records,public.equipment_blocks,public.equipment_events,public.equipment_alert_notices TO innovatech_api;
GRANT UPDATE(code,name,type_code,site_id,station_id,responsible_staff_id,location,brand,model,serial_number,supplier,purchase_date,
 installation_date,warranty_end,acquisition_cost,useful_life_years,wear_level,wear_assessed_at,wear_note,replacement_target_date,
 replacement_note,notes,retired_at,retired_by,retirement_reason,revision) ON public.equipment TO innovatech_api;
GRANT UPDATE(name,frequency_unit,frequency_value,cycles_threshold,hours_threshold,checklist,last_done_on,next_due_on,last_service_at,active,revision)
 ON public.equipment_maintenance_plans TO innovatech_api;
GRANT UPDATE(scheduled_for,assigned_staff_id,status,started_at,started_by,checklist_results,resolution,closed_at,closed_by,closed_on,
 cancel_reason,cancelled_at,cancelled_by,revision) ON public.equipment_work_orders TO innovatech_api;
GRANT UPDATE(released_at,released_by,release_note,revision) ON public.equipment_blocks TO innovatech_api;
