import {randomUUID} from 'node:crypto';
import {DemandError,CRITICAL_CATEGORIES,validateSnapshot,validateResolutionDemand,effectiveDemand,checkCatalog} from './effective-demand.js';
import {evaluationInstant,keyAvailability} from './stock-availability.js';
import {ApiError} from './security.js';
import {retenerPorMaterial} from './dominio/espera-material.js';
// Inventario basado en recetas. Cantidades siempre como numeric de PostgreSQL (texto en JS);
// nunca aritmética en flotante.

// Categorías cuya variante debe llevar receta. Sin receta o con receta vacía se registra
// la advertencia empty_recipe_detected en el evento; la orden NO se rechaza.
export const MATERIAL_CATEGORIES=CRITICAL_CATEGORIES;
export const EMPTY_RECIPE='empty_recipe_detected';

// Instantánea de demanda por trabajo según la receta VIGENTE de su versión de catálogo.
// Se congela en el evento: cambios posteriores de receta no alteran la demanda registrada.
// LEFT JOIN distingue "receta vacía" (recipe_version presente, sin líneas) de "sin receta"
// (recipe_version null). FOR SHARE sobre la cabecera; las líneas son inmutables por trigger.
// Filas ordenadas por sku_id: el mismo orden estable que usan los bloqueos de saldos.
// H-04 (auditoría del 2026-10-06): la demanda se normaliza a escala 4, el formato del inventario (numeric(14,4)) que valida el
// consumidor. Antes, receta (4 decimales) × cantidad con decimales daba 5 o más («1.0000 × 1.5 = 1.50000») y el evento caía en
// cuarentena sin resolución posible. Una línea que a escala 4 queda en cero o no cabe en numeric(14,4) no se congela: la
// captura o la corrección la rechazan con 422 CANTIDAD_INVALIDA (nunca se pierde ni se redondea a cero en silencio).
export const DEMANDA_MAXIMA='9999999999.9999';
export async function demandSnapshot(client,config,works) {
 const demand=[];
 for(const w of works) {
  // D7 (2026-10-04): una línea con rendimiento (piezas por unidad de existencia, p. ej. coronas por disco) pide la fracción
  // cantidad del trabajo ÷ rendimiento, calculada sobre el total (12 coronas de 12 por disco = 1 disco exacto).
  const rows=(await client.query(`SELECT r.current_recipe_version::text AS recipe_version,l.sku_id,s.code AS sku_code,l.unit,l.route_node,
    l.quantity::text AS per_unit,q.quantity::text AS quantity,(q.quantity<=0 OR q.quantity>$5::numeric) AS fuera_de_rango
   FROM recipes r
   LEFT JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
    =(r.laboratory_id,r.catalog_item_id,r.catalog_item_version,r.current_recipe_version)
   LEFT JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
   LEFT JOIN LATERAL (SELECT round(CASE WHEN l.yield_pieces IS NULL THEN l.quantity*$4::numeric ELSE $4::numeric/l.yield_pieces END,4) AS quantity) q ON true
   WHERE r.laboratory_id=$1 AND r.catalog_item_id=$2 AND r.catalog_item_version=$3
   ORDER BY l.sku_id FOR SHARE OF r`,[config.labId,w.catalog_item_id,w.catalog_item_version,w.quantity,DEMANDA_MAXIMA])).rows;
  const fuera=rows.find(r=>r.sku_id&&r.fuera_de_rango);
  if(fuera) throw new ApiError(422,'CANTIDAD_INVALIDA',`CANTIDAD_INVALIDA: la cantidad ${w.quantity} pide ${fuera.quantity} de ${fuera.sku_code}, fuera del formato del inventario (más de 0 y hasta ${DEMANDA_MAXIMA}, con 4 decimales)`);
  const lines=rows.filter(r=>r.sku_id).map(r=>({sku_id:r.sku_id,sku_code:r.sku_code,quantity:r.quantity,unit:r.unit,per_unit:r.per_unit,route_node:r.route_node}));
  const warnings=!lines.length&&MATERIAL_CATEGORIES.has(w.category)?[EMPTY_RECIPE]:[];
  demand.push({work_id:w.work_id,client_work_key:w.client_work_key,category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:String(w.catalog_item_version),
   work_quantity:String(w.quantity),recipe_version:rows[0]?.recipe_version??null,lines,warnings});
 }
 return demand;
}

