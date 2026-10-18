-- Captura F5/F6: borrador nativo, publicación, envío único e historia. Preserva protocolo anterior.
-- Sin sidecar de borradores, datos reales, inventario ni congelamiento financiero (101).
ALTER TABLE public.orders ALTER COLUMN submitted_by DROP NOT NULL,ALTER COLUMN submitted_at DROP NOT NULL,
 ADD COLUMN submitted_context_id uuid,ADD COLUMN capture_schema text CHECK(capture_schema IS NULL OR capture_schema='captura-v1'),
 ADD FOREIGN KEY(laboratory_id,submitted_context_id) REFERENCES public.order_contexts(laboratory_id,id);
ALTER TABLE public.operations ADD COLUMN capture_schema text CHECK(capture_schema IS NULL OR capture_schema='captura-v1');
ALTER TABLE public.operations DROP CONSTRAINT operations_requesting_dentist_by_command,
 ADD CONSTRAINT operations_requesting_dentist_by_command CHECK(
 CASE WHEN capture_schema='captura-v1' THEN requesting_dentist_id IS NOT NULL
 ELSE (command='enviarOrden')=(requesting_dentist_id IS NOT NULL) END);
-- capture_operation_dentist: recuperación de operaciones de captura conserva solicitante.

ALTER TABLE public.order_admin ALTER COLUMN folio DROP NOT NULL,
 DROP CONSTRAINT order_admin_review_status_check,
 ADD CONSTRAINT order_admin_review_status_check CHECK(review_status IN ('borrador','en_revision','requiere_correccion','revisada_conforme')),
 ADD COLUMN published_at timestamptz,ADD COLUMN published_by uuid,ADD COLUMN quote_valid_until date,
 ADD COLUMN discarded_at timestamptz,ADD COLUMN discarded_by uuid,
 ADD CONSTRAINT capture_folio_pair CHECK((folio IS NULL)=(folio_number IS NULL)),
 ADD CONSTRAINT capture_publication_pair CHECK((published_at IS NULL)=(published_by IS NULL) AND (published_at IS NULL)=(quote_valid_until IS NULL)),
 ADD CONSTRAINT capture_discard_pair CHECK((discarded_at IS NULL)=(discarded_by IS NULL) AND (discarded_at IS NULL OR review_status='borrador')),
 ADD FOREIGN KEY(laboratory_id,published_by) REFERENCES public.users(laboratory_id,id),
 ADD FOREIGN KEY(laboratory_id,discarded_by) REFERENCES public.users(laboratory_id,id);
-- Una secuencia no retrocede: conservar también los valores consumidos no presentes en filas.
DO $$ DECLARE highwater bigint;used boolean;sequence_name text;maximum bigint; BEGIN
 sequence_name:=pg_get_serial_sequence('public.order_admin','folio_number');
 EXECUTE format('SELECT last_value,is_called FROM %s',sequence_name) INTO highwater,used;
 SELECT coalesce(max(folio_number),0) INTO maximum FROM public.order_admin;
 ALTER TABLE public.order_admin ALTER COLUMN folio_number DROP IDENTITY;
 CREATE SEQUENCE public.order_capture_folio_seq;
 PERFORM setval('public.order_capture_folio_seq',greatest(highwater,maximum,1),used OR maximum>0);
END $$;
ALTER TABLE public.order_admin ALTER COLUMN folio_number DROP NOT NULL;
DROP TRIGGER order_folio ON public.order_admin;
CREATE OR REPLACE FUNCTION public.order_folio() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cfg jsonb;prefix text:='';width integer:=4;schema text;
BEGIN
 SELECT capture_schema INTO schema FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF TG_OP='UPDATE' AND OLD.folio_number IS NOT NULL THEN RETURN NEW; END IF;
 IF schema='captura-v1' AND NEW.review_status='borrador' AND NEW.published_at IS NULL THEN
  NEW.folio_number:=NULL;NEW.folio:=NULL;RETURN NEW;
 END IF;
 SELECT v.payload INTO cfg FROM public.settings_current s JOIN public.settings_versions v USING(laboratory_id,scope,revision)
 WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='ordenes.folio';
 IF schema='captura-v1' THEN
  IF cfg IS NULL OR jsonb_typeof(cfg->'prefijo') IS DISTINCT FROM 'string' OR (cfg->>'prefijo')!~'^[A-Za-z0-9-]{0,10}$'
   OR coalesce(cfg->>'relleno','')!~'^[1-9][0-9]*$' OR (cfg->>'relleno')::numeric NOT BETWEEN 1 AND 10
   THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_folio_configuration',MESSAGE='CONFIGURACION_PENDIENTE: falta configurar el folio del laboratorio.'; END IF;
  prefix:=cfg->>'prefijo';width:=(cfg->>'relleno')::integer;
 ELSIF cfg IS NOT NULL THEN
  prefix:=coalesce(cfg->>'prefijo','');IF prefix!~'^[A-Za-z0-9-]{0,10}$' THEN prefix:='';END IF;
  width:=least(greatest(coalesce((cfg->>'relleno')::integer,4),1),10);
 END IF;
 NEW.folio_number:=nextval('public.order_capture_folio_seq');
 NEW.folio:=prefix||lpad(NEW.folio_number::text,greatest(width,length(NEW.folio_number::text)),'0');RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.order_folio() FROM PUBLIC;
