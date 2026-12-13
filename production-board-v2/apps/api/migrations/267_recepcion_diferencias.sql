-- 267 · Diferencias al recibir contra una OC (D21; David, 2026-10-30, opción B).
-- «Diferencias con efectos: lo dañado aceptado entra a CUARENTENA para que Calidad lo evalúe; lo rechazado no entra y sigue pendiente
-- en la OC hasta que se reciba o se cierre con motivo.» Cada diferencia de una recepción queda como un asiento propio, de solo
-- agregar, ligado a la recepción y a la línea de la OC:
--   · danado_aceptado: llegó dañado y se acepta. Entra (movimiento 'recepcion') al almacén de cuarentena y cuenta como recibido en
--     la OC; la entrada abre su registro de evaluación (inventory_quarantine_inflow, 041). Lleva el movimiento.
--   · rechazado: llegó y se rechazó en la puerta. No entra; la línea de la OC lo sigue pendiente.
--   · faltante: la remisión lo dice y no llegó. No entra; la línea de la OC lo sigue pendiente.
-- Sin datos y sin valores de fábrica; el motivo de cada diferencia es obligatorio.
CREATE TABLE public.inventory_receipt_differences (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 receipt_id uuid NOT NULL, purchase_order_id uuid NOT NULL, po_line integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('danado_aceptado','rechazado','faltante')),
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 movement_id uuid,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='danado_aceptado')=(movement_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,receipt_id,purchase_order_id) REFERENCES public.inventory_purchase_receipts(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,purchase_order_id,po_line) REFERENCES public.inventory_purchase_order_lines(laboratory_id,purchase_order_id,line),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE UNIQUE INDEX inventory_receipt_differences_movement ON public.inventory_receipt_differences(laboratory_id,movement_id) WHERE movement_id IS NOT NULL;
CREATE INDEX inventory_receipt_differences_receipt ON public.inventory_receipt_differences(laboratory_id,receipt_id);
CREATE INDEX inventory_receipt_differences_line ON public.inventory_receipt_differences(laboratory_id,purchase_order_id,po_line);
CREATE TRIGGER immutable_inventory_receipt_difference BEFORE UPDATE OR DELETE ON public.inventory_receipt_differences
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Salud reutiliza su foto solo si todas las tablas del laboratorio registran sus cambios (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_receipt_differences
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_receipt_differences ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.inventory_receipt_differences
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_receipt_differences ENABLE ALWAYS TRIGGER health_record_truncate;
ALTER TABLE public.inventory_receipt_differences ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.inventory_receipt_differences AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());
GRANT SELECT,INSERT ON public.inventory_receipt_differences TO innovatech_api;

-- Guarda de la OC: el cuerpo vigente (061) con una sola transición nueva, enviada → cerrada, solo si la OC tiene al menos una recepción
-- registrada (D21, David, 2026-12-10: una OC que recibió solo diferencias, sin que nada entrara, se cierra con motivo aunque siga «enviada»).
CREATE OR REPLACE FUNCTION public.inventory_guard_purchase_order() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE pol jsonb; regreso boolean; derivado text;
BEGIN
 -- D15 (051): una corrección de recepción puede devolver una OC recibida a parcial o enviada (o una parcial a enviada), solo si
 -- sus líneas lo muestran.
 regreso:=TG_OP='UPDATE' AND ((OLD.status='recibida' AND NEW.status IN ('parcial','enviada')) OR (OLD.status='parcial' AND NEW.status='enviada'));
 IF TG_OP='DELETE' OR (OLD.status IN ('recibida','cerrada','cancelada') AND NOT regreso)
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR NOT (NEW.status=OLD.status OR regreso
   OR (OLD.status='borrador' AND NEW.status IN ('enviada','cancelada'))
   OR (OLD.status='enviada' AND NEW.status IN ('parcial','recibida'))
   -- D21 (267): una OC enviada se cancela solo si no tiene recepciones; con recepciones (aunque solo diferencias) se cierra.
   OR (OLD.status='enviada' AND NEW.status='cancelada' AND NOT EXISTS(SELECT 1 FROM public.inventory_purchase_receipts r
    WHERE r.laboratory_id=OLD.laboratory_id AND r.purchase_order_id=OLD.id))
   -- D21 (267; David, 2026-12-10): una OC enviada que solo recibió diferencias (nada entró) se cierra con motivo; exige una recepción registrada.
   OR (OLD.status='enviada' AND NEW.status='cerrada' AND EXISTS(SELECT 1 FROM public.inventory_purchase_receipts r
    WHERE r.laboratory_id=OLD.laboratory_id AND r.purchase_order_id=OLD.id))
   OR (OLD.status='parcial' AND NEW.status IN ('recibida','cerrada')))
  -- Proveedor, almacén y aprobación solo cambian en el borrador.
  OR (OLD.status<>'borrador' AND ROW(NEW.supplier_id,NEW.warehouse_id,NEW.approval_status,NEW.approval_basis,NEW.approved_by,NEW.approved_at,
    NEW.approval_fingerprint,NEW.approval_note,NEW.edited_by,NEW.edited_at,NEW.send_policy)
   IS DISTINCT FROM ROW(OLD.supplier_id,OLD.warehouse_id,OLD.approval_status,OLD.approval_basis,OLD.approved_by,OLD.approved_at,
    OLD.approval_fingerprint,OLD.approval_note,OLD.edited_by,OLD.edited_at,OLD.send_policy))
 THEN RAISE EXCEPTION 'purchase order transition not allowed'; END IF;
 IF regreso THEN
  SELECT CASE WHEN bool_and(l.received_qty>=l.quantity) THEN 'recibida' WHEN bool_or(l.received_qty>0) THEN 'parcial' ELSE 'enviada' END INTO derivado
   FROM public.inventory_purchase_order_lines l WHERE l.laboratory_id=NEW.laboratory_id AND l.purchase_order_id=NEW.id;
  IF NEW.status IS DISTINCT FROM derivado THEN RAISE EXCEPTION 'a corrected purchase order must reflect what remains received'; END IF;
 END IF;
 IF OLD.status='borrador' AND NEW.status='enviada' THEN
  -- AUD-03 (061): una OC se envía solo con todos sus precios (los captura quien tiene el permiso de costos).
  IF EXISTS(SELECT 1 FROM public.inventory_purchase_order_lines l WHERE l.laboratory_id=NEW.laboratory_id AND l.purchase_order_id=NEW.id AND l.unit_cost IS NULL) THEN
   RAISE EXCEPTION 'PRECIOS_INCOMPLETOS: a purchase order is sent only with every unit cost';
  END IF;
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