// ÚNICO punto de entrada para bloquear inventario. Orden global estable: SKUs ordenados
// alfabéticamente (sku_id ascendente) para los advisory locks y, después, filas de saldo por
// (sku_id, lot_id, warehouse_id) ascendente. Los triggers de la base repiten el advisory lock
// por fila como última defensa, pero NO ordenan: si dos rutas bloquean fuera de aquí en
// órdenes distintos pueden formar un ciclo. Todo comando o consumidor pasa por aquí.
export function balanceLockOrder(keys) {
 const cmp=(a,b)=>a<b?-1:a>b?1:0;
 return [...keys].sort((a,b)=>cmp(a.sku_id,b.sku_id)||cmp(a.lot_id,b.lot_id)||cmp(a.warehouse_id,b.warehouse_id));
}
export async function lockStockKeys(client,config,warehouseId,skuIds) {
 const skus=[...new Set(skuIds)].sort();
 for(const sku of skus) await client.query('SELECT stock_key_lock($1,$2,$3)',[config.labId,warehouseId,sku]);
 if(!skus.length) return [];
 const keys=(await client.query('SELECT sku_id,lot_id,warehouse_id FROM stock_balances WHERE laboratory_id=$1 AND warehouse_id=$2 AND sku_id=ANY($3::uuid[])',[config.labId,warehouseId,skus])).rows;
 const locked=[];
 for(const k of balanceLockOrder(keys)) {
  locked.push((await client.query('SELECT * FROM stock_balances WHERE (laboratory_id,sku_id,lot_id,warehouse_id)=($1,$2,$3,$4) FOR UPDATE',
   [config.labId,k.sku_id,k.lot_id,k.warehouse_id])).rows[0]);
 }
 return locked;
}

