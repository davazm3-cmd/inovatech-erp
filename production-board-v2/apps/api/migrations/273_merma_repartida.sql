-- 273 · D13: la merma de un disco (unidad abierta) se reparte entre los trabajos que lo usaron (decisión de David del 2026-10-30,
-- opción B, con su base del 2026-12-16: «por lo que usó cada uno»; el remanente reutilizable no se reparte, solo la merma;
-- docs/DECISIONES-DISCREPANCIAS-SPEC.md).
--  · Al cerrar una unidad abierta con remanente, la merma que se registra (inventory_losses con open_unit_id) se reparte entre
--    los trabajos con atribución neta en esa unidad, en proporción a su fracción atribuida. El reparto es acumulado y redondeado a
--    4 decimales (la suma es exactamente la merma). Un trabajo cuya parte redondea a cero no lleva registro.
--  · Cada parte es un registro inmutable. Después del cierre las atribuciones ya no se corrigen (correcciones.js) ni la merma de
--    la unidad, así que el reparto no cambia.
--  · inventory_material_charges agrega el cargo «merma_repartida» al costo de la orden (Rentabilidad, Reportes, Consumo), al
--    costo del movimiento de la merma. La merma sigue registrada como merma de almacén; el reparto dice a qué trabajos se cargó.
--    No cuenta como consumo en la línea de material (D20).
--  · Sin efecto retroactivo: las unidades cerradas antes de la 273 no se reparten.

-- 1. Reparto ------------------------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_loss_allocations (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, loss_id uuid NOT NULL, open_unit_id uuid NOT NULL,
 order_id uuid NOT NULL, work_id uuid NOT NULL, work_revision bigint NOT NULL, sku_id uuid NOT NULL, lot_id uuid NOT NULL,
 attributed numeric(14,4) NOT NULL CHECK(attributed>0), quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,loss_id,work_id),
 FOREIGN KEY(laboratory_id,loss_id) REFERENCES public.inventory_losses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,open_unit_id) REFERENCES public.inventory_open_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.inventory_loss_allocations IS
 'Parte de la merma de una unidad abierta cargada a cada trabajo que la usó, por su fracción atribuida (D13, 273). Inmutable.';
CREATE INDEX inventory_loss_allocations_trabajo ON public.inventory_loss_allocations(laboratory_id,work_id);
CREATE INDEX inventory_loss_allocations_orden ON public.inventory_loss_allocations(laboratory_id,order_id);
CREATE TRIGGER immutable_inventory_loss_allocation BEFORE UPDATE OR DELETE ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- La parte es de la merma de su unidad (mismo artículo y lote) y la suma de las partes nunca pasa de la merma.
CREATE FUNCTION public.check_inventory_loss_allocation() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lo record; total numeric;
BEGIN
 SELECT l.open_unit_id,l.sku_id,l.lot_id,l.quantity,l.kind INTO lo FROM public.inventory_losses l
  WHERE l.laboratory_id=NEW.laboratory_id AND l.id=NEW.loss_id FOR UPDATE;
 IF lo.kind IS DISTINCT FROM 'merma' OR lo.open_unit_id IS DISTINCT FROM NEW.open_unit_id OR lo.sku_id<>NEW.sku_id OR lo.lot_id<>NEW.lot_id THEN
  RAISE EXCEPTION 'el reparto debe ser de la merma de su unidad abierta' USING ERRCODE='23514';
 END IF;
 SELECT coalesce(sum(a.quantity),0)+NEW.quantity INTO total FROM public.inventory_loss_allocations a
  WHERE a.laboratory_id=NEW.laboratory_id AND a.loss_id=NEW.loss_id;
 IF total>lo.quantity THEN RAISE EXCEPTION 'el reparto (%) pasa de la merma (%)',total,lo.quantity USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_inventory_loss_allocation BEFORE INSERT ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.check_inventory_loss_allocation();

-- 2. Laboratorio, Salud de registros y acceso del runtime (como la 268).
ALTER TABLE public.inventory_loss_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.inventory_loss_allocations AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());
GRANT SELECT,INSERT ON public.inventory_loss_allocations TO innovatech_api;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_loss_allocations
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_loss_allocations ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.inventory_loss_allocations
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_loss_allocations ENABLE ALWAYS TRIGGER health_record_truncate;

