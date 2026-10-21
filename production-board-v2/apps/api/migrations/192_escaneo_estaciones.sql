-- 192 · Escáner de estación (hoja de ruta, paso 2).
-- Una tablet queda ligada a una estación por un administrador; la estación sale del dispositivo, nunca del navegador.
-- La tablet guarda un token aleatorio en una cookie httpOnly y la base solo conserva su hash (sha256, hex). Revocar es
-- desactivar: el registro y su historia se conservan.
-- El PIN del gafete vive en tabla aparte (staff_members la leen muchos módulos) y solo se guarda su hash scrypt.
-- Cada lectura queda en una bitácora de solo alta con su origen (lector, manual o cámara) y su resultado.
-- No crea dispositivos, PIN ni lecturas: los da de alta el laboratorio.
CREATE TABLE public.station_devices(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,station_id uuid NOT NULL,
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 120),
 token_hash text NOT NULL CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revoked_by uuid,revoked_at timestamptz,
 revoke_reason text CHECK(revoke_reason IS NULL OR length(btrim(revoke_reason)) BETWEEN 1 AND 500),
 CHECK(active=(revoked_at IS NULL)),CHECK((revoked_at IS NULL)=(revoked_by IS NULL)),CHECK((revoked_at IS NULL)=(revoke_reason IS NULL)),
 PRIMARY KEY(laboratory_id,id),UNIQUE(token_hash),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,revoked_by) REFERENCES public.users(laboratory_id,id));
CREATE INDEX station_devices_station ON public.station_devices(laboratory_id,station_id) WHERE active;

-- Un dispositivo revocado no vuelve a activarse ni cambia de estación o token: se da de alta otro.
CREATE FUNCTION public.guard_station_device() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 IF NOT OLD.active OR NEW.active
  OR (NEW.laboratory_id,NEW.id,NEW.station_id,NEW.label,NEW.token_hash,NEW.created_by,NEW.created_at)
     IS DISTINCT FROM (OLD.laboratory_id,OLD.id,OLD.station_id,OLD.label,OLD.token_hash,OLD.created_by,OLD.created_at)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_station_device BEFORE UPDATE OR DELETE ON public.station_devices FOR EACH ROW EXECUTE FUNCTION public.guard_station_device();

CREATE TABLE public.staff_badge_pins(
 laboratory_id uuid NOT NULL,staff_id uuid NOT NULL,
 pin_hash text NOT NULL CHECK(pin_hash ~ '^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,staff_id),
 FOREIGN KEY(laboratory_id,staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,updated_by) REFERENCES public.users(laboratory_id,id));

CREATE TABLE public.production_scans(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,
 device_id uuid NOT NULL,station_id uuid NOT NULL,actor_id uuid NOT NULL,
 source text NOT NULL CHECK(source IN ('lector','manual','camara')),
 raw_code text NOT NULL CHECK(length(raw_code) BETWEEN 1 AND 64),
 unit_id uuid,technician_staff_id uuid,
 result text NOT NULL CHECK(result IN ('inicio','salida','gafete','rechazo','duplicada')),
 reason text CHECK(reason IS NULL OR length(reason) BETWEEN 1 AND 300),
 operation_id uuid,
 at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(result<>'rechazo' OR reason IS NOT NULL),
 CHECK(result NOT IN ('inicio','salida') OR (unit_id IS NOT NULL AND technician_staff_id IS NOT NULL)),
 CHECK(result<>'gafete' OR technician_staff_id IS NOT NULL),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,device_id) REFERENCES public.station_devices(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,technician_staff_id) REFERENCES public.staff_members(laboratory_id,id));
-- Últimos escaneos del dispositivo (pantalla y técnico activo) y duplicados de menos de 1 s.
CREATE INDEX production_scans_device_at ON public.production_scans(laboratory_id,device_id,at DESC);
CREATE TRIGGER immutable_production_scan BEFORE UPDATE OR DELETE ON public.production_scans FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

GRANT SELECT,INSERT ON public.station_devices TO innovatech_api;
GRANT UPDATE(active,revoked_by,revoked_at,revoke_reason) ON public.station_devices TO innovatech_api;
GRANT SELECT,INSERT ON public.staff_badge_pins TO innovatech_api;
GRANT UPDATE(pin_hash,revision,updated_by,updated_at) ON public.staff_badge_pins TO innovatech_api;
GRANT SELECT,INSERT ON public.production_scans TO innovatech_api;
INSERT INTO public.commands(name) VALUES ('registrarDispositivoEstacion'),('revocarDispositivoEstacion'),('guardarPinGafete'),('escanearEstacion') ON CONFLICT DO NOTHING;

-- Salud (086/150): toda tabla del laboratorio registra sus cambios.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['station_devices','staff_badge_pins','production_scans'] LOOP
   EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
   EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
END $$;

-- Las llaves foráneas nuevas agregan disparadores a tablas fuente de Unidades (101): se recertifica como en la 186.
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