CREATE TRIGGER order_folio BEFORE INSERT OR UPDATE ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.order_folio();
CREATE OR REPLACE FUNCTION public.order_admin_on_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.order_admin(laboratory_id,order_id,review_status) VALUES(NEW.laboratory_id,NEW.id,
  CASE WHEN NEW.capture_schema='captura-v1' AND NEW.submitted_at IS NULL THEN 'borrador' ELSE 'en_revision' END);
 IF NEW.submitted_at IS NOT NULL THEN
  INSERT INTO public.order_events(laboratory_id,id,order_id,at,actor_id,kind,type,title,data)
  VALUES(NEW.laboratory_id,gen_random_uuid(),NEW.id,NEW.submitted_at,NEW.submitted_by,'recibido','orden_enviada','Orden recibida para revisión',jsonb_build_object('contract_version',NEW.contract_version::text));
 END IF;RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.guard_order_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.header_revision NOT IN (OLD.header_revision,OLD.header_revision+1)
  OR ROW(NEW.laboratory_id,NEW.id,NEW.captured_by,NEW.created_at,NEW.capture_schema) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.captured_by,OLD.created_at,OLD.capture_schema)
 THEN RAISE EXCEPTION 'order revision transition not allowed';END IF;
 IF OLD.capture_schema IS DISTINCT FROM 'captura-v1' THEN
  IF ROW(NEW.submitted_by,NEW.submitted_at,NEW.submitted_context_id) IS DISTINCT FROM ROW(OLD.submitted_by,OLD.submitted_at,OLD.submitted_context_id) THEN RAISE EXCEPTION 'immutable submission';END IF;
 ELSIF OLD.submitted_at IS NOT NULL THEN
  IF ROW(NEW.submitted_by,NEW.submitted_at,NEW.submitted_context_id) IS DISTINCT FROM ROW(OLD.submitted_by,OLD.submitted_at,OLD.submitted_context_id) THEN RAISE EXCEPTION 'immutable submission';END IF;
 ELSIF (NEW.submitted_at IS NULL)<>(NEW.submitted_by IS NULL) OR (NEW.submitted_at IS NULL)<>(NEW.submitted_context_id IS NULL) THEN RAISE EXCEPTION 'incomplete submission';
 END IF;RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.guard_order_admin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE schema text;
