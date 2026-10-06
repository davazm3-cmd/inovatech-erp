-- 043: aprobación obligatoria de toda orden de compra y permisos separados de compras. Decisión de David del 2026-10-04
-- (docs/ERP-PENDIENTES.md §11; corrige DEF-INV-07 de la auditoría de Inventarios):
--  · Con `inventario.compras.requiere_aprobacion`, ninguna orden de compra (OC), tampoco la manual, se envía sin una
--    aprobación vigente; solo una OC enviada se recibe. El borrador se crea y se edita libremente.
--  · Permisos separados: comprar (`inventario.comprar`), aprobar (`inventario.aprobar_compras`) y administrar la política
--    (`inventario.politica_compras`). Comprar ya no da acceso a la política.
--  · Con `aprobador_distinto`, no aprueba quien creó la OC ni quien hizo su último cambio relevante.
--  · Cambios que invalidan la aprobación (renovación obligatoria): proveedor, almacén destino y líneas (artículo, cantidad y
--    costo unitario), resumidos en la huella `inventory_purchase_order_fingerprint`. Fecha esperada y notas no la invalidan.
--  · Una OC generada desde solicitudes aprobadas explícitamente hereda esa aprobación mientras su contenido no cambie y, con
--    aprobador distinto, si quien la crea no aprobó esas solicitudes. Una aprobación automática («no requerida») no se hereda.
-- La base, y no solo la API, impide enviar una OC sin aprobación vigente cuando la política la exige. Los permisos nuevos se
-- conceden por rol (Configuración → Roles y permisos); ninguno se concede aquí.

INSERT INTO public.permissions(code) VALUES ('inventario.aprobar_compras'),('inventario.politica_compras');

-- 1. Solicitudes: la aprobación es explícita (una persona con permiso de aprobar) o «no requerida» (la política no la
--    exigía al seleccionar la cotización).
ALTER TABLE public.inventory_purchase_requests ADD COLUMN approval_kind text CHECK(approval_kind IS NULL OR approval_kind IN ('explicita','no_requerida')),
 ADD CONSTRAINT inventory_purchase_requests_aprobacion CHECK(status NOT IN ('aprobada','convertida') OR approval_kind IS NOT NULL);

CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('rechazada','cancelada','convertida')
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.sku_id,NEW.unit,NEW.warehouse_id,NEW.quantity,NEW.origin,NEW.reason,NEW.requested_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.sku_id,OLD.unit,OLD.warehouse_id,OLD.quantity,OLD.origin,OLD.reason,OLD.requested_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status
   OR (OLD.status='abierta' AND NEW.status IN ('en_aprobacion','aprobada','cancelada'))
   OR (OLD.status='en_aprobacion' AND NEW.status IN ('aprobada','rechazada','abierta','cancelada'))
   OR (OLD.status='aprobada' AND NEW.status IN ('convertida','cancelada')))
  -- La clase de aprobación se fija al aprobar y no cambia después.
  OR (OLD.status<>'aprobada' AND NEW.status='aprobada' AND NEW.approval_kind IS NULL)
  OR (OLD.status='aprobada' AND NEW.approval_kind IS DISTINCT FROM OLD.approval_kind)
  OR (NEW.status IN ('abierta','en_aprobacion','rechazada') AND NEW.approval_kind IS NOT NULL)
 THEN RAISE EXCEPTION 'purchase request transition not allowed'; END IF;
 RETURN NEW;
END $$;

-- 2. Órdenes de compra: estado de aprobación, huella del contenido aprobado y política vigente al enviar.
ALTER TABLE public.inventory_purchase_orders
 ADD COLUMN approval_status text NOT NULL DEFAULT 'pendiente' CHECK(approval_status IN ('pendiente','aprobada','no_requerida')),
 ADD COLUMN approval_basis text CHECK(approval_basis IS NULL OR approval_basis IN ('orden','solicitudes')),
 ADD COLUMN approved_by uuid, ADD COLUMN approved_at timestamptz,
 ADD COLUMN approval_note text CHECK(approval_note IS NULL OR length(btrim(approval_note)) BETWEEN 1 AND 500),
 ADD COLUMN approval_fingerprint text,
 ADD COLUMN edited_by uuid, ADD COLUMN edited_at timestamptz,
 ADD COLUMN send_policy jsonb CHECK(send_policy IS NULL OR jsonb_typeof(send_policy)='object'),
 ADD CONSTRAINT inventory_purchase_orders_aprobacion CHECK((approval_status='aprobada')=(approval_basis IS NOT NULL AND approved_at IS NOT NULL AND approval_fingerprint IS NOT NULL)),
 ADD CONSTRAINT inventory_purchase_orders_aprobador CHECK(approval_basis IS DISTINCT FROM 'orden' OR approved_by IS NOT NULL),
 ADD CONSTRAINT inventory_purchase_orders_edicion CHECK((edited_at IS NULL)=(edited_by IS NULL)),
 ADD CONSTRAINT inventory_purchase_orders_enviada CHECK(sent_at IS NULL OR approval_status IN ('aprobada','no_requerida')),
 ADD FOREIGN KEY(laboratory_id,approved_by) REFERENCES public.users(laboratory_id,id),
 ADD FOREIGN KEY(laboratory_id,edited_by) REFERENCES public.users(laboratory_id,id);

