-- 054 · Rendimiento de las lecturas con historia (etapa 1 de la auditoría técnica del 2026-10-06: H-09, H-10 y H-12; PRU-01,
-- PRU-02, PRU-05 y PRU-08). Nada cambia de lo que devuelven las funciones ni de lo que se registra: solo cómo las resuelve
-- PostgreSQL y los índices que usan las lecturas.
--
-- 1. Costos por método en línea (PRU-02). inventory_movement_costs e inventory_lot_costs eran plpgsql, y
--    inventory_material_charges e inventory_custody_value, sql con SET search_path: PostgreSQL no puede llevar a su interior el
--    filtro de quien las une, así que las materializaba completas (todo el laboratorio) y, en un bucle anidado, las recorría
--    otra vez por cada fila de fuera (filas × movimientos). Ahora son funciones sql STABLE de una sola consulta, sin SET: el
--    planificador las expande en la consulta que las llama y une la instantánea de costo por su índice
--    (laboratory_id,movement_id). Cada llamada existente (lecturas de Inventarios, Finanzas, Inteligencia y la auditoría de
--    consistencia) se corrige sin tocarla.
--    Sin SET search_path, cada nombre va calificado con public. y los operadores y funciones del sistema se resuelven en
--    pg_catalog (siempre primero): el runtime no puede crear objetos en public ni tablas temporales (frontera de privilegios),
--    así que no puede suplantarlos. Siguen siendo SECURITY INVOKER, como antes.
--    El método se sigue validando: sin método no hay filas y un método desconocido sigue fallando con METODO_COSTEO_INVALIDO
--    (inventory_cost_method_valid, evaluada una sola vez por consulta).
--    Lo mismo para inventory_material_line (D20), que se evalúa por cada línea de trabajo y artículo.
-- 2. Índices de los patrones de consulta reales (PRU-08):
--    · stock_reservations(laboratory_id,work_id): el estado de materiales por unidad o por trabajo y el consumo por UP filtran
--      por trabajo sin filtro de estado (el índice parcial solo cubre reservada/faltante);
--    · inventory_consumptions(laboratory_id,reservation_id): lo consumido a cuenta de una reserva (conciliación);
--    · order_deliveries(laboratory_id,order_id): detalle de la orden y Logística;
--    · production_units(laboratory_id,delivered_at): ventanas de entregas (tablero, historial, Inteligencia).

CREATE FUNCTION public.inventory_cost_method_valid(method text) RETURNS boolean
 LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF method IS NULL THEN RETURN false; END IF;
 IF method NOT IN ('estandar','promedio_ponderado','identificado_por_lote') THEN RAISE EXCEPTION 'METODO_COSTEO_INVALIDO: %',method; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.inventory_cost_method_valid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_cost_method_valid(text) TO innovatech_api;

-- Costo de cada movimiento con el método vigente (sin método: sin costos; nunca un método por defecto).
CREATE OR REPLACE FUNCTION public.inventory_movement_costs(lab uuid,method text)
RETURNS TABLE(movement_id uuid,sku_id uuid,seq bigint,unit_cost numeric,cost_source text,average_after numeric)
LANGUAGE sql STABLE AS $$
 SELECT s.movement_id,s.sku_id,s.seq,
   CASE method WHEN 'estandar' THEN s.cost_estandar WHEN 'promedio_ponderado' THEN s.cost_promedio ELSE s.cost_lote END,
   CASE method WHEN 'estandar' THEN s.source_estandar WHEN 'promedio_ponderado' THEN s.source_promedio ELSE s.source_lote END,
   CASE method WHEN 'estandar' THEN s.cost_estandar WHEN 'promedio_ponderado' THEN s.average_after ELSE s.cost_lote END
 FROM public.inventory_movement_cost_snapshots s
 WHERE s.laboratory_id=lab AND public.inventory_cost_method_valid(method)
$$;

