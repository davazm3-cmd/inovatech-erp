-- Relationship IDs remain stable: revoke active/grants, create a new relationship
-- for a different user/customer/dentist. Never repurpose capture_context_id history.
CREATE FUNCTION protect_order_context_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF ROW(NEW.laboratory_id,NEW.id,NEW.user_id,NEW.kind,NEW.customer_id,NEW.dentist_id)
 IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.user_id,OLD.kind,OLD.customer_id,OLD.dentist_id)
 THEN RAISE EXCEPTION 'immutable order context identity'; END IF; RETURN NEW; END $$;
CREATE TRIGGER immutable_order_context_identity BEFORE UPDATE ON order_contexts
 FOR EACH ROW EXECUTE FUNCTION protect_order_context_identity();
