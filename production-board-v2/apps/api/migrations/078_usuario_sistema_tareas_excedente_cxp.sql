-- 078 · Seguimiento de la etapa 6 en el planificador y en CxP (decisiones de David del 2026-10-08: AUD-117, AUD-121 y AUD-122).
-- Una sola migración porque a este grupo se le reservó un solo número; cada sección es un tema aparte y ninguna trae datos de
-- ejemplo. AUD-115 (avisos que quedan resueltos) y AUD-116 (quién apaga «el excedente lo autoriza otra persona») no necesitan
-- migración: usan la resolución de avisos de la 071 y el permiso «Política de pagos manuales» de la 075.
--  1. AUD-121: cuenta «Sistema (planificador)» a cuyo nombre corre el planificador. La crean `npm run instalar`, la semilla de
--     desarrollo y, en una instalación existente, el migrador (src/usuario-sistema.js): esta migración solo deja su marca
--     (users.system_kind) y las guardas. No inicia sesión: nunca está activa, no tiene identidad del proveedor OIDC ni sesiones,
--     ni roles, ni concesiones, ni vínculo con dentistas; su nombre y su estado no se cambian. La API la deja fuera de Usuarios y
--     de los selectores de personas.
--  2. AUD-122: cada tarea del planificador con su interruptor, apagado de fábrica (scheduler_settings_versions.tasks). Una
--     revisión anterior a la 078 no tiene interruptores (NULL) y sigue corriendo las tres tareas que corría.
--  3. AUD-117 (AUD-110, H-96): el excedente de una factura de proveedor se recalcula con lo vigente (lo recibido que ampara,
--     neto de correcciones, y lo facturado antes de ella en facturas vigentes de su OC) con el total de la OC y la tolerancia
--     guardados al registrar, y puede subir o bajar. Cada autorización cubre el excedente que tenía la factura al autorizarse
--     (authorized_excess, lo fija la base); si el excedente sube por encima de lo autorizado, lo nuevo vuelve a pedir autorización.

-- ── 1. AUD-121 · Cuenta del sistema ─────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.users ADD COLUMN system_kind text CHECK(system_kind IN ('planificador')),
 ADD CONSTRAINT users_sistema_no_inicia_sesion CHECK(system_kind IS NULL OR NOT active);
COMMENT ON COLUMN public.users.system_kind IS
 'Cuenta del sistema (078, AUD-121): «planificador» es la cuenta a cuyo nombre corre el planificador. Nula: una persona.';
CREATE UNIQUE INDEX users_system_kind ON public.users(laboratory_id,system_kind) WHERE system_kind IS NOT NULL;

-- Su marca, su nombre y su estado no cambian (tampoco por las funciones de Administración, 020: admin_set_user_active,
-- self_set_display_name), ni una persona pasa a ser cuenta del sistema.
CREATE FUNCTION public.guard_system_user() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.system_kind IS DISTINCT FROM OLD.system_kind
  OR (OLD.system_kind IS NOT NULL AND ROW(NEW.display_name,NEW.active) IS DISTINCT FROM ROW(OLD.display_name,OLD.active))
 THEN RAISE EXCEPTION 'USUARIO_SISTEMA: la cuenta del sistema no se modifica ni una persona se convierte en ella'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_system_user() FROM PUBLIC;
CREATE TRIGGER guard_system_user BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_system_user();

-- Sin identidad, sesiones, roles, concesiones ni vínculos con dentistas.
CREATE FUNCTION public.guard_system_user_link() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=NEW.laboratory_id AND u.id=NEW.user_id AND u.system_kind IS NOT NULL) THEN
  RAISE EXCEPTION 'USUARIO_SISTEMA: la cuenta del sistema no inicia sesión ni tiene roles, permisos o vínculos (%)', TG_TABLE_NAME;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_system_user_link() FROM PUBLIC;
CREATE TRIGGER guard_system_user_link BEFORE INSERT OR UPDATE ON public.user_identities FOR EACH ROW EXECUTE FUNCTION public.guard_system_user_link();
CREATE TRIGGER guard_system_user_link BEFORE INSERT OR UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.guard_system_user_link();
CREATE TRIGGER guard_system_user_link BEFORE INSERT OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.guard_system_user_link();
CREATE TRIGGER guard_system_user_link BEFORE INSERT OR UPDATE ON public.user_grants FOR EACH ROW EXECUTE FUNCTION public.guard_system_user_link();
CREATE TRIGGER guard_system_user_link BEFORE INSERT OR UPDATE ON public.user_dentist_links FOR EACH ROW EXECUTE FUNCTION public.guard_system_user_link();

