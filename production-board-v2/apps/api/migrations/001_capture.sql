CREATE TABLE laboratory_context (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), id uuid NOT NULL UNIQUE,
 environment text NOT NULL CHECK(environment IN ('desarrollo','produccion'))
);
CREATE TABLE users (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 display_name text NOT NULL, active boolean NOT NULL DEFAULT true,
 auth_revision bigint NOT NULL DEFAULT 1 CHECK(auth_revision>0), PRIMARY KEY(laboratory_id,id)
);
CREATE TABLE user_identities (
 laboratory_id uuid NOT NULL, user_id uuid NOT NULL, issuer text NOT NULL, subject text NOT NULL,
 PRIMARY KEY(issuer,subject), FOREIGN KEY(laboratory_id,user_id) REFERENCES users(laboratory_id,id)
);
CREATE TABLE dentists (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 display_name text NOT NULL, active boolean NOT NULL DEFAULT true, PRIMARY KEY(laboratory_id,id)
);
CREATE TABLE user_dentist_links (
 laboratory_id uuid NOT NULL, user_id uuid NOT NULL, dentist_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,user_id,dentist_id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dentist_id) REFERENCES dentists(laboratory_id,id)
);
CREATE TABLE permissions (code text PRIMARY KEY);
INSERT INTO permissions(code) VALUES ('ordenes.crear'),('ordenes.leer');
CREATE TABLE roles (laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 label text NOT NULL, PRIMARY KEY(laboratory_id,id));
CREATE TABLE user_roles (laboratory_id uuid NOT NULL, user_id uuid NOT NULL, role_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,user_id,role_id), FOREIGN KEY(laboratory_id,user_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,role_id) REFERENCES roles(laboratory_id,id));
CREATE TABLE user_grants (
 id uuid PRIMARY KEY, laboratory_id uuid NOT NULL, user_id uuid NOT NULL,
 permission text NOT NULL REFERENCES permissions(code),
 scope text NOT NULL CHECK(scope IN ('solicitante_vinculado','laboratorio','dentista')),
 dentist_id uuid, CHECK((scope='dentista')=(dentist_id IS NOT NULL)),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dentist_id) REFERENCES dentists(laboratory_id,id)
);
CREATE TABLE role_permissions (
 id uuid PRIMARY KEY, laboratory_id uuid NOT NULL, role_id uuid NOT NULL,
 permission text NOT NULL REFERENCES permissions(code),
 scope text NOT NULL CHECK(scope IN ('solicitante_vinculado','laboratorio','dentista')),
 dentist_id uuid, CHECK((scope='dentista')=(dentist_id IS NOT NULL)),
 FOREIGN KEY(laboratory_id,role_id) REFERENCES roles(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dentist_id) REFERENCES dentists(laboratory_id,id)
);
CREATE TABLE sessions (
 token_hash text PRIMARY KEY, laboratory_id uuid NOT NULL, user_id uuid NOT NULL, csrf_token text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 last_seen_at timestamptz NOT NULL DEFAULT now(), revoked boolean NOT NULL DEFAULT false,
 FOREIGN KEY(laboratory_id,user_id) REFERENCES users(laboratory_id,id)
);
CREATE TABLE oidc_attempts (
 token_hash text PRIMARY KEY, state text NOT NULL, nonce text NOT NULL, verifier text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE TABLE catalog_items (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 category text NOT NULL CHECK(category IN ('fija','removible','implante','ortodoncia','guardas','servicios')),
 current_version bigint NOT NULL DEFAULT 1, PRIMARY KEY(laboratory_id,id)
);
CREATE TABLE catalog_item_versions (
 laboratory_id uuid NOT NULL, item_id uuid NOT NULL, version bigint NOT NULL CHECK(version>0),
 display_name text NOT NULL, unit text NOT NULL, details_schema_version text NOT NULL,
 synthetic boolean NOT NULL DEFAULT false, enabled boolean NOT NULL DEFAULT true, -- synthetic: marca de dato de ensayo (R-59)
 PRIMARY KEY(laboratory_id,item_id,version),
 UNIQUE(laboratory_id,item_id,version,unit,details_schema_version),
 FOREIGN KEY(laboratory_id,item_id) REFERENCES catalog_items(laboratory_id,id)
);
ALTER TABLE catalog_items ADD FOREIGN KEY(laboratory_id,id,current_version)
 REFERENCES catalog_item_versions(laboratory_id,item_id,version) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE incorporation_config_versions (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), config_revision bigint NOT NULL CHECK(config_revision>0),
 mode text NOT NULL CHECK(mode IN ('orden_completa','por_trabajos')), reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(laboratory_id,config_revision)
);
CREATE TABLE incorporation_config (
 laboratory_id uuid PRIMARY KEY REFERENCES laboratory_context(id), config_revision bigint NOT NULL,
 FOREIGN KEY(laboratory_id,config_revision) REFERENCES incorporation_config_versions(laboratory_id,config_revision)
);
CREATE TABLE orders (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), header_revision bigint NOT NULL DEFAULT 1,
 captured_by uuid NOT NULL, submitted_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,captured_by) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,submitted_by) REFERENCES users(laboratory_id,id)
);
CREATE TABLE order_header_versions (
 laboratory_id uuid NOT NULL, order_id uuid NOT NULL, header_revision bigint NOT NULL CHECK(header_revision>0),
 patient_reference text NOT NULL CHECK(length(trim(patient_reference))>0), requesting_dentist_id uuid NOT NULL,
 origin_channel text, origin_reference text, received_at timestamptz, requested_due_date date, instructions text,
 PRIMARY KEY(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requesting_dentist_id) REFERENCES dentists(laboratory_id,id)
);
ALTER TABLE orders ADD FOREIGN KEY(laboratory_id,id,header_revision)
 REFERENCES order_header_versions(laboratory_id,order_id,header_revision) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE works (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 position integer NOT NULL CHECK(position>0), work_revision bigint NOT NULL DEFAULT 1,
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,order_id,id), UNIQUE(laboratory_id,order_id,position),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id)
);
CREATE TABLE work_versions (
 laboratory_id uuid NOT NULL, work_id uuid NOT NULL, work_revision bigint NOT NULL CHECK(work_revision>0),
 catalog_item_id uuid NOT NULL, catalog_item_version bigint NOT NULL,
 description text, quantity numeric NOT NULL CHECK(quantity>0 AND quantity < 'Infinity'::numeric),
 unit text NOT NULL, instructions text, details_schema_version text NOT NULL,
 details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
 PRIMARY KEY(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version,unit,details_schema_version)
 REFERENCES catalog_item_versions(laboratory_id,item_id,version,unit,details_schema_version)
);
ALTER TABLE works ADD FOREIGN KEY(laboratory_id,id,work_revision)
 REFERENCES work_versions(laboratory_id,work_id,work_revision) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE work_assignments (
 laboratory_id uuid NOT NULL, work_id uuid NOT NULL, work_revision bigint NOT NULL,
 status text NOT NULL CHECK(status='pendiente'), reason text NOT NULL CHECK(reason='RUTA_OPERATIVA_PENDIENTE'),
 PRIMARY KEY(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES work_versions(laboratory_id,work_id,work_revision)
);
CREATE TABLE operations (
 laboratory_id uuid NOT NULL, actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 command text NOT NULL CHECK(command='enviarOrden'), request_hash text NOT NULL,
 requesting_dentist_id uuid NOT NULL, order_id uuid,
 status text CHECK(status IN ('confirmed','rejected')), http_status integer, result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id),
 CHECK((status IS NULL AND http_status IS NULL AND result IS NULL) OR
 (status IS NOT NULL AND http_status IS NOT NULL AND result IS NOT NULL))
);
CREATE TABLE business_events (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL, actor_id uuid NOT NULL,
 operation_id uuid NOT NULL, type text NOT NULL, revision bigint NOT NULL, content jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX orders_recent ON orders(laboratory_id,submitted_at,id);
CREATE INDEX orders_requester ON order_header_versions(laboratory_id,requesting_dentist_id,order_id);
CREATE FUNCTION immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'immutable historical record'; END $$;
CREATE TRIGGER immutable_header BEFORE UPDATE OR DELETE ON order_header_versions FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable_work_version BEFORE UPDATE OR DELETE ON work_versions FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable_assignment BEFORE UPDATE OR DELETE ON work_assignments FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON business_events FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable_config_version BEFORE UPDATE OR DELETE ON incorporation_config_versions FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE FUNCTION protect_work_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.order_id <> OLD.order_id OR NEW.laboratory_id <> OLD.laboratory_id OR NEW.id <> OLD.id THEN
 RAISE EXCEPTION 'immutable work identity'; END IF; RETURN NEW; END $$;
CREATE TRIGGER work_parent BEFORE UPDATE ON works FOR EACH ROW EXECUTE FUNCTION protect_work_parent();
CREATE FUNCTION order_has_works() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NOT EXISTS(SELECT 1 FROM works WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.id)
 THEN RAISE EXCEPTION 'order requires works'; END IF; RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER nonempty_order AFTER INSERT ON orders DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION order_has_works();
CREATE FUNCTION protect_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF OLD.status IS NOT NULL THEN RAISE EXCEPTION 'immutable operation result'; END IF; RETURN NEW; END $$;
CREATE TRIGGER immutable_operation BEFORE UPDATE ON operations FOR EACH ROW EXECUTE FUNCTION protect_operation();
-- Owner is used only by explicit local migration/seed. Runtime cannot edit history or permissions.
-- Sin contraseña en la migración: migrate.js asigna la de la configuración (DB_PASSWORD en producción).
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='innovatech_api') THEN
 CREATE ROLE innovatech_api LOGIN; END IF; END $$;