BEGIN
 SELECT capture_schema INTO schema FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF schema IS DISTINCT FROM 'captura-v1' THEN

 IF ROW(NEW.laboratory_id,NEW.order_id,NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id,OLD.folio_number,OLD.folio)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  -- El importe congelado y la aprobación no cambian una vez fijados.
  OR (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by,NEW.amount,NEW.amount_source,NEW.price_list_id,NEW.discount_pct)
      IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by,OLD.amount,OLD.amount_source,OLD.price_list_id,OLD.discount_pct))
  OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
  OR (OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme')
  -- D2 (a): una orden cancelada ya no cambia; cancelar solo fija la cancelación (nada más cambia en esa misma escritura).
  OR OLD.cancelled_at IS NOT NULL
  OR (NEW.cancelled_at IS NOT NULL AND ROW(NEW.priority,NEW.site_id,NEW.committed_due_date,NEW.review_status,NEW.incorporation_status,NEW.amount,
      NEW.amount_source,NEW.price_list_id,NEW.discount_pct,NEW.approved_at,NEW.approved_by,NEW.delivered_at)
      IS DISTINCT FROM ROW(OLD.priority,OLD.site_id,OLD.committed_due_date,OLD.review_status,OLD.incorporation_status,OLD.amount,
      OLD.amount_source,OLD.price_list_id,OLD.discount_pct,OLD.approved_at,OLD.approved_by,OLD.delivered_at))
 THEN RAISE EXCEPTION 'order administration transition not allowed'; END IF;
 -- D27: la orden se cancela cuando ninguna de sus unidades sigue en producción (las suyas se cancelan con ella).
 IF NEW.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id
   AND pu.status IN ('en_flujo','lista')) THEN
  RAISE EXCEPTION 'an order with units in production is cancelled together with them';
 END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.order_id) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id) OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'order administration transition not allowed';END IF;
 IF OLD.folio_number IS NOT NULL AND ROW(NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.folio_number,OLD.folio) THEN RAISE EXCEPTION 'immutable order folio';END IF;
 IF OLD.published_at IS NOT NULL AND ROW(NEW.published_at,NEW.published_by,NEW.quote_valid_until) IS DISTINCT FROM ROW(OLD.published_at,OLD.published_by,OLD.quote_valid_until) THEN RAISE EXCEPTION 'immutable publication';END IF;
 IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL AND OLD.review_status<>'borrador' THEN RAISE EXCEPTION 'publication requires draft';END IF;
 IF OLD.review_status<>'borrador' AND NEW.review_status='borrador' THEN RAISE EXCEPTION 'order never returns to draft';END IF;
 IF OLD.review_status='borrador' AND NEW.review_status NOT IN ('borrador','en_revision') THEN RAISE EXCEPTION 'draft first becomes submitted';END IF;
 IF ROW(NEW.discarded_at,NEW.discarded_by) IS DISTINCT FROM ROW(OLD.discarded_at,OLD.discarded_by) AND (OLD.review_status<>'borrador' OR NEW.review_status<>'borrador') THEN RAISE EXCEPTION 'trash requires draft';END IF;
 IF OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by) IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by) THEN RAISE EXCEPTION 'immutable acceptance';END IF;
 IF OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme' THEN RAISE EXCEPTION 'acceptance compensation required';END IF;
 IF OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at THEN RAISE EXCEPTION 'immutable delivery';END IF;
 IF NEW.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND status IN ('en_flujo','lista')) THEN RAISE EXCEPTION 'an order with units in production is cancelled together with them';END IF;
 NEW.updated_at:=clock_timestamp();RETURN NEW;
END $$;
CREATE TABLE public.order_state_changes(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,order_revision bigint NOT NULL CHECK(order_revision>0),
 admin_revision bigint NOT NULL CHECK(admin_revision>0),
 kind text NOT NULL CHECK(kind IN ('publicacion','envio','descarte','restauracion','cancelacion','descancelacion','retiro_trabajo','cancelacion_trabajo','restauracion_trabajo')),
 from_state text NOT NULL,to_state text NOT NULL,side text NOT NULL CHECK(side IN ('clinica','laboratorio')),
 work_id uuid,reason_catalog text,reason_code text,reason_label text,reason_text text CHECK(length(reason_text)<=500),related_order_id uuid,
 actor_id uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,order_revision,kind),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,reason_catalog,reason_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,related_order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK((kind IN ('retiro_trabajo','cancelacion_trabajo','restauracion_trabajo'))=(work_id IS NOT NULL)),
 CHECK((kind IN ('cancelacion','descancelacion','retiro_trabajo','cancelacion_trabajo','restauracion_trabajo'))=(reason_code IS NOT NULL AND reason_catalog IS NOT NULL AND reason_label IS NOT NULL)),
 CHECK(kind NOT IN ('descancelacion','restauracion_trabajo') OR reason_text IS NOT NULL AND length(btrim(reason_text)) BETWEEN 1 AND 500),
 CHECK(related_order_id IS NULL OR related_order_id<>order_id));
