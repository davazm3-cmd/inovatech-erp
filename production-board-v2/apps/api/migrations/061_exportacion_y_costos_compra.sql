-- 061 · Etapa 3 (parte B) de la auditoría técnica del 2026-10-06, antes del primer dato real: exportación con datos del
-- paciente, precios de compra y nombre visible propio.
--  1. TRV-05 y CLI-05 (David, 2026-10-05): exportar listados (CSV) con el nombre del paciente exige un permiso explícito,
--     `ordenes.exportar_pacientes` (H-06, REQ-02). Aquí no se concede a ningún rol: de fábrica lo tiene solo Administración
--     (la instalación y la semilla le dan todos los permisos que no son protegidos ni de «Pagos y costos»); el laboratorio lo
--     concede por rol en Configuración › Roles y permisos.
--  2. AUD-03 (David, 2026-10-06): Almacén no ve costos de compra; el precio de una OC lo captura quien tiene el permiso de
--     costos (H-74, SEG-11). Almacén prepara la OC (o la genera de solicitudes aprobadas) y la recibe sin ver precios; quien
--     tiene `inventario.costos` captura los que falten. Por eso la línea de una OC en borrador admite el costo pendiente
--     (NULL), la huella de la aprobación distingue un precio pendiente y la base no deja enviar una OC con algún precio
--     pendiente. Una línea enviada ya no cambia (051), así que lo recibido siempre lleva su costo de compra.
--  3. SEG-12 (H-75): el nombre visible propio (Mi cuenta) no puede ser el de otro usuario activo, sin distinguir
--     mayúsculas ni espacios repetidos. Solo se comprueba cuando el nombre cambia; dos cambios simultáneos al mismo nombre
--     se ordenan con un candado consultivo por nombre.
-- No concede privilegios nuevos al runtime: unit_cost ya es actualizable en el borrador desde la 043 y CREATE OR REPLACE conserva
-- los privilegios de las funciones (self_set_display_name sigue ejecutable solo por el runtime, como en la 020).

-- 1. Permiso nuevo ---------------------------------------------------------------------------------------------------------
-- (La captura de precios usa el comando editarOrdenCompra de la 043: es una edición del borrador.)
INSERT INTO public.permissions(code) VALUES ('ordenes.exportar_pacientes');

-- 2. Precio pendiente en el borrador de una OC ------------------------------------------------------------------------------
ALTER TABLE public.inventory_purchase_order_lines ALTER COLUMN unit_cost DROP NOT NULL;

-- Huella del contenido que una aprobación ampara: proveedor, almacén y líneas (artículo, cantidad y costo unitario). Un costo
-- pendiente cuenta como «pendiente» (antes la línea entera desaparecía de la huella al concatenar NULL). Para las líneas con
-- costo la huella no cambia: las aprobaciones vigentes siguen valiendo.
CREATE OR REPLACE FUNCTION public.inventory_purchase_order_fingerprint(lab uuid, po uuid) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT md5(o.supplier_id::text||'|'||o.warehouse_id::text||'|'||coalesce((SELECT string_agg(l.sku_id::text||':'||l.quantity::text||':'||coalesce(l.unit_cost::text,'pendiente'),';' ORDER BY l.sku_id::text)
   FROM public.inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id),''))
 FROM public.inventory_purchase_orders o WHERE o.laboratory_id=lab AND o.id=po
$$;

-- Guarda de la OC: el cuerpo de la 051 más la regla nueva: borrador → enviada exige todos los precios.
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
   OR (OLD.status='enviada' AND NEW.status IN ('parcial','recibida','cancelada'))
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

-- 3. Nombre visible propio sin suplantar a otro usuario activo --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.self_set_display_name(actor uuid,operation uuid,new_name text)
RETURNS TABLE(changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); old_name text; clave text;
BEGIN
 IF actor IS NULL OR operation IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 160
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: nombre de 1 a 160 caracteres'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='guardarPerfilPropio' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 SELECT u.display_name INTO old_name FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF old_name IS DISTINCT FROM btrim(new_name) THEN
  -- SEG-12 (061): el nombre no puede ser el de otro usuario activo (sin distinguir mayúsculas ni espacios repetidos).
  clave:=lower(regexp_replace(btrim(new_name),'\s+',' ','g'));
  PERFORM pg_advisory_xact_lock(hashtextextended('nombre_visible:'||lab::text||':'||clave,0));
  IF EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id<>actor AND u.active
    AND lower(regexp_replace(btrim(u.display_name),'\s+',' ','g'))=clave)
  THEN RAISE EXCEPTION 'NOMBRE_EN_USO: otro usuario activo ya usa ese nombre visible'; END IF;
  UPDATE public.users u SET display_name=btrim(new_name) WHERE u.laboratory_id=lab AND u.id=actor;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','usuario',actor,'nombre_propio_cambiado',jsonb_build_object('antes',old_name,'despues',btrim(new_name)));
 END IF;
 RETURN QUERY SELECT old_name IS DISTINCT FROM btrim(new_name);
END $$;
