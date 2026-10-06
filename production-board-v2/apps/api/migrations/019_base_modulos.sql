-- 019: base compartida de los módulos del tablero (Configuración, Dentistas, Órdenes, Producción, Destajo,
-- Equipos, Inventarios, Logística, Finanzas e Inteligencia).
-- Principios comunes a las migraciones 019–029:
--  (1) Las políticas de negocio (tarifas, plazos, umbrales, métodos, tasas) son configuración versionada del
--      laboratorio. Ninguna migración ni constante de código las fija; sin configuración vigente los comandos
--      responden CONFIGURACION_PENDIENTE y las consultas devuelven el indicador como no disponible.
--  (2) Historia append-only: versiones de configuración, auditoría, eventos y libros mayores son inmutables.
--      Los datos maestros editables llevan `revision` (concurrencia optimista, +1 por cambio) y su cambio deja
--      auditoría en la misma transacción.
--  (3) Privilegios del runtime explícitos por tabla y columna (runtime-privileges.js, mismo cambio).
--  (4) Ningún permiso nuevo se concede automáticamente; los declara cada migración.

-- 1. Disparadores genéricos de datos maestros editables.
-- Identidad inmutable y revisión exactamente +1 en cada UPDATE. La aplicación filtra por la revisión esperada.
CREATE FUNCTION public.guard_master_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id OR NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'immutable master identity'; END IF;
 IF NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'master revision must increase by one'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_master_revision() FROM PUBLIC;

-- 2. Los códigos de permiso de todos los módulos se declaran en 020 (catálogo único; ninguno se concede aquí).

-- 3. Sedes. El laboratorio puede operar con una sola; las referencias a sede son opcionales en todos los módulos.
CREATE TABLE public.sites (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 120),
 address text CHECK(address IS NULL OR length(address)<=500),
 active boolean NOT NULL DEFAULT true, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.sites FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 4. Personal operativo. Persona que ejecuta trabajo (técnico, inspector, mensajero…); puede o no tener cuenta.