CREATE INDEX order_state_changes_order ON public.order_state_changes(laboratory_id,order_id,at,id);
CREATE TRIGGER immutable_order_state_change BEFORE UPDATE OR DELETE ON public.order_state_changes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_submission_event() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.capture_schema='captura-v1' AND OLD.submitted_at IS NULL AND NEW.submitted_at IS NOT NULL THEN
  INSERT INTO public.order_events(laboratory_id,id,order_id,at,actor_id,kind,type,title,data) VALUES(NEW.laboratory_id,gen_random_uuid(),NEW.id,NEW.submitted_at,NEW.submitted_by,'recibido','orden_enviada','Orden recibida para revisión',jsonb_build_object('contract_version',NEW.contract_version::text));
 END IF;RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_submission_event() FROM PUBLIC;
CREATE TRIGGER capture_submission_event AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.capture_submission_event();
-- Comprobar al final de la transacción la equivalencia entre borrador y envío.
CREATE FUNCTION public.check_capture_cycle() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item record;target uuid;
BEGIN
 IF TG_TABLE_NAME='orders' THEN target:=NEW.id;ELSE target:=NEW.order_id;END IF;
 SELECT o.*,a.review_status,a.published_at,a.folio_number,a.folio,a.discarded_at INTO item FROM public.orders o JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=NEW.laboratory_id AND o.id=target;
 IF item.capture_schema IS DISTINCT FROM 'captura-v1' THEN RETURN NULL;END IF;
 IF (item.review_status='borrador')<>(item.submitted_at IS NULL) OR (item.submitted_at IS NULL)<>(item.submitted_by IS NULL) OR (item.submitted_at IS NULL)<>(item.submitted_context_id IS NULL) THEN RAISE EXCEPTION 'capture draft/submission mismatch';END IF;
 IF (item.review_status='borrador' AND item.published_at IS NULL)<>(item.folio_number IS NULL AND item.folio IS NULL) THEN RAISE EXCEPTION 'capture private draft/folio mismatch';END IF;
 IF item.submitted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_contexts WHERE laboratory_id=item.laboratory_id AND id=item.submitted_context_id AND user_id=item.submitted_by AND (customer_id=item.customer_id OR(kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'))) THEN RAISE EXCEPTION 'capture submitting context mismatch';END IF;
 IF TG_OP='UPDATE' AND TG_TABLE_NAME='order_admin' THEN
  IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_state_changes WHERE laboratory_id=NEW.laboratory_id AND order_id=target AND kind='publicacion' AND admin_revision=NEW.revision) THEN RAISE EXCEPTION 'publication history required';END IF;
  IF ROW(OLD.discarded_at,OLD.discarded_by) IS DISTINCT FROM ROW(NEW.discarded_at,NEW.discarded_by) AND NOT EXISTS(SELECT 1 FROM public.order_state_changes WHERE laboratory_id=NEW.laboratory_id AND order_id=target AND kind=CASE WHEN NEW.discarded_at IS NULL THEN 'restauracion' ELSE 'descarte' END AND admin_revision=NEW.revision) THEN RAISE EXCEPTION 'trash history required';END IF;
  IF ROW(OLD.cancelled_at,OLD.cancelled_by) IS DISTINCT FROM ROW(NEW.cancelled_at,NEW.cancelled_by) AND NOT EXISTS(SELECT 1 FROM public.order_state_changes WHERE laboratory_id=NEW.laboratory_id AND order_id=target AND kind=CASE WHEN NEW.cancelled_at IS NULL THEN 'descancelacion' ELSE 'cancelacion' END AND admin_revision=NEW.revision) THEN RAISE EXCEPTION 'cancellation history required';END IF;
 END IF;
 IF TG_OP='UPDATE' AND TG_TABLE_NAME='orders' THEN
  IF OLD.submitted_at IS NULL AND NEW.submitted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_state_changes WHERE laboratory_id=NEW.laboratory_id AND order_id=target AND kind='envio' AND order_revision=NEW.revision) THEN RAISE EXCEPTION 'submission history required';END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_capture_cycle() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_capture_cycle_order AFTER INSERT OR UPDATE ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_capture_cycle();