// Consumidor de reservas para orden_enviada (schema 2). Corre dentro del savepoint que abre el
// dispatcher para ese evento; no confirma ni marca publicación por sí mismo.
// Solo datos congelados y autorizados: el snapshot del evento y, si business_events.selected_
// resolution_version no es nulo, exactamente esa versión de event_resolutions. Nunca consulta
// recetas ni busca "la última" resolución. El almacén es el registrado en el evento.
// Reservas sin ON CONFLICT: un duplicado inesperado es un error que revierte el savepoint.
// Postcondición exacta en SQL antes de devolver: las reservas persistidas del evento coinciden
// fila a fila con la demanda efectiva (identidad y cantidad numérica), sin faltantes ni extras.
// Estado de cada reserva por la definición compartida (stock-availability.js): 'reservada' si la
// cantidad completa ≤ L = max(0, E − C), con E = lotes elegibles a la fecha del laboratorio y
// C = pendiente protegido de reservas 'reservada'; si no, 'faltante' sin protección. No hay
// protección parcial. Los compromisos creados antes en esta misma transacción cuentan en C.
// H-13 (FUN-01, auditoría del 2026-10-06): un trabajo cerrado ya no reserva. Si el evento llega tarde (por ejemplo, tras
// resolver su cuarentena) y el trabajo ya se entregó, se canceló con su orden o se retiró, su demanda se valida y queda
// congelada, pero no se reserva: una reserva vigente sobre un trabajo cerrado protegería existencia para nada. Lo omitido
// queda en el resultado de la entrega (omitted_works). Se lee después del candado de order_admin, que la entrega de
// unidades toma antes que las unidades (tablero y Logística): no hay ventana para una entrega a medias.
export const RESERVATION_CONSUMER='inventory_reservation_consumer';
async function trabajosCerrados(client,config,workIds) {
 if(!workIds.length) return new Map();
 const rows=(await client.query(`SELECT w.id AS work_id,CASE WHEN w.retired_at IS NOT NULL THEN 'retirado'
    WHEN u.total>0 AND u.abiertas=0 THEN CASE WHEN u.entregadas>0 THEN 'entregado' ELSE 'cancelado' END END AS cierre
   FROM works w CROSS JOIN LATERAL (SELECT count(*) AS total,count(*) FILTER (WHERE pu.status IN ('en_flujo','lista')) AS abiertas,
     count(*) FILTER (WHERE pu.status='entregada') AS entregadas FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id) u
   WHERE w.laboratory_id=$1 AND w.id=ANY($2::uuid[])`,[config.labId,workIds])).rows;
 return new Map(rows.filter(r=>r.cierre).map(r=>[r.work_id,r.cierre]));
}
export async function inventoryReservationConsumer(client,config,event,{afterReservation,clock}={}) {
 if(event.laboratory_id!==config.labId) throw new Error('NO_AUTORIZADO: evento de otro laboratorio');
 if(event.type!=='orden_enviada'||event.schema_version!=='2') throw new Error(`EVENTO_NO_ADMITIDO: tipo ${event.type} schema ${event.schema_version}`);
 const snapshot=validateSnapshot(event.content);
 // Relaciones con la orden y el laboratorio: cada trabajo del snapshot es un trabajo de esa orden.
 const owned=(await client.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 AND id=ANY($3::uuid[])',[config.labId,event.order_id,snapshot.work_ids])).rows.length;
 if(owned!==snapshot.work_ids.length) throw new DemandError('SNAPSHOT_INCONSISTENTE',`${snapshot.work_ids.length} trabajos en el evento, ${owned} pertenecen a la orden ${event.order_id}`);
 const warehouse=(await client.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,snapshot.warehouse_id])).rows[0];
 if(!warehouse) throw new Error(`ALMACEN_INEXISTENTE ${snapshot.warehouse_id}`);
 let resolution=null;
 if(event.selected_resolution_version!==null&&event.selected_resolution_version!==undefined) {
  const row=(await client.query('SELECT version,authorized_demand,authorized_by,reason,authorized_at FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 AND version=$3',[config.labId,event.id,event.selected_resolution_version])).rows[0];
  if(!row) throw new DemandError('RESOLUCION_INCONSISTENTE',`versión seleccionada ${event.selected_resolution_version} inexistente`);
  resolution={version:row.version,works:validateResolutionDemand(row.authorized_demand,snapshot),authorized_by:row.authorized_by,reason:row.reason,authorized_at:row.authorized_at};
 }
 const demand=effectiveDemand(snapshot,resolution?.works);
 let lines=demand.flatMap(w=>w.lines.map(l=>({work_id:w.work_id,...l}))).sort((a,b)=>a.sku_id<b.sku_id?-1:a.sku_id>b.sku_id?1:0);
 let skuIds=[...new Set(lines.map(l=>l.sku_id))];
 const catalog=(await client.query('SELECT id,unit FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND active',[config.labId,skuIds])).rows;
 checkCatalog(demand,catalog,resolution?'RESOLUCION_INCONSISTENTE':'SNAPSHOT_INCONSISTENTE');
 const resolutionOutcome=resolution?{authorized_by:resolution.authorized_by,reason:resolution.reason,authorized_at:resolution.authorized_at,replaced_works:demand.filter(w=>w.replaced).map(w=>w.work_id)}:null;
 // D1 (David, 2026-10-04): en el perfil ERP la reserva nace al aprobar la orden. Una orden aún sin aprobar, o cancelada (D2),
 // no reserva: el evento se valida y se publica, y su demanda queda congelada; la aprobación reserva la demanda vigente de
 // cada trabajo (dominio/reservas.js). Este candado compartido sobre order_admin serializa con la aprobación, que lo toma
 // exclusivo: reserva el último en llegar. `reservarAlCapturar` es solo una costura de prueba: recrea el estado previo a D1
 // (reserva al capturar) para probar la lógica que aún lo atiende; ninguna configuración real la define.
 if(!config.reservarAlCapturar) {
  const oa=(await client.query('SELECT approved_at IS NOT NULL AS aprobada,cancelled_at IS NOT NULL AS cancelada FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR SHARE',
   [config.labId,event.order_id])).rows[0];
  if(oa&&(oa.cancelada||!oa.aprobada)) return {status:oa.cancelada?'orden_cancelada':'pendiente_aprobacion',warehouse_id:warehouse.id,lines:lines.length,reserved:0,shortages:0,
   resolution_version:resolution?.version??null,resolution:resolutionOutcome};
 }
 const cerrados=await trabajosCerrados(client,config,[...new Set(lines.map(l=>l.work_id))]);
 const omitted=[...cerrados].map(([work_id,reason])=>({work_id,reason}));
 if(cerrados.size) {
  lines=lines.filter(l=>!cerrados.has(l.work_id));
  skuIds=[...new Set(lines.map(l=>l.sku_id))];
 }
 if(omitted.length&&!lines.length) return {status:'trabajos_cerrados',warehouse_id:warehouse.id,lines:0,reserved:0,shortages:0,omitted_works:omitted,
  resolution_version:resolution?.version??null,resolution:resolutionOutcome};
 // Una sola llamada: advisory locks y filas de saldo en el orden estable global.
 await lockStockKeys(client,config,warehouse.id,skuIds);
 // Un único instante de evaluación tras los bloqueos; de él sale la fecha del laboratorio.
 const {lab_date}=await evaluationInstant(client,config,clock);
 let reserved=0,shortages=0;
 for(const line of lines) {
  const {l}=await keyAvailability(client,config,warehouse.id,line.sku_id,lab_date);
  const fits=(await client.query('SELECT ($1::numeric<=$2::numeric) AS ok',[line.quantity,l])).rows[0].ok;
  const inserted=await client.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
   VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10) RETURNING status`,
   [config.labId,randomUUID(),event.order_id,line.work_id,line.sku_id,warehouse.id,line.quantity,line.unit,fits?'reservada':'faltante',event.id]);
  if(inserted.rows[0].status==='reservada') reserved++; else shortages++;
  // Costura de prueba en proceso (como afterWork en órdenes); no existe interruptor HTTP.
  if(afterReservation) await afterReservation({client,event,line,index:reserved+shortages});
 }
 // David (2026-12-07): si la reserva llega cuando el trabajo ya está en producción y falta material, queda en espera.
 if(shortages) await retenerPorMaterial(client,config,{orderId:event.order_id,exigir:true});
 const check=(await client.query(`WITH expected AS (
   SELECT $1::uuid AS laboratory_id,$2::uuid AS source_event_id,$3::uuid AS order_id,(e->>'work_id')::uuid AS work_id,(e->>'sku_id')::uuid AS sku_id,
    $4::uuid AS warehouse_id,e->>'unit' AS unit,(e->>'quantity')::numeric AS quantity FROM jsonb_array_elements($5::jsonb) e),
  actual AS (SELECT laboratory_id,source_event_id,order_id,work_id,sku_id,warehouse_id,unit,quantity FROM stock_reservations WHERE laboratory_id=$1 AND source_event_id=$2)
  SELECT (SELECT count(*) FROM expected)::int AS expected_rows,(SELECT count(*) FROM actual)::int AS actual_rows,
   (SELECT count(*) FROM (SELECT * FROM expected EXCEPT ALL SELECT * FROM actual) m)::int AS missing,
   (SELECT count(*) FROM (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected) x)::int AS extra`,
  [config.labId,event.id,event.order_id,warehouse.id,JSON.stringify(lines.map(l=>({work_id:l.work_id,sku_id:l.sku_id,unit:l.unit,quantity:l.quantity})))])).rows[0];
 if(check.expected_rows!==check.actual_rows||check.missing||check.extra)
  throw new DemandError('POSTCONDICION_RESERVAS',`esperadas ${check.expected_rows}, persistidas ${check.actual_rows}, faltantes ${check.missing}, extra ${check.extra}`);
 return {status:'reserved',warehouse_id:warehouse.id,lab_date,lines:lines.length,reserved,shortages,...(omitted.length?{omitted_works:omitted}:{}),
  resolution_version:resolution?.version??null,resolution:resolutionOutcome};
}