--    El vínculo con users NO concede permisos: la autoridad sigue en user_grants/roles.
CREATE TABLE public.staff_members (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 user_id uuid, employee_code text NOT NULL CHECK(employee_code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 160),
 position text CHECK(position IS NULL OR length(btrim(position)) BETWEEN 1 AND 120),
 operational_roles text[] NOT NULL DEFAULT '{}' CHECK(operational_roles <@ ARRAY['tecnico','inspector','mensajero','almacenista','mantenimiento','coordinador','recepcion','administrativo']::text[]),
 specialties text[] NOT NULL DEFAULT '{}' CHECK(specialties <@ ARRAY['fija','removible','implante','ortodoncia','guardas','servicios']::text[]),
 site_id uuid, phone text CHECK(phone IS NULL OR length(phone)<=40), email text CHECK(email IS NULL OR length(email)<=200),
 active boolean NOT NULL DEFAULT true, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,employee_code),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id)
);
CREATE UNIQUE INDEX staff_members_user ON public.staff_members(laboratory_id,user_id) WHERE user_id IS NOT NULL;
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.staff_members FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 5. Configuración versionada por ámbito ('produccion.sla', 'finanzas.credito'…). Cada versión es inmutable y
--    nace de una operación de runCommand; settings_current apunta a la vigente y solo avanza de uno en uno.
--    El esquema de cada ámbito vive en el código (configuracion-registro.js); aquí solo se exige un objeto.
CREATE TABLE public.settings_versions (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 scope text NOT NULL CHECK(scope ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' AND length(scope)<=80),
 revision bigint NOT NULL CHECK(revision>0), payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 reason text CHECK(reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,scope,revision),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_settings_version BEFORE UPDATE OR DELETE ON public.settings_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.settings_current (
 laboratory_id uuid NOT NULL, scope text NOT NULL, revision bigint NOT NULL,
 PRIMARY KEY(laboratory_id,scope),
 FOREIGN KEY(laboratory_id,scope,revision) REFERENCES public.settings_versions(laboratory_id,scope,revision)
);
CREATE FUNCTION public.guard_settings_pointer() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id OR NEW.scope IS DISTINCT FROM OLD.scope
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'settings pointer only advances by one'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_settings_pointer() FROM PUBLIC;
CREATE TRIGGER guard_settings_pointer BEFORE UPDATE OR DELETE ON public.settings_current FOR EACH ROW EXECUTE FUNCTION public.guard_settings_pointer();

-- Preferencias personales (Mi cuenta): una fila por usuario, editable solo por su titular.
CREATE TABLE public.user_preferences (
 laboratory_id uuid NOT NULL, user_id uuid NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,user_id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id)
);
CREATE FUNCTION public.guard_user_preferences() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'user preferences revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_user_preferences() FROM PUBLIC;
CREATE TRIGGER guard_user_preferences BEFORE UPDATE ON public.user_preferences FOR EACH ROW EXECUTE FUNCTION public.guard_user_preferences();

-- Perfil personal (Mi cuenta): datos de contacto propios del usuario. El nombre visible sigue en users
-- (identidad protegida) y solo cambia por la función controlada de 020.
CREATE TABLE public.user_profiles (
 laboratory_id uuid NOT NULL, user_id uuid NOT NULL,
 position text CHECK(position IS NULL OR length(btrim(position)) BETWEEN 1 AND 120),
 phone text CHECK(phone IS NULL OR length(phone)<=40),
 contact_email text CHECK(contact_email IS NULL OR contact_email ~ '^[^@\s]{1,64}@[^@\s]{1,190}$'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,user_id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER guard_user_profile BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_user_preferences();

-- 6. Catálogos técnicos genéricos (Configuración → Catálogos y listas de cada módulo). El código es la
--    identidad estable que guardan los documentos; desactivar un elemento no altera documentos previos.
CREATE TABLE public.tech_catalog_items (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 catalog_key text NOT NULL CHECK(catalog_key ~ '^[a-z][a-z0-9_]{1,40}$'),
 code text NOT NULL CHECK(code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 160),
 description text CHECK(description IS NULL OR length(description)<=1000),
 ordinal integer NOT NULL DEFAULT 0 CHECK(ordinal BETWEEN 0 AND 100000),
 attributes jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(attributes)='object'),
 active boolean NOT NULL DEFAULT true, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,catalog_key,code)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.tech_catalog_items FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 7. Auditoría append-only. Cada comando de los módulos registra un resumen cerrado (sin el cuerpo crudo).
CREATE TABLE public.audit_entries (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_id uuid NOT NULL, operation_id uuid,
 module text NOT NULL CHECK(module ~ '^[a-z_]{1,40}$'), entity text NOT NULL CHECK(entity ~ '^[a-z_]{1,60}$'), entity_id uuid,
 action text NOT NULL CHECK(action ~ '^[a-z_]{1,60}$'),
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object' AND pg_column_size(data)<=16384),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX audit_entries_recent ON public.audit_entries(laboratory_id,occurred_at DESC,id DESC);
CREATE INDEX audit_entries_entity ON public.audit_entries(laboratory_id,entity,entity_id,occurred_at DESC);
CREATE TRIGGER immutable_audit_entry BEFORE UPDATE OR DELETE ON public.audit_entries FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 8. Avisos internos. La audiencia es un permiso con alcance laboratorio; la lectura es por usuario.
--    El canal de correo se guarda como preferencia: este entorno no envía correo.
CREATE TABLE public.notification_rules (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 kind text NOT NULL CHECK(kind ~ '^[a-z][a-z0-9_.]{1,80}$'),
 panel boolean NOT NULL, email boolean NOT NULL,
 audience_permission text REFERENCES public.permissions(code),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,kind)
);
CREATE FUNCTION public.guard_notification_rule() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id OR NEW.kind IS DISTINCT FROM OLD.kind
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'notification rule revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_notification_rule() FROM PUBLIC;
CREATE TRIGGER guard_notification_rule BEFORE UPDATE ON public.notification_rules FOR EACH ROW EXECUTE FUNCTION public.guard_notification_rule();
CREATE TABLE public.notifications (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 kind text NOT NULL CHECK(kind ~ '^[a-z][a-z0-9_.]{1,80}$'),
 severity text NOT NULL CHECK(severity IN ('info','advertencia','critica')),
 module text NOT NULL CHECK(module ~ '^[a-z_]{1,40}$'),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200), body text CHECK(body IS NULL OR length(body)<=2000),
 entity text CHECK(entity IS NULL OR entity ~ '^[a-z_]{1,60}$'), entity_id uuid,
 audience_permission text NOT NULL REFERENCES public.permissions(code),
 PRIMARY KEY(laboratory_id,id)
);
CREATE INDEX notifications_recent ON public.notifications(laboratory_id,audience_permission,created_at DESC,id DESC);
CREATE TRIGGER immutable_notification BEFORE UPDATE OR DELETE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.notification_reads (
 laboratory_id uuid NOT NULL, notification_id uuid NOT NULL, user_id uuid NOT NULL,
 read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,notification_id,user_id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id)
);
-- La marca de lectura es del usuario: puede retirarse (volver a «no leída») pero nunca editarse.
CREATE TRIGGER immutable_notification_read BEFORE UPDATE ON public.notification_reads FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 9. Archivos adjuntos (metadatos + contenido separado). La descarga vuelve a autorizar por la entidad dueña:
--    nunca hay URL ni token de almacenamiento. Retirar un archivo es irreversible y no borra el contenido.
CREATE TABLE public.attachments (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 entity text NOT NULL CHECK(entity ~ '^[a-z_]{1,60}$'), entity_id uuid NOT NULL,
 file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 200 AND file_name !~ '[/\\]'),
 media_type text NOT NULL CHECK(media_type ~ '^[a-z]+/[a-z0-9.+-]{1,80}$'),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 31457280),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 visibility text NOT NULL CHECK(visibility IN ('operacional','comercial','interna')),
 category text CHECK(category IS NULL OR category ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 uploaded_by uuid NOT NULL, operation_id uuid NOT NULL, uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 withdrawn_at timestamptz, withdrawn_by uuid, withdraw_reason text,
 CHECK((withdrawn_at IS NULL AND withdrawn_by IS NULL AND withdraw_reason IS NULL)
  OR (withdrawn_at IS NOT NULL AND withdrawn_by IS NOT NULL AND length(btrim(withdraw_reason)) BETWEEN 1 AND 500)),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,uploaded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,withdrawn_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX attachments_entity ON public.attachments(laboratory_id,entity,entity_id,uploaded_at DESC);
CREATE FUNCTION public.guard_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.withdrawn_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.entity,NEW.entity_id,NEW.file_name,NEW.media_type,NEW.byte_size,NEW.sha256,NEW.visibility,NEW.category,NEW.uploaded_by,NEW.operation_id,NEW.uploaded_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.entity,OLD.entity_id,OLD.file_name,OLD.media_type,OLD.byte_size,OLD.sha256,OLD.visibility,OLD.category,OLD.uploaded_by,OLD.operation_id,OLD.uploaded_at)
 THEN RAISE EXCEPTION 'attachments are immutable; only one withdrawal is allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_attachment() FROM PUBLIC;
