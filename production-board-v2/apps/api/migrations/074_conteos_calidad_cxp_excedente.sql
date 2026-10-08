-- 074 · Etapa 5 de la auditoría del 2026-10-06 en Inventarios, compras, CxP y Calidad (decisiones de David del 2026-10-06,
-- ERP-DECISIONES-PENDIENTES.md §4.13). Cada parte cita su ficha:
--  1. AUD-09 (conteos, H-42): permiso propio «Política de conteos» (`inventario.politica_conteos`), fuera de Almacén, como la
--     política de compras (043). Aquí no se concede a ningún rol: de fábrica lo tiene solo Administración (la instalación y la
--     semilla le dan los permisos que no son protegidos ni de «Pagos y costos»). La regla «aprueba otra persona» la aplica el código.
--  2. AUD-15 (folios, H-90): los folios de Calidad (NC-AAAA-NNN y RT-AAAA-NNN) toman el año en la hora del laboratorio y la
--     numeración reinicia cada año, con un contador por laboratorio, tipo y año (bloqueo de fila al tomar el número). La zona la
--     fija la API en la transacción (`innovatech.zona_laboratorio`, la de su configuración: nunca la del navegador); sin ella se usa
--     la zona de la sesión. Los folios existentes no cambian y el contador de cada año sigue después del mayor ya emitido. Los
--     folios internos pueden tener huecos (una operación que se rechaza consume su número): no son fiscales (AUD-15).
--     Las notas de crédito de CxC llevan su propio prefijo, «NCR-» (H-56): «NC-» queda solo para las no conformidades. Las
--     notas existentes conservan su folio.
--  3. AUD-10 (H-98): al cancelar una orden, sus no conformidades abiertas o en revisión se cierran solas con la resolución
--     «Orden cancelada» (quién y cuándo, los de la cancelación), sin borrarse, con su evento en la orden y su entrada en la
--     bitácora. Calidad puede reabrir una no conformidad cerrada, con motivo (quién, cuándo y por qué quedan en la fila; la
--     resolución anterior, en la bitácora).
--  4. AUD-14 (a) (H-95): devolver material como excedente (por la UP o al resolver lo asignado) registra en el mismo paso una
--     diferencia aceptada «no fue necesario» (D20) por esa cantidad, ligada a la entrada de custodia de la devolución. Es la única
--     diferencia «no fue necesario» que admite consumo registrado y una cantidad menor que el pendiente: la línea sigue pendiente
--     por el resto.
--  5. AUD-14 (b) (H-96): la factura del proveedor se compara al registrarse con lo recibido que ampara y con el total neto de la
--     OC (más lo ya facturado de esa OC), con la tolerancia vigente de finanzas.cxp (vacía de fábrica: toda diferencia cuenta).
--     Lo que excede no se paga sin la autorización de otra persona, con motivo (supplier_invoice_excess_authorizations). Las
--     facturas de antes de la 074 no tienen comparación guardada (columnas nulas) y no cambian.
--  6. AUD-14 (b) (H-102): una OC con factura vigente no se cancela (primero se anula la factura).

-- 1. Permiso de la política de conteos ----------------------------------------------------------------------------------------
INSERT INTO public.permissions(code) VALUES ('inventario.politica_conteos');

-- 2. Folios de Calidad por año del laboratorio ---------------------------------------------------------------------------------
CREATE TABLE public.quality_folio_counters (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 kind text NOT NULL CHECK(kind IN ('NC','RT')),
 year integer NOT NULL CHECK(year BETWEEN 2000 AND 9999),
 last_number bigint NOT NULL CHECK(last_number>0),
 PRIMARY KEY(laboratory_id,kind,year)
);
COMMENT ON TABLE public.quality_folio_counters IS
 'Último consecutivo de los folios de Calidad por laboratorio, tipo (NC, RT) y año del laboratorio (074, AUD-15). Solo lo escriben los disparadores de folio.';
-- El año en curso de un laboratorio arranca después del mayor folio ya emitido con ese año (los de antes de la 074 usaban un
-- consecutivo global): nunca se repite un folio.
INSERT INTO public.quality_folio_counters(laboratory_id,kind,year,last_number)
 SELECT laboratory_id,'NC',split_part(code,'-',2)::integer,max(split_part(code,'-',3)::bigint) FROM public.nonconformities
 WHERE code ~ '^NC-[0-9]{4}-[0-9]+$' GROUP BY laboratory_id,split_part(code,'-',2);