-- 3. Cargos de material: el cuerpo de la 054 más la merma repartida. Sigue sql STABLE sin SET y con los nombres calificados,
-- para que el planificador la expanda en la consulta que la llama (054, H-10); por eso entra a la lista de la 251.
CREATE OR REPLACE FUNCTION public.inventory_material_charges(lab uuid, method text, work uuid DEFAULT NULL)
 RETURNS TABLE(order_id uuid, work_id uuid, sku_id uuid, lot_id uuid, kind text, quantity numeric, unit_cost numeric, at timestamptz,
  movement_id uuid, delivery_movement_id uuid, consumption_id uuid, production_unit_id uuid, rework_id uuid, work_revision bigint)
 LANGUAGE sql STABLE AS $$
 -- Consumo directo de un almacén: al costo de su movimiento.
 SELECT co.order_id,co.work_id,co.sku_id,co.lot_id,'consumo',co.quantity,cs.unit_cost,co.created_at,co.movement_id,NULL::uuid,co.id,co.production_unit_id,
   co.rework_id,co.work_revision
 FROM public.inventory_consumptions co
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=co.movement_id AND method IS NOT NULL
 WHERE co.laboratory_id=lab AND co.movement_id IS NOT NULL AND (work IS NULL OR co.work_id=work)
 UNION ALL
 -- Corrección de un consumo directo (D15, 051): resta lo corregido al costo del consumo.
 SELECT co.order_id,co.work_id,co.sku_id,co.lot_id,'consumo_corregido',-cc.quantity,cs.unit_cost,cc.created_at,cc.in_movement_id,NULL::uuid,co.id,co.production_unit_id,
   co.rework_id,co.work_revision
 FROM public.inventory_capture_corrections cc JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(cc.laboratory_id,cc.consumption_id)
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=co.movement_id AND method IS NOT NULL
 WHERE cc.laboratory_id=lab AND cc.kind='consumo' AND co.movement_id IS NOT NULL AND (work IS NULL OR co.work_id=work)
 UNION ALL
 -- Custodia: consumo (registrado, o lo usado en la versión anterior al corregir), consumo corregido (resta), pérdida y baja, al
 -- costo de la entrega.
 SELECT k.order_id,k.work_id,k.sku_id,k.lot_id,
   CASE e.kind WHEN 'consumido' THEN 'consumo_custodia' WHEN 'consumo_corregido' THEN 'consumo_custodia_corregido' WHEN 'perdido' THEN 'perdida_custodia'
    ELSE 'baja_custodia' END,
   CASE WHEN e.kind='consumo_corregido' THEN -e.quantity ELSE e.quantity END,cs.unit_cost,e.created_at,NULL::uuid,k.delivery_movement_id,e.consumption_id,
   co.production_unit_id,co.rework_id,co.work_revision
 FROM public.inventory_custody_entries e
 JOIN public.inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
 LEFT JOIN public.inventory_consumptions co ON (co.laboratory_id,co.id)=(e.laboratory_id,e.consumption_id)
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=k.delivery_movement_id AND method IS NOT NULL
 WHERE e.laboratory_id=lab AND (work IS NULL OR k.work_id=work) AND e.kind IN ('consumido','consumo_corregido','perdido','baja')
 UNION ALL
 -- D13 (273): la parte de la merma de una unidad abierta que le toca al trabajo por lo que usó, al costo del movimiento de la merma.
 SELECT a.order_id,a.work_id,a.sku_id,a.lot_id,'merma_repartida',a.quantity,cs.unit_cost,a.created_at,lo.movement_id,NULL::uuid,NULL::uuid,NULL::uuid,
   NULL::uuid,a.work_revision
 FROM public.inventory_loss_allocations a JOIN public.inventory_losses lo ON (lo.laboratory_id,lo.id)=(a.laboratory_id,a.loss_id)
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) cs ON cs.movement_id=lo.movement_id AND method IS NOT NULL
 WHERE a.laboratory_id=lab AND (work IS NULL OR a.work_id=work)
$$;