-- Huella del contenido que una aprobación ampara: proveedor, almacén y líneas (artículo, cantidad y costo unitario).
CREATE FUNCTION public.inventory_purchase_order_fingerprint(lab uuid, po uuid) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT md5(o.supplier_id::text||'|'||o.warehouse_id::text||'|'||coalesce((SELECT string_agg(l.sku_id::text||':'||l.quantity::text||':'||l.unit_cost::text,';' ORDER BY l.sku_id::text)
   FROM public.inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id),''))
 FROM public.inventory_purchase_orders o WHERE o.laboratory_id=lab AND o.id=po
$$;

-- Política vigente de compras (sin versión vigente se exige aprobación).
CREATE FUNCTION public.inventory_purchase_policy(lab uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT v.payload||jsonb_build_object('revision',v.revision) FROM public.settings_current s
   JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
   WHERE s.laboratory_id=lab AND s.scope='inventario.compras'),jsonb_build_object('requiere_aprobacion',true,'revision',NULL))
$$;

CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE pol jsonb;
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('recibida','cerrada','cancelada')
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status
   OR (OLD.status='borrador' AND NEW.status IN ('enviada','cancelada'))
   OR (OLD.status='enviada' AND NEW.status IN ('parcial','recibida','cancelada'))
   OR (OLD.status='parcial' AND NEW.status IN ('recibida','cerrada')))
  -- Proveedor, almacén y aprobación solo cambian en el borrador.
  OR (OLD.status<>'borrador' AND ROW(NEW.supplier_id,NEW.warehouse_id,NEW.approval_status,NEW.approval_basis,NEW.approved_by,NEW.approved_at,
    NEW.approval_fingerprint,NEW.approval_note,NEW.edited_by,NEW.edited_at,NEW.send_policy)
   IS DISTINCT FROM ROW(OLD.supplier_id,OLD.warehouse_id,OLD.approval_status,OLD.approval_basis,OLD.approved_by,OLD.approved_at,
    OLD.approval_fingerprint,OLD.approval_note,OLD.edited_by,OLD.edited_at,OLD.send_policy))
 THEN RAISE EXCEPTION 'purchase order transition not allowed'; END IF;
 IF OLD.status='borrador' AND NEW.status='enviada' THEN
  pol:=public.inventory_purchase_policy(NEW.laboratory_id);
  IF NEW.approval_status='aprobada' THEN
   IF NEW.approval_fingerprint IS DISTINCT FROM public.inventory_purchase_order_fingerprint(NEW.laboratory_id,NEW.id) THEN
    RAISE EXCEPTION 'APROBACION_VENCIDA: the purchase order changed after its approval';
   END IF;
  ELSIF coalesce((pol->>'requiere_aprobacion')::boolean,true) THEN
   RAISE EXCEPTION 'APROBACION_REQUERIDA: the purchasing policy requires an approved purchase order';
  ELSIF NEW.approval_status<>'no_requerida' THEN
   RAISE EXCEPTION 'purchase order sent without approval must be marked as not required';
  END IF;
  IF NEW.send_policy IS NULL THEN RAISE EXCEPTION 'the policy in force when sending must be recorded'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 3. Líneas: en el borrador se agregan, cambian y quitan; después solo acumulan lo recibido.
CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_line() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE st text;
BEGIN
 SELECT o.status INTO st FROM public.inventory_purchase_orders o
  WHERE o.laboratory_id=coalesce(NEW.laboratory_id,OLD.laboratory_id) AND o.id=coalesce(NEW.purchase_order_id,OLD.purchase_order_id);
 IF st='borrador' THEN
  IF TG_OP<>'DELETE' AND NEW.received_qty<>0 THEN RAISE EXCEPTION 'a draft purchase order has no receptions'; END IF;
  IF TG_OP='UPDATE' AND ROW(NEW.laboratory_id,NEW.purchase_order_id,NEW.line) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.purchase_order_id,OLD.line) THEN
   RAISE EXCEPTION 'purchase order line identity is fixed';
  END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 IF TG_OP IN ('INSERT','DELETE') OR NEW.received_qty<OLD.received_qty
  OR ROW(NEW.laboratory_id,NEW.purchase_order_id,NEW.line,NEW.sku_id,NEW.unit,NEW.quantity,NEW.unit_cost)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.purchase_order_id,OLD.line,OLD.sku_id,OLD.unit,OLD.quantity,OLD.unit_cost)
 THEN RAISE EXCEPTION 'purchase order lines only accumulate receptions'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER inventory_guard_purchase_line ON public.inventory_purchase_order_lines;
CREATE TRIGGER inventory_guard_purchase_line BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_purchase_order_lines
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_purchase_line();

GRANT UPDATE(approval_kind) ON public.inventory_purchase_requests TO innovatech_api;
GRANT UPDATE(supplier_id,warehouse_id,approval_status,approval_basis,approved_by,approved_at,approval_note,approval_fingerprint,edited_by,edited_at,send_policy)
 ON public.inventory_purchase_orders TO innovatech_api;
GRANT UPDATE(sku_id,unit,quantity,unit_cost),DELETE ON public.inventory_purchase_order_lines TO innovatech_api;

INSERT INTO public.commands(name) VALUES ('editarOrdenCompra'),('aprobarOrdenCompra');