-- Valuación de la existencia actual por lote (046/051, misma regla): estándar = referencia; identificado por lote = costo de
-- sus compras y su carga inicial con costo, netas de corrección (o la referencia); promedio ponderado = el promedio vigente
-- del artículo. Cada parte solo se calcula con su método.
CREATE OR REPLACE FUNCTION public.inventory_lot_costs(lab uuid,method text)
RETURNS TABLE(lot_id uuid,sku_id uuid,unit_cost numeric,cost_source text)
LANGUAGE sql STABLE AS $$
 SELECT l.id,l.sku_id,
   CASE method WHEN 'estandar' THEN p.reference_cost::numeric
    WHEN 'identificado_por_lote' THEN coalesce(x.cost,p.reference_cost::numeric)
    ELSE coalesce(round(r.avg,4),p.reference_cost::numeric) END,
   CASE method WHEN 'estandar' THEN CASE WHEN p.reference_cost IS NULL THEN 'sin_costo' ELSE 'estandar' END
    WHEN 'identificado_por_lote' THEN CASE WHEN x.cost IS NOT NULL THEN x.fuente WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END
    ELSE CASE WHEN r.avg IS NOT NULL THEN 'promedio' WHEN p.reference_cost IS NOT NULL THEN 'referencia' ELSE 'sin_costo' END END
 FROM public.stock_lots l
 LEFT JOIN public.inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
 LEFT JOIN public.inventory_cost_running r ON (r.laboratory_id,r.sku_id)=(l.laboratory_id,l.sku_id) AND method='promedio_ponderado'
 LEFT JOIN LATERAL (SELECT round(sum(y.q*y.c)/nullif(sum(y.q),0),4) AS cost,CASE WHEN bool_or(y.de_compra) THEN 'compra' ELSE 'carga_inicial' END AS fuente FROM (
     SELECT rl.quantity AS q,rl.unit_cost AS c,true AS de_compra FROM public.inventory_purchase_receipt_lines_net rl
      WHERE rl.laboratory_id=l.laboratory_id AND rl.lot_id=l.id AND rl.quantity>0
     UNION ALL
     SELECT il.quantity,il.unit_cost,false FROM public.inventory_initial_load_lines_net il
      WHERE il.laboratory_id=l.laboratory_id AND il.lot_id=l.id AND il.unit_cost IS NOT NULL AND il.quantity>0) y) x ON method='identificado_por_lote'
 WHERE l.laboratory_id=lab AND public.inventory_cost_method_valid(method)
$$;

-- Cargos de material por orden y trabajo (051, misma regla; con método nulo, solo cantidades). El costo de cada cargo es el de su
-- movimiento con el método (inventory_movement_costs, en línea): el filtro por trabajo llega a cada parte.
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
$$;

-- Valor de lo que sigue en custodia de producción (042, misma regla), al costo de su entrega.
CREATE OR REPLACE FUNCTION public.inventory_custody_value(lab uuid, method text)
 RETURNS TABLE(delivery_movement_id uuid, order_id uuid, work_id uuid, sku_id uuid, lot_id uuid, warehouse_id uuid, open_qty numeric, unit_cost numeric)
 LANGUAGE sql STABLE AS $$
 SELECT k.delivery_movement_id,k.order_id,k.work_id,k.sku_id,k.lot_id,k.warehouse_id,(k.assigned+k.pending+k.in_return+k.rejected),c.unit_cost
 FROM public.inventory_delivery_custody k
 LEFT JOIN public.inventory_movement_costs(lab,coalesce(method,'promedio_ponderado')) c ON c.movement_id=k.delivery_movement_id AND method IS NOT NULL
 WHERE k.laboratory_id=lab AND k.assigned+k.pending+k.in_return+k.rejected>0
$$;

-- Línea de material D20 (045/051, misma regla): la función por línea se expande en la consulta que la llama (estado de
-- materiales del tablero y de Producción, Diferencias de consumo, la conciliación de Inventarios). Antes, el SET de la
-- función y su CTE, que se aplanaba y repetía cada componente en cinco expresiones, costaban unas 6 veces la línea. Los
-- componentes (estimado, satisfecho, aceptado) son las mismas funciones de siempre y se evalúan una vez por línea (OFFSET 0).
CREATE OR REPLACE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric,
  open_unit boolean)
 LANGUAGE sql STABLE AS $$
 SELECT b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o
 FROM (SELECT public.inventory_estimated_quantity(lab,work,sku) AS e,coalesce(public.inventory_satisfied_quantity(lab,work,sku),0) AS r,
   public.inventory_accepted_quantity(lab,work,sku) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o
   OFFSET 0) b
$$;

CREATE INDEX stock_reservations_work ON public.stock_reservations(laboratory_id,work_id);
CREATE INDEX inventory_consumptions_reservation ON public.inventory_consumptions(laboratory_id,reservation_id) WHERE reservation_id IS NOT NULL;
CREATE INDEX order_deliveries_order ON public.order_deliveries(laboratory_id,order_id);
CREATE INDEX production_units_delivered ON public.production_units(laboratory_id,delivered_at) WHERE delivered_at IS NOT NULL;
