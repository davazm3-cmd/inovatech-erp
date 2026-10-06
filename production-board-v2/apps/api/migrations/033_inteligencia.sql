-- 033: Inteligencia de Negocios (fase 1). BI es una capa DERIVADA: lee hechos de los módulos fuente y no escribe en
-- ellos. Sus únicas entidades propias son:
--  (1) estrategias: iniciativas con responsable, plazo y avance medible (manual o derivado de un indicador vinculado
--      entre una línea base y una meta), con bitácora append-only de cambios, avances y estados;
--  (2) instantáneas de pronóstico semanal, inmutables y registradas ANTES de que empiece la semana, para medir la
--      precisión contra lo real solo cuando la semana haya cerrado.
-- Las metas de indicadores, los umbrales y las reglas de alerta son configuración versionada (settings_versions,
-- ámbitos inteligencia.*), no tablas. Ningún valor de negocio se fija aquí. Estados de la estrategia:
--   en_curso ⇄ pausada → completada | cancelada (estados finales: ya no se edita).

-- 1. Estrategias.
CREATE TABLE public.bi_strategies (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 strategy_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 description text CHECK(description IS NULL OR length(btrim(description)) BETWEEN 1 AND 2000),
 kpi_id text CHECK(kpi_id IS NULL OR kpi_id ~ '^[a-z]+\.[a-z0-9_]{1,60}$'),
 baseline numeric(18,4), target numeric(18,4),
 progress_mode text NOT NULL CHECK(progress_mode IN ('manual','kpi')),
 progress_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK(progress_pct BETWEEN 0 AND 100),
 status text NOT NULL DEFAULT 'en_curso' CHECK(status IN ('en_curso','pausada','completada','cancelada')),
 responsible_user_id uuid NOT NULL,
 start_date date NOT NULL, due_date date NOT NULL,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), closed_at timestamptz,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CONSTRAINT bi_strategy_dates CHECK(due_date>=start_date),
 -- Avance derivado: exige indicador, línea base y meta distintas. Línea base y meta solo con indicador vinculado.
 CONSTRAINT bi_strategy_kpi_range CHECK(progress_mode='manual' OR (kpi_id IS NOT NULL AND baseline IS NOT NULL AND target IS NOT NULL AND baseline<>target)),
 CONSTRAINT bi_strategy_kpi_values CHECK((baseline IS NULL AND target IS NULL) OR kpi_id IS NOT NULL),
 CONSTRAINT bi_strategy_closed CHECK((status IN ('completada','cancelada'))=(closed_at IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code), UNIQUE(laboratory_id,strategy_number),
 FOREIGN KEY(laboratory_id,responsible_user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,updated_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX bi_strategies_status ON public.bi_strategies(laboratory_id,status,due_date);
CREATE INDEX bi_strategies_responsible ON public.bi_strategies(laboratory_id,responsible_user_id);
CREATE FUNCTION public.bi_strategy_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='EST-'||lpad(NEW.strategy_number::text,greatest(3,length(NEW.strategy_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.bi_strategy_code() FROM PUBLIC;
CREATE TRIGGER bi_strategy_code BEFORE INSERT ON public.bi_strategies FOR EACH ROW EXECUTE FUNCTION public.bi_strategy_code();
-- Identidad y origen inmutables; revisión +1; transiciones declaradas (repite la regla del módulo); estados finales
-- cerrados. Nunca se borra.
CREATE FUNCTION public.guard_bi_strategy() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'strategies are never deleted'; END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.strategy_number,NEW.code,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.strategy_number,OLD.code,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('completada','cancelada')
  OR NOT (NEW.status=OLD.status OR (OLD.status='en_curso' AND NEW.status IN ('pausada','completada','cancelada'))
          OR (OLD.status='pausada' AND NEW.status IN ('en_curso','completada','cancelada')))
 THEN RAISE EXCEPTION 'strategy transition not allowed'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_bi_strategy() FROM PUBLIC;
CREATE TRIGGER guard_bi_strategy BEFORE UPDATE OR DELETE ON public.bi_strategies FOR EACH ROW EXECUTE FUNCTION public.guard_bi_strategy();

-- 2. Bitácora de la estrategia (alta, edición, avance, cambio de estado). Solo alta.
CREATE TABLE public.bi_strategy_events (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, strategy_id uuid NOT NULL,
 type text NOT NULL CHECK(type IN ('creada','editada','avance','estado')),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 2000),
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object' AND pg_column_size(data)<=8192),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,strategy_id) REFERENCES public.bi_strategies(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX bi_strategy_events_strategy ON public.bi_strategy_events(laboratory_id,strategy_id,at);
CREATE TRIGGER immutable_bi_strategy_event BEFORE UPDATE OR DELETE ON public.bi_strategy_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 3. Instantáneas de pronóstico semanal. Una por método y semana; se registra antes de que la semana empiece
--    (registered_on es la fecha del laboratorio al registrarla). La precisión se calcula al cerrar la semana contra
--    las UP entregadas; nada se reescribe.
CREATE TABLE public.bi_forecast_snapshots (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 method text NOT NULL CHECK(method IN ('media_semanal_entregas')),
 week_start date NOT NULL, week_end date NOT NULL, registered_on date NOT NULL,
 predicted_units numeric(12,2) NOT NULL CHECK(predicted_units>=0),
 base_weeks integer NOT NULL CHECK(base_weeks BETWEEN 1 AND 26),
 inputs jsonb NOT NULL CHECK(jsonb_typeof(inputs)='object' AND pg_column_size(inputs)<=8192),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT bi_forecast_week CHECK(week_end=week_start+6),
 CONSTRAINT bi_forecast_ex_ante CHECK(week_start>registered_on),
 PRIMARY KEY(laboratory_id,id),
 CONSTRAINT bi_forecast_one_per_week UNIQUE(laboratory_id,method,week_start),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_bi_forecast BEFORE UPDATE OR DELETE ON public.bi_forecast_snapshots FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 4. Comandos del módulo (operations.command tiene FK a commands).
INSERT INTO public.commands(name) VALUES ('guardarMetasInteligencia'),('crearEstrategia'),('editarEstrategia'),('registrarAvanceEstrategia'),
 ('cambiarEstadoEstrategia'),('registrarPronostico');

-- 5. Privilegios del runtime (src/privilegios/033_inteligencia.js). Los permisos inteligencia.leer/gestionar ya
--    existen en el catálogo (020); ninguno se concede aquí.
GRANT SELECT,INSERT ON public.bi_strategies,public.bi_strategy_events,public.bi_forecast_snapshots TO innovatech_api;
GRANT UPDATE(title,description,kpi_id,baseline,target,progress_mode,progress_pct,status,responsible_user_id,start_date,due_date,updated_by,closed_at,revision)
 ON public.bi_strategies TO innovatech_api;