INSERT INTO public.quality_folio_counters(laboratory_id,kind,year,last_number)
 SELECT laboratory_id,'RT',split_part(code,'-',2)::integer,max(split_part(code,'-',3)::bigint) FROM public.reworks
 WHERE code ~ '^RT-[0-9]{4}-[0-9]+$' GROUP BY laboratory_id,split_part(code,'-',2);

-- Siguiente folio de Calidad: año del instante en la zona del laboratorio y consecutivo de ese año (el alta del contador o su
-- incremento bloquean la fila hasta el fin de la transacción: dos altas del mismo año no toman el mismo número).
CREATE FUNCTION public.quality_next_folio(lab uuid, prefix text, at timestamptz) RETURNS text
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE zona text:=nullif(btrim(current_setting('innovatech.zona_laboratorio',true)),''); y integer; n bigint;
BEGIN
 IF zona IS NULL THEN y:=extract(year FROM at)::integer; ELSE y:=extract(year FROM (at AT TIME ZONE zona))::integer; END IF;
 INSERT INTO public.quality_folio_counters AS q(laboratory_id,kind,year,last_number) VALUES(lab,prefix,y,1)
 ON CONFLICT (laboratory_id,kind,year) DO UPDATE SET last_number=q.last_number+1 RETURNING q.last_number INTO n;
 RETURN prefix||'-'||y::text||'-'||lpad(n::text,greatest(3,length(n::text)),'0');
END $$;
REVOKE ALL ON FUNCTION public.quality_next_folio(uuid,text,timestamptz) FROM PUBLIC;
-- Los disparadores de folio escriben el contador como dueño de la base: el runtime no recibe privilegios sobre él.
CREATE OR REPLACE FUNCTION public.nc_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN NEW.code:=public.quality_next_folio(NEW.laboratory_id,'NC',NEW.created_at); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.nc_code() FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.rework_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN NEW.code:=public.quality_next_folio(NEW.laboratory_id,'RT',NEW.created_at); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.rework_code() FROM PUBLIC;