GRANT USAGE ON SCHEMA public TO innovatech_api;
-- Sin tablas temporales para nadie más que el dueño: una tabla temporal podría suplantar, en pg_temp, a una tabla que una
-- función privilegiada nombra sin esquema. Las funciones también buscan pg_temp al final (search_path ...,pg_temp).
DO $$ BEGIN EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()); END $$;
-- Explicit runtime read set; neither migration metadata nor unrelated tables are exposed.
GRANT SELECT ON laboratory_context,users,user_identities,dentists,user_dentist_links,
 user_grants,user_roles,role_permissions,sessions,oidc_attempts,catalog_items,catalog_item_versions,
 orders,order_header_versions,works,work_versions,operations TO innovatech_api;
GRANT INSERT ON orders,order_header_versions,works,work_versions,work_assignments,operations,business_events TO innovatech_api;
GRANT UPDATE (status,http_status,result,order_id) ON operations TO innovatech_api;
GRANT INSERT,UPDATE,DELETE ON sessions,oidc_attempts TO innovatech_api;
-- PostgreSQL row locks require UPDATE privilege; triggers deny actual runtime UPDATE.
CREATE FUNCTION deny_runtime_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF current_user='innovatech_api' THEN RAISE EXCEPTION 'runtime cannot edit authorization/catalog'; END IF; RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['users','user_identities','user_grants','user_roles','role_permissions','user_dentist_links','dentists','catalog_items','catalog_item_versions'] LOOP
 EXECUTE format('GRANT UPDATE ON %I TO innovatech_api',t);
 EXECUTE format('CREATE TRIGGER deny_runtime_update BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION deny_runtime_mutation()',t);
END LOOP; END $$;
CREATE FUNCTION operation_terminal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF EXISTS(SELECT 1 FROM operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL)
 THEN RAISE EXCEPTION 'operation requires terminal result'; END IF; RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER terminal_operation AFTER INSERT ON operations DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION operation_terminal();