CREATE CONSTRAINT TRIGGER check_capture_cycle_admin AFTER INSERT OR UPDATE ON public.order_admin DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_capture_cycle();
-- Aceptación guarda qué versión se revisó. FK quote_revision se agrega en101.
ALTER TABLE public.order_reviews ADD COLUMN reviewed_order_revision bigint CHECK(reviewed_order_revision>0),ADD COLUMN quote_revision bigint CHECK(quote_revision>0),ADD COLUMN requested_due_date_response text CHECK(requested_due_date_response IN ('aceptada','contrapropuesta'));
INSERT INTO public.commands(name) VALUES('guardarBorradorCaptura'),('publicarPresupuestoCaptura'),('convertirPresupuestoCaptura'),('enviarBorradorCaptura'),('descartarBorradorCaptura'),('restaurarBorradorCaptura') ON CONFLICT DO NOTHING;
GRANT SELECT,INSERT ON public.order_state_changes TO innovatech_api;
GRANT UPDATE(submitted_by,submitted_at,submitted_context_id) ON public.orders TO innovatech_api;
GRANT UPDATE(published_at,published_by,quote_valid_until,discarded_at,discarded_by) ON public.order_admin TO innovatech_api;

-- La historia se vincula a una intención reservada y al contexto de su actor.
CREATE FUNCTION public.guard_capture_state_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cmd text;ctx public.order_contexts;ord public.orders;admin_rev bigint;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS NULL OR NOT ((NEW.kind='publicacion' AND cmd='publicarPresupuestoCaptura')
  OR(NEW.kind='envio' AND cmd IN('enviarBorradorCaptura','enviarOrden','registrarOrdenCaptura','convertirPresupuestoCaptura'))
  OR(NEW.kind='descarte' AND cmd='descartarBorradorCaptura') OR(NEW.kind='restauracion' AND cmd='restaurarBorradorCaptura')
  OR(NEW.kind='cancelacion' AND cmd IN('cancelarOrden','cancelarOrdenCaptura')) OR(NEW.kind='descancelacion' AND cmd IN('descancelarOrden','descancelarOrdenCaptura'))
  OR(NEW.kind='retiro_trabajo' AND cmd IN('retirarTrabajo','retirarTrabajoCaptura')) OR(NEW.kind='cancelacion_trabajo' AND cmd IN('cancelarTrabajo','cancelarTrabajoCaptura'))
  OR(NEW.kind='restauracion_trabajo' AND cmd IN('restaurarTrabajo','restaurarTrabajoCaptura')))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_command',MESSAGE='La historia exige una operación reservada para esta intención.';END IF;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;
 IF NOT FOUND OR NEW.side IS DISTINCT FROM (CASE WHEN ctx.kind IN('lab_staff','lab_admin','technician') THEN 'laboratorio' ELSE 'clinica' END) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_actor_context',MESSAGE='La historia exige el contexto vigente del actor.';END IF;
 SELECT * INTO ord FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT revision INTO admin_rev FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF NEW.admin_revision IS NOT NULL AND NEW.admin_revision<>admin_rev THEN RAISE EXCEPTION 'capture history administration revision mismatch';END IF;
 NEW.admin_revision:=admin_rev;
 IF NEW.order_revision<>ord.revision OR(ctx.customer_id IS NOT NULL AND ctx.customer_id<>ord.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_order_context',MESSAGE='La historia no corresponde a la revisión o alcance de la orden.';END IF;
 IF NEW.kind IN('descarte','restauracion') AND ord.captured_by<>NEW.actor_id THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_trash_owner',MESSAGE='Solo el autor administra su papelera.';END IF;
 IF NEW.kind='publicacion' AND NEW.side<>'laboratorio' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_publication_lab',MESSAGE='Solo el laboratorio publica presupuestos.';END IF;
 IF NEW.related_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.related_order_id AND customer_id=ord.customer_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_related_customer',MESSAGE='La orden relacionada debe pertenecer al mismo cliente.';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_state_change() FROM PUBLIC;
CREATE TRIGGER guard_capture_state_change BEFORE INSERT ON public.order_state_changes FOR EACH ROW EXECUTE FUNCTION public.guard_capture_state_change();
CREATE FUNCTION public.guard_capture_demand() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.type='orden_enviada' AND EXISTS(SELECT 1 FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id AND capture_schema='captura-v1')
  AND NOT EXISTS(SELECT 1 FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND review_status='revisada_conforme' AND approved_at IS NOT NULL AND cancelled_at IS NULL)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_demand_after_acceptance',MESSAGE='La captura emite demanda solo al aceptar el pedido.';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_demand() FROM PUBLIC;
CREATE TRIGGER guard_capture_demand BEFORE INSERT ON public.business_events FOR EACH ROW EXECUTE FUNCTION public.guard_capture_demand();