-- ── 2. AUD-122 · Interruptor de cada tarea del planificador ────────────────────────────────────────────────────────────────
-- {id de tarea: true|false}; una tarea ausente está apagada. La API valida que las claves sean tareas registradas.
ALTER TABLE public.scheduler_settings_versions ADD COLUMN tasks jsonb
 CHECK(tasks IS NULL OR (jsonb_typeof(tasks)='object' AND pg_column_size(tasks)<=4096));
COMMENT ON COLUMN public.scheduler_settings_versions.tasks IS
 'Interruptor de cada tarea (078, AUD-122), apagado de fábrica. NULL: revisión anterior a la 078 (corren las tres tareas de entonces).';

-- ── 3. AUD-117 · Recálculo del excedente con lo vigente ────────────────────────────────────────────────────────────────────
-- Inmutable salvo una anulación (034) o el recálculo del excedente de una factura vigente con comparación guardada (074): solo
-- cambian lo recibido que ampara (sus recepciones amparadas, netas de correcciones), lo facturado antes de ella (facturas
-- vigentes de su OC registradas antes, por número) y el excedente, que es el de la 074 con esos datos, el total de la OC y la
-- tolerancia guardados; puede subir o bajar. La anulación no cambia la comparación.
CREATE OR REPLACE FUNCTION public.guard_supplier_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE recibido numeric; antes numeric; tol numeric; calculado numeric;
BEGIN
 IF TG_OP='DELETE' OR OLD.cancelled_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.invoice_number,NEW.folio,NEW.supplier_id,NEW.purchase_order_id,NEW.supplier_folio,NEW.invoice_date,NEW.credit_days,
     NEW.due_date,NEW.amount,NEW.currency,NEW.notes,NEW.created_by,NEW.operation_id,NEW.created_at,NEW.order_total,NEW.tolerance_pct)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.invoice_number,OLD.folio,OLD.supplier_id,OLD.purchase_order_id,OLD.supplier_folio,OLD.invoice_date,OLD.credit_days,
     OLD.due_date,OLD.amount,OLD.currency,OLD.notes,OLD.created_by,OLD.operation_id,OLD.created_at,OLD.order_total,OLD.tolerance_pct)
 THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
 IF NEW.cancelled_at IS NULL THEN
  IF OLD.excess IS NULL OR NEW.excess IS NULL OR NEW.cancelled_by IS NOT NULL OR NEW.cancel_reason IS NOT NULL OR NEW.cancel_operation_id IS NOT NULL
  THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
  SELECT round(coalesce(sum(rl.quantity*rl.unit_cost),0),2) INTO recibido FROM public.supplier_invoice_receipts s
   JOIN public.inventory_purchase_receipt_lines_net rl ON (rl.laboratory_id,rl.receipt_id)=(s.laboratory_id,s.receipt_id)
   WHERE s.laboratory_id=NEW.laboratory_id AND s.invoice_id=NEW.id;
  SELECT coalesce(sum(i.amount),0) INTO antes FROM public.supplier_invoices i
   WHERE i.laboratory_id=NEW.laboratory_id AND i.purchase_order_id=OLD.purchase_order_id AND i.cancelled_at IS NULL AND i.invoice_number<OLD.invoice_number;
  tol:=1+coalesce(OLD.tolerance_pct,0)/100;
  calculado:=round(greatest(0,OLD.amount-recibido*tol,
   CASE WHEN OLD.order_total IS NULL THEN OLD.amount ELSE least(OLD.amount,antes+OLD.amount-OLD.order_total*tol) END),2);
  IF NEW.received_value IS DISTINCT FROM recibido OR NEW.invoiced_before IS DISTINCT FROM antes OR NEW.excess IS DISTINCT FROM calculado
  THEN RAISE EXCEPTION 'EXCEDENTE_RECALCULO: el excedente se recalcula solo con lo recibido que ampara la factura y lo facturado antes en facturas vigentes de su OC'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.received_value,NEW.invoiced_before,NEW.excess) IS DISTINCT FROM ROW(OLD.received_value,OLD.invoiced_before,OLD.excess)
 THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.id HAVING sum(a.amount)<>0)
 THEN RAISE EXCEPTION 'FACTURA_CON_PAGOS: la factura tiene pagos aplicados; reverse o reaplique los pagos antes de anularla'; END IF;
 RETURN NEW;
END $$;

