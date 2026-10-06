-- H02.2: administer one grant; no payment ledger or monetary side effect.
ALTER TABLE order_contexts DROP CONSTRAINT order_contexts_kind_check;
ALTER TABLE order_contexts ADD CONSTRAINT order_contexts_kind_check CHECK(kind IN ('independent_dentist','clinic_dentist','clinic_admin','lab_staff','technician','lab_admin'));
ALTER TABLE order_contexts DROP CONSTRAINT order_contexts_check1;
ALTER TABLE order_contexts ADD CONSTRAINT order_contexts_check1 CHECK((kind IN ('technician','lab_admin'))=(customer_id IS NULL));
ALTER TABLE order_context_grants DROP CONSTRAINT order_context_grants_permission_check;
ALTER TABLE order_context_grants ADD CONSTRAINT order_context_grants_permission_check CHECK(permission IN ('orders.create','orders.read','orders.economy.read','payments.manual.record','payments.manual.delegate'));

CREATE TABLE manual_payment_grant_state (
 laboratory_id uuid NOT NULL, context_id uuid NOT NULL, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 PRIMARY KEY(laboratory_id,context_id), FOREIGN KEY(laboratory_id,context_id) REFERENCES order_contexts(laboratory_id,id)
);
CREATE TABLE manual_payment_grant_operations (
 laboratory_id uuid NOT NULL, actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 context_id uuid NOT NULL, target_context_id uuid NOT NULL, request_hash text NOT NULL, result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,target_context_id) REFERENCES order_contexts(laboratory_id,id)
);
CREATE TABLE manual_payment_grant_events (
 laboratory_id uuid NOT NULL, actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 target_context_id uuid NOT NULL, before_enabled boolean NOT NULL, after_enabled boolean NOT NULL,
 revision bigint NOT NULL CHECK(revision>0), occurred_at timestamptz NOT NULL DEFAULT now(),
 CHECK(before_enabled<>after_enabled), PRIMARY KEY(laboratory_id,target_context_id,revision),
 UNIQUE(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES manual_payment_grant_operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,target_context_id) REFERENCES order_contexts(laboratory_id,id)
);
-- Existing grant table remains sole authority. Runtime may change only this permission,
-- never delegation, role, customer relationships, or grants of external contexts.
CREATE FUNCTION restrict_manual_grant_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item order_context_grants;
BEGIN
 IF TG_OP='DELETE' THEN item:=OLD; ELSE item:=NEW; END IF;
 IF current_user='innovatech_api' AND (item.permission<>'payments.manual.record' OR NOT EXISTS(
  SELECT 1 FROM order_contexts c JOIN users u ON (u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)
  WHERE c.laboratory_id=item.laboratory_id AND c.id=item.context_id AND c.active AND u.active
   AND c.kind IN ('lab_staff','technician','lab_admin'))) THEN RAISE EXCEPTION 'manual grant scope denied'; END IF;
 RETURN item;
END $$;
CREATE TRIGGER restrict_manual_grant BEFORE INSERT OR DELETE ON order_context_grants FOR EACH ROW EXECUTE FUNCTION restrict_manual_grant_mutation();
GRANT INSERT,DELETE ON order_context_grants TO innovatech_api;
GRANT SELECT,INSERT ON manual_payment_grant_state,manual_payment_grant_operations,manual_payment_grant_events TO innovatech_api;
GRANT UPDATE(revision) ON manual_payment_grant_state TO innovatech_api;
GRANT UPDATE(result) ON manual_payment_grant_operations TO innovatech_api;
CREATE TRIGGER immutable_manual_grant_event BEFORE UPDATE OR DELETE ON manual_payment_grant_events FOR EACH ROW EXECUTE FUNCTION deny_runtime_mutation();