CREATE TRIGGER guard_attachment BEFORE UPDATE OR DELETE ON public.attachments FOR EACH ROW EXECUTE FUNCTION public.guard_attachment();
CREATE TABLE public.attachment_contents (
 laboratory_id uuid NOT NULL, attachment_id uuid NOT NULL, content bytea NOT NULL,
 PRIMARY KEY(laboratory_id,attachment_id),
 FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id)
);
CREATE TRIGGER immutable_attachment_content BEFORE UPDATE OR DELETE ON public.attachment_contents FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 10. Comandos de la base.
INSERT INTO public.commands(name) VALUES ('guardarConfiguracion'),('guardarPreferenciasPersonales'),('cerrarOtrasSesiones'),
 ('guardarSede'),('guardarPersonal'),('guardarElementoCatalogo'),('guardarReglaAviso'),('marcarAvisosLeidos'),
 ('subirArchivo'),('retirarArchivo');

-- 11. Privilegios del runtime (runtime-privileges.js, '019_base_modulos.sql').
GRANT SELECT,INSERT ON public.sites,public.staff_members,public.settings_versions,public.settings_current,public.user_preferences,
 public.tech_catalog_items,public.audit_entries,public.notification_rules,public.notifications,public.notification_reads,
 public.attachments,public.attachment_contents TO innovatech_api;
GRANT UPDATE(display_name,address,active,revision) ON public.sites TO innovatech_api;
GRANT UPDATE(user_id,display_name,position,operational_roles,specialties,site_id,phone,email,active,revision) ON public.staff_members TO innovatech_api;
GRANT UPDATE(revision) ON public.settings_current TO innovatech_api;
GRANT UPDATE(payload,revision) ON public.user_preferences TO innovatech_api;
GRANT SELECT,INSERT ON public.user_profiles TO innovatech_api;
GRANT UPDATE(position,phone,contact_email,revision) ON public.user_profiles TO innovatech_api;
GRANT UPDATE(label,description,ordinal,attributes,active,revision) ON public.tech_catalog_items TO innovatech_api;
GRANT UPDATE(panel,email,audience_permission,revision) ON public.notification_rules TO innovatech_api;
GRANT UPDATE(withdrawn_at,withdrawn_by,withdraw_reason) ON public.attachments TO innovatech_api;
GRANT DELETE ON public.notification_reads TO innovatech_api;
