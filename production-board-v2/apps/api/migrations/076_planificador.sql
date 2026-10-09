-- 076 · Planificador de tareas periódicas dentro de la API (AUD-100, TRV-03; autorizado por David el 2026-10-08).
--  · Sin cron del sistema ni servicios externos o pagados: lo corre el propio proceso de la API (src/planificador.js), junto al
--    despachador. No se despliega nada: queda en el código.
--  · APAGADO de fábrica: sin ninguna versión de su ajuste no corre. El laboratorio lo enciende en Configuración › Notificaciones ›
--    Planificador, con una frecuencia SIN valor de fábrica (la pone el laboratorio); encendido sin frecuencia, tampoco corre.
--    El ajuste es versionado y solo de alta (scheduler_settings_versions): cada guardado es una revisión nueva con motivo, quién
--    y su operación, como settings_versions (019). No es un ámbito genérico de settings_versions porque su pantalla también
--    muestra las ejecuciones y el estado en que queda.
--  · Corre lo que hoy hace «Evaluar y avisar»: saldos vencidos (Finanzas), alertas de Equipos y alertas de Logística, con los
--    mismos comandos, la misma deduplicación y la misma auditoría (cada tarea con su operación en `operations`).
--  · Cada ejecución queda registrada (scheduler_runs): ventana, frecuencia y revisión del ajuste con que corrió, quién lo había
--    encendido (actor de la ejecución), cuándo empezó y terminó, estado y resultado de cada tarea. Una por ventana: la clave
--    única (laboratory_id, window_start) impide repetirla aunque dos instancias de la API arranquen a la vez (además del bloqueo
--    consultivo que toma cada ejecución).
-- Privilegios del runtime: SELECT e INSERT sobre las dos tablas (sin UPDATE ni DELETE; immutable_record lo repite).
-- Sin datos: una base nueva queda con el planificador apagado.

CREATE TABLE public.scheduler_settings_versions (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 revision bigint NOT NULL CHECK(revision>0),
 enabled boolean NOT NULL,
 -- Minutos entre ejecuciones; NULL = sin frecuencia (no corre). Límites técnicos: no más de una vez cada 5 minutos ni menos de una
 -- vez por semana. El valor lo elige el laboratorio.
 frequency_minutes integer CHECK(frequency_minutes IS NULL OR frequency_minutes BETWEEN 5 AND 10080),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,revision),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.scheduler_settings_versions IS
 'Ajuste del planificador (076, AUD-100): encendido y frecuencia en minutos; la vigente es la revisión mayor. Sin filas: apagado.';
CREATE TRIGGER immutable_scheduler_settings_version BEFORE UPDATE OR DELETE ON public.scheduler_settings_versions
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE TABLE public.scheduler_runs (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 window_start timestamptz NOT NULL,
 frequency_minutes integer NOT NULL CHECK(frequency_minutes BETWEEN 5 AND 10080),
 settings_revision bigint NOT NULL,
 actor_id uuid NOT NULL,
 started_at timestamptz NOT NULL,
 finished_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 status text NOT NULL CHECK(status IN ('completa','con_omisiones','con_errores')),
 -- Una entrada por tarea: {tarea, comando, estado ok|omitida|error, operation_id, resultado | codigo, mensaje}.
 tasks jsonb NOT NULL CHECK(jsonb_typeof(tasks)='array' AND pg_column_size(tasks)<=16384),
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,window_start),
 CHECK(finished_at>=started_at),
 FOREIGN KEY(laboratory_id,settings_revision) REFERENCES public.scheduler_settings_versions(laboratory_id,revision),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id)
);
COMMENT ON TABLE public.scheduler_runs IS
 'Ejecución del planificador (076, AUD-100): una por ventana de su frecuencia, con el resultado de cada tarea.';
CREATE INDEX scheduler_runs_recent ON public.scheduler_runs(laboratory_id,started_at DESC);
CREATE TRIGGER immutable_scheduler_run BEFORE UPDATE OR DELETE ON public.scheduler_runs FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Comando que guarda el ajuste (operations.command tiene FK a commands). Las tareas usan los comandos que ya existen
-- (evaluarSaldosVencidos, notificarAlertasEquipos, evaluarAlertasLogistica).
INSERT INTO public.commands(name) VALUES ('guardarPlanificador');

GRANT SELECT,INSERT ON public.scheduler_settings_versions,public.scheduler_runs TO innovatech_api;