-- Cada autorización cubre el excedente que la factura tenía al autorizarse. Las de antes de la 078 cubren el excedente que la
-- factura tiene hoy (hasta la 078 nunca subía: es lo mínimo que se sabe que cubrían).
ALTER TABLE public.supplier_invoice_excess_authorizations ADD COLUMN authorized_excess numeric(14,2);
ALTER TABLE public.supplier_invoice_excess_authorizations DISABLE TRIGGER immutable_supplier_invoice_excess_authorization;
UPDATE public.supplier_invoice_excess_authorizations z SET authorized_excess=coalesce(i.excess,0) FROM public.supplier_invoices i
 WHERE (i.laboratory_id,i.id)=(z.laboratory_id,z.invoice_id);
ALTER TABLE public.supplier_invoice_excess_authorizations ENABLE TRIGGER immutable_supplier_invoice_excess_authorization;
ALTER TABLE public.supplier_invoice_excess_authorizations ALTER COLUMN authorized_excess SET NOT NULL,
 ADD CONSTRAINT supplier_invoice_excess_authorizations_monto CHECK(authorized_excess>=0),
 DROP CONSTRAINT supplier_invoice_excess_authorizations_pkey,
 ADD PRIMARY KEY(laboratory_id,invoice_id,authorized_excess);
COMMENT ON TABLE public.supplier_invoice_excess_authorizations IS
 'Autorización para pagar lo que una factura de proveedor excede (074, AUD-14 b; 078, AUD-117): de otra persona, con motivo; cubre el excedente que tenía al autorizarse.';
COMMENT ON COLUMN public.supplier_invoice_excess_authorizations.authorized_excess IS
 'Excedente que cubre esta autorización (lo fija la base: el de la factura al autorizarse). Lo cubierto es el mayor de la factura.';

-- Solo para una factura vigente cuyo excedente pasa de lo ya autorizado; como 075, de otra persona salvo con la regla apagada.
CREATE OR REPLACE FUNCTION public.guard_supplier_invoice_excess_authorization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record; cubierto numeric;
BEGIN
 SELECT created_by,cancelled_at,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id FOR SHARE;
 IF i.cancelled_at IS NOT NULL OR coalesce(i.excess,0)=0 THEN
  RAISE EXCEPTION 'SIN_EXCEDENTE: solo se autoriza el excedente de una factura vigente que excede lo recibido o la OC';
 END IF;
 SELECT max(z.authorized_excess) INTO cubierto FROM public.supplier_invoice_excess_authorizations z WHERE z.laboratory_id=NEW.laboratory_id AND z.invoice_id=NEW.invoice_id;
 IF cubierto IS NOT NULL AND i.excess<=cubierto THEN
  RAISE EXCEPTION 'YA_AUTORIZADA: el excedente de la factura ya está autorizado';
 END IF;
 IF NEW.authorized_by=i.created_by AND coalesce((SELECT v.payload->>'excedente_autoriza_otra_persona' FROM public.settings_current s
     JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
     WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='finanzas.cxp'),'true')<>'false'
 THEN RAISE EXCEPTION 'AUTORIZA_OTRA_PERSONA: el excedente lo autoriza una persona distinta de quien registró la factura'; END IF;
 NEW.authorized_excess:=i.excess;
 NEW.authorized_at:=clock_timestamp();
 RETURN NEW;
END $$;

-- Al confirmar la transacción: lo aplicado a una factura no pasa de su importe menos lo que excede sin autorizar (el excedente
-- menos lo cubierto). Un reverso nunca lo impide.
CREATE OR REPLACE FUNCTION public.check_supplier_application_excess() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record; cubierto numeric; aplicado numeric;
BEGIN
 SELECT folio,amount,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id;
 SELECT coalesce(max(z.authorized_excess),0) INTO cubierto FROM public.supplier_invoice_excess_authorizations z
  WHERE z.laboratory_id=NEW.laboratory_id AND z.invoice_id=NEW.invoice_id;
 IF coalesce(i.excess,0)<=cubierto THEN RETURN NULL; END IF;
 SELECT coalesce(sum(a.amount),0) INTO aplicado FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 IF aplicado>i.amount-(i.excess-cubierto) THEN
  RAISE EXCEPTION 'EXCEDENTE_SIN_AUTORIZACION: la factura % excede lo recibido o la OC en % sin autorizar; ese importe no se paga sin autorización', i.folio, i.excess-cubierto;
 END IF;
 RETURN NULL;
END $$;

-- ── 4. Privilegios del runtime (src/privilegios/078_usuario_sistema_tareas_excedente_cxp.js) ─────────────────────────────────
-- El recálculo escribe además lo facturado antes de la factura, limitado por guard_supplier_invoice.
GRANT UPDATE(invoiced_before) ON public.supplier_invoices TO innovatech_api;