-- Notas de crédito de CxC: prefijo propio (las existentes no cambian).
CREATE OR REPLACE FUNCTION public.credit_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='NCR-'||lpad(NEW.credit_number::text,greatest(5,length(NEW.credit_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.credit_folio() FROM PUBLIC;

-- 3. No conformidades de una orden cancelada y reapertura ----------------------------------------------------------------------
ALTER TABLE public.nonconformities
 ADD COLUMN reopened_at timestamptz, ADD COLUMN reopened_by uuid, ADD COLUMN reopen_reason text, ADD COLUMN reopen_operation_id uuid,
 ADD CONSTRAINT nonconformities_reapertura CHECK((reopened_at IS NULL)=(reopened_by IS NULL) AND (reopened_at IS NULL)=(reopen_reason IS NULL)
  AND (reopened_at IS NULL)=(reopen_operation_id IS NULL) AND (reopen_reason IS NULL OR length(btrim(reopen_reason)) BETWEEN 1 AND 1000)),
 ADD CONSTRAINT nonconformities_reapertura_operacion FOREIGN KEY(laboratory_id,reopened_by,reopen_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);
COMMENT ON COLUMN public.nonconformities.reopened_at IS
 'Última reapertura (074, AUD-10): quién, cuándo, por qué y con qué operación. La resolución anterior queda en la bitácora.';

-- Transiciones: abierta ↔ en revisión, cualquiera de las dos → cerrada, y cerrada → abierta solo como reapertura (fija la
-- reapertura y deja la no conformidad sin resolución ni cierre). La reapertura no cambia en ninguna otra transición.
CREATE OR REPLACE FUNCTION public.guard_nonconformity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE reabre boolean:=ROW(NEW.reopened_at,NEW.reopened_by,NEW.reopen_reason,NEW.reopen_operation_id)
  IS DISTINCT FROM ROW(OLD.reopened_at,OLD.reopened_by,OLD.reopen_reason,OLD.reopen_operation_id);
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.nc_number,NEW.code,NEW.unit_id,NEW.order_id,NEW.inspection_id,NEW.severity,NEW.description,NEW.station_id,NEW.detected_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.nc_number,OLD.code,OLD.unit_id,OLD.order_id,OLD.inspection_id,OLD.severity,OLD.description,OLD.station_id,OLD.detected_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR (OLD.status='cerrada' AND NOT (NEW.status='abierta' AND reabre AND NEW.reopened_at IS NOT NULL))
  OR (reabre AND NOT (OLD.status='cerrada' AND NEW.status='abierta'))
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierta' AND NEW.status IN ('en_revision','cerrada')) OR (OLD.status='en_revision' AND NEW.status IN ('abierta','cerrada'))
   OR (OLD.status='cerrada' AND NEW.status='abierta'))
 THEN RAISE EXCEPTION 'nonconformity transition not allowed'; END IF;
 RETURN NEW;
END $$;

-- AUD-10: la cancelación de una orden (order_admin.cancelled_at, D2 a y D27) cierra sus no conformidades abiertas o en revisión
-- en la misma operación: resolución «Orden cancelada», cerradas por quien cancela y en el instante de la cancelación. Deja un
-- evento en la orden y una entrada por no conformidad en la bitácora de Calidad.
CREATE FUNCTION public.close_nonconformities_on_order_cancel() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE x record; codigos text[]:='{}';
BEGIN
 FOR x IN SELECT n.id,n.code,n.status,n.unit_id FROM public.nonconformities n WHERE n.laboratory_id=NEW.laboratory_id AND n.order_id=NEW.order_id
   AND n.status IN ('abierta','en_revision') ORDER BY n.id FOR UPDATE LOOP
  UPDATE public.nonconformities SET status='cerrada',resolution='Orden cancelada',closed_by=NEW.cancelled_by,closed_at=NEW.cancelled_at,revision=revision+1
   WHERE laboratory_id=NEW.laboratory_id AND id=x.id;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(NEW.laboratory_id,gen_random_uuid(),NEW.cancelled_by,NEW.cancel_operation_id,'calidad','no_conformidad',x.id,'nc_cerrada_por_cancelacion',
   jsonb_build_object('code',x.code,'previous_status',x.status,'resolution','Orden cancelada','order_folio',NEW.folio,'cancel_reason',NEW.cancel_reason));
  codigos:=codigos||x.code;
 END LOOP;
 IF cardinality(codigos)>0 THEN
  INSERT INTO public.order_events(laboratory_id,id,order_id,actor_id,type,title,detail,data)
  VALUES(NEW.laboratory_id,gen_random_uuid(),NEW.order_id,NEW.cancelled_by,'nc_cerradas_por_cancelacion',
   CASE WHEN cardinality(codigos)=1 THEN 'No conformidad cerrada: orden cancelada' ELSE 'No conformidades cerradas: orden cancelada' END,
   array_to_string(codigos,', '),jsonb_build_object('nonconformities',to_jsonb(codigos)));
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.close_nonconformities_on_order_cancel() FROM PUBLIC;
CREATE TRIGGER close_nonconformities_on_order_cancel AFTER UPDATE OF cancelled_at ON public.order_admin FOR EACH ROW
 WHEN (OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL) EXECUTE FUNCTION public.close_nonconformities_on_order_cancel();

-- 4. Devolución por excedente: diferencia aceptada «no fue necesario» ligada a la devolución -----------------------------------
ALTER TABLE public.inventory_demand_differences
 ADD COLUMN return_entry_id uuid,
 ADD CONSTRAINT inventory_demand_differences_devolucion FOREIGN KEY(laboratory_id,return_entry_id) REFERENCES public.inventory_custody_entries(laboratory_id,id),
 DROP CONSTRAINT inventory_demand_differences_completa,
 ADD CONSTRAINT inventory_demand_differences_completa CHECK(cause='sustitucion' OR return_entry_id IS NOT NULL OR quantity=pending_before),
 DROP CONSTRAINT inventory_demand_differences_no_necesario,
 ADD CONSTRAINT inventory_demand_differences_no_necesario CHECK(cause<>'no_necesario' OR consumed=0 OR return_entry_id IS NOT NULL),
 DROP CONSTRAINT inventory_demand_differences_revision_obligatoria,
 ADD CONSTRAINT inventory_demand_differences_revision_obligatoria CHECK((consumed>0 OR 'consumo_cero'=ANY(review_reasons) OR return_entry_id IS NOT NULL)
   AND (cause<>'sustitucion' OR 'sustitucion'=ANY(review_reasons))
   AND ((jsonb_array_length(requirements)>0)=('requisito_tecnico'=ANY(review_reasons)))),
 ADD CONSTRAINT inventory_demand_differences_excedente CHECK(return_entry_id IS NULL OR (cause='no_necesario' AND status='aceptada'
   AND cardinality(review_reasons)=0 AND previous_difference_id IS NULL));
COMMENT ON COLUMN public.inventory_demand_differences.return_entry_id IS
 'Entrada de custodia de la devolución por excedente que registró esta diferencia aceptada «no fue necesario» (074, AUD-14 a). Una por devolución.';
CREATE UNIQUE INDEX inventory_demand_differences_devolucion_unica ON public.inventory_demand_differences(laboratory_id,return_entry_id) WHERE return_entry_id IS NOT NULL;
-- La devolución (devolución registrada al resolver lo asignado, o devuelto por la UP) es del mismo trabajo y artículo, y la
-- diferencia no supera lo devuelto en esa operación (la devolución por UP reparte lo devuelto entre las entregas del lote).
CREATE FUNCTION public.inventory_guard_difference_excess() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE e record; devuelto numeric;
BEGIN
 SELECT x.kind,x.operation_id INTO e FROM public.inventory_custody_entries x JOIN public.inventory_delivery_custody k
   ON (k.laboratory_id,k.delivery_movement_id)=(x.laboratory_id,x.delivery_movement_id)
  WHERE x.laboratory_id=NEW.laboratory_id AND x.id=NEW.return_entry_id AND x.kind IN ('devolucion_registrada','devuelto_up')
   AND k.work_id=NEW.work_id AND k.sku_id=NEW.sku_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'an excess return difference belongs to a return of the same work and article'; END IF;
 SELECT coalesce(sum(x.quantity),0) INTO devuelto FROM public.inventory_custody_entries x JOIN public.inventory_delivery_custody k
   ON (k.laboratory_id,k.delivery_movement_id)=(x.laboratory_id,x.delivery_movement_id)
  WHERE x.laboratory_id=NEW.laboratory_id AND x.operation_id=e.operation_id AND x.kind=e.kind AND k.work_id=NEW.work_id AND k.sku_id=NEW.sku_id;
 IF NEW.quantity>devuelto THEN RAISE EXCEPTION 'an excess return difference does not exceed what was returned'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_difference_excess() FROM PUBLIC;
CREATE TRIGGER inventory_guard_difference_excess BEFORE INSERT ON public.inventory_demand_differences FOR EACH ROW WHEN (NEW.return_entry_id IS NOT NULL)
 EXECUTE FUNCTION public.inventory_guard_difference_excess();

-- 5. Factura de proveedor a tres vías ------------------------------------------------------------------------------------------
-- Comparación guardada al registrar (la calcula el comando con los precios de la OC y de lo recibido): total neto de la OC (nulo
-- si alguna línea no tiene costo), lo recibido que ampara la factura, lo ya facturado de la OC en facturas vigentes, la tolerancia
-- vigente (%, nula si el laboratorio no la ha fijado) y lo que excede (lo que no se paga sin autorización).
ALTER TABLE public.supplier_invoices
 ADD COLUMN order_total numeric(14,2), ADD COLUMN received_value numeric(14,2), ADD COLUMN invoiced_before numeric(14,2),
 ADD COLUMN tolerance_pct numeric(5,2), ADD COLUMN excess numeric(14,2),
 ADD CONSTRAINT supplier_invoices_conciliacion CHECK((excess IS NULL)=(received_value IS NULL) AND (excess IS NULL)=(invoiced_before IS NULL)
  AND (excess IS NOT NULL OR (order_total IS NULL AND tolerance_pct IS NULL))
  AND (excess IS NULL OR (excess>=0 AND excess<=amount AND received_value>=0 AND invoiced_before>=0 AND (order_total IS NULL OR order_total>=0)))
  AND (tolerance_pct IS NULL OR tolerance_pct BETWEEN 0 AND 100));
COMMENT ON COLUMN public.supplier_invoices.excess IS
 'Lo que excede lo recibido o la OC más la tolerancia al registrarse (074, AUD-14 b): no se paga sin autorización de otra persona. Nulo: factura anterior a la 074.';

CREATE TABLE public.supplier_invoice_excess_authorizations (
 laboratory_id uuid NOT NULL, invoice_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 authorized_by uuid NOT NULL, operation_id uuid NOT NULL, authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,invoice_id),
 FOREIGN KEY(laboratory_id,invoice_id) REFERENCES public.supplier_invoices(laboratory_id,id),
 FOREIGN KEY(laboratory_id,authorized_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.supplier_invoice_excess_authorizations IS
 'Autorización para pagar lo que una factura de proveedor excede (074, AUD-14 b): una por factura, de otra persona, con motivo.';
CREATE TRIGGER immutable_supplier_invoice_excess_authorization BEFORE UPDATE OR DELETE ON public.supplier_invoice_excess_authorizations
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Solo para una factura vigente que excede, y nunca de quien la registró.
CREATE FUNCTION public.guard_supplier_invoice_excess_authorization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record;
BEGIN
 SELECT created_by,cancelled_at,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id FOR SHARE;
 IF i.cancelled_at IS NOT NULL OR coalesce(i.excess,0)=0 THEN
  RAISE EXCEPTION 'SIN_EXCEDENTE: solo se autoriza el excedente de una factura vigente que excede lo recibido o la OC';
 END IF;
 IF NEW.authorized_by=i.created_by THEN RAISE EXCEPTION 'AUTORIZA_OTRA_PERSONA: el excedente lo autoriza una persona distinta de quien registró la factura'; END IF;
 NEW.authorized_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_invoice_excess_authorization() FROM PUBLIC;
CREATE TRIGGER guard_supplier_invoice_excess_authorization BEFORE INSERT ON public.supplier_invoice_excess_authorizations
 FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_invoice_excess_authorization();

-- Al confirmar la transacción: lo aplicado a una factura que excede no pasa de su importe menos el excedente, salvo que el
-- excedente esté autorizado (los comandos lo adelantan con SET CONSTRAINTS ... IMMEDIATE). Un reverso nunca lo impide.
CREATE FUNCTION public.check_supplier_application_excess() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record; aplicado numeric;
BEGIN
 SELECT folio,amount,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id;
 IF coalesce(i.excess,0)=0 OR EXISTS(SELECT 1 FROM public.supplier_invoice_excess_authorizations a WHERE a.laboratory_id=NEW.laboratory_id
   AND a.invoice_id=NEW.invoice_id) THEN RETURN NULL; END IF;
 SELECT coalesce(sum(a.amount),0) INTO aplicado FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 IF aplicado>i.amount-i.excess THEN
  RAISE EXCEPTION 'EXCEDENTE_SIN_AUTORIZACION: la factura % excede lo recibido o la OC en %; ese importe no se paga sin autorización', i.folio, i.excess;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_application_excess() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_supplier_application_excess AFTER INSERT ON public.supplier_payment_applications DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.amount>0) EXECUTE FUNCTION public.check_supplier_application_excess();

-- 6. Una OC con factura vigente no se cancela ----------------------------------------------------------------------------------
CREATE FUNCTION public.inventory_purchase_order_invoiced() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.supplier_invoices i WHERE i.laboratory_id=NEW.laboratory_id AND i.purchase_order_id=NEW.id AND i.cancelled_at IS NULL) THEN
  RAISE EXCEPTION 'OC_CON_FACTURA: la orden de compra tiene una factura de proveedor vigente; anule primero la factura';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_purchase_order_invoiced() FROM PUBLIC;
CREATE TRIGGER inventory_purchase_order_invoiced BEFORE UPDATE OF status ON public.inventory_purchase_orders FOR EACH ROW
 WHEN (NEW.status='cancelada' AND OLD.status IS DISTINCT FROM 'cancelada') EXECUTE FUNCTION public.inventory_purchase_order_invoiced();

-- 7. Comandos y privilegios del runtime (src/privilegios/074_conteos_calidad_cxp_excedente.js) --------------------------------
INSERT INTO public.commands(name) VALUES ('reabrirNoConformidad'),('autorizarExcedenteFactura');
GRANT UPDATE(reopened_at,reopened_by,reopen_reason,reopen_operation_id) ON public.nonconformities TO innovatech_api;
GRANT SELECT,INSERT ON public.supplier_invoice_excess_authorizations TO innovatech_api;
