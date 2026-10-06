-- Incremental: historical v1 orders/operations remain unattributed. No backfill.
CREATE TABLE customers (
 laboratory_id uuid NOT NULL REFERENCES laboratory_context(id), id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('independent_dentist','clinic')),
 display_name text NOT NULL, active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(laboratory_id,id)
);
CREATE TABLE customer_dentists (
 laboratory_id uuid NOT NULL, customer_id uuid NOT NULL, dentist_id uuid NOT NULL,
 active boolean NOT NULL DEFAULT true, PRIMARY KEY(laboratory_id,customer_id,dentist_id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dentist_id) REFERENCES dentists(laboratory_id,id)
);
CREATE TABLE order_contexts (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, user_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('independent_dentist','clinic_dentist','clinic_admin','lab_staff','technician')),
 customer_id uuid, dentist_id uuid, active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,dentist_id) REFERENCES dentists(laboratory_id,id),
 CHECK((kind IN ('independent_dentist','clinic_dentist'))=(dentist_id IS NOT NULL)),
 CHECK((kind='technician')=(customer_id IS NULL))
);
CREATE TABLE order_context_grants (
 laboratory_id uuid NOT NULL, context_id uuid NOT NULL,
 permission text NOT NULL CHECK(permission IN ('orders.create','orders.read','orders.economy.read')),
 PRIMARY KEY(laboratory_id,context_id,permission),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES order_contexts(laboratory_id,id)
);
-- Explicit object scope for technicians; does not constitute production assignment.
CREATE TABLE order_context_orders (
 laboratory_id uuid NOT NULL, context_id uuid NOT NULL, order_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,context_id,order_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES orders(laboratory_id,id)
);
ALTER TABLE orders ADD COLUMN contract_version smallint NOT NULL DEFAULT 1 CHECK(contract_version IN (1,2)),
 ADD COLUMN customer_id uuid, ADD COLUMN capture_context_id uuid,
 ADD FOREIGN KEY(laboratory_id,customer_id) REFERENCES customers(laboratory_id,id),
 ADD FOREIGN KEY(laboratory_id,capture_context_id) REFERENCES order_contexts(laboratory_id,id),
 ADD CHECK((contract_version=1 AND customer_id IS NULL AND capture_context_id IS NULL)
  OR (contract_version=2 AND customer_id IS NOT NULL AND capture_context_id IS NOT NULL));
ALTER TABLE operations ADD COLUMN contract_version smallint NOT NULL DEFAULT 1 CHECK(contract_version IN (1,2)),
 ADD COLUMN customer_id uuid, ADD COLUMN context_id uuid,
 ADD FOREIGN KEY(laboratory_id,customer_id) REFERENCES customers(laboratory_id,id),
 ADD FOREIGN KEY(laboratory_id,context_id) REFERENCES order_contexts(laboratory_id,id),
 ADD CHECK((contract_version=1 AND customer_id IS NULL AND context_id IS NULL)
  OR (contract_version=2 AND customer_id IS NOT NULL AND context_id IS NOT NULL));
CREATE FUNCTION protect_order_customer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF ROW(NEW.customer_id,NEW.capture_context_id,NEW.contract_version) IS DISTINCT FROM
 ROW(OLD.customer_id,OLD.capture_context_id,OLD.contract_version) THEN
 RAISE EXCEPTION 'immutable commercial ownership'; END IF; RETURN NEW; END $$;
CREATE TRIGGER immutable_order_customer BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION protect_order_customer();
CREATE FUNCTION protect_customer_kind() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF ROW(NEW.id,NEW.laboratory_id,NEW.kind) IS DISTINCT FROM ROW(OLD.id,OLD.laboratory_id,OLD.kind)
 THEN RAISE EXCEPTION 'immutable customer identity'; END IF; RETURN NEW; END $$;
CREATE TRIGGER immutable_customer_kind BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION protect_customer_kind();
CREATE INDEX orders_customer ON orders(laboratory_id,customer_id,id);
CREATE INDEX contexts_user ON order_contexts(laboratory_id,user_id,id);
GRANT SELECT ON customers,customer_dentists,order_contexts,order_context_grants,order_context_orders TO innovatech_api;
-- Locks require UPDATE privilege; runtime cannot actually mutate these relations.
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['customers','customer_dentists','order_contexts','order_context_grants','order_context_orders'] LOOP
 EXECUTE format('GRANT UPDATE ON %I TO innovatech_api',t);
 EXECUTE format('CREATE TRIGGER deny_runtime_update BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION deny_runtime_mutation()',t);
END LOOP; END $$;
