import {fechaDiaTextoSql} from '../../../shared/fechas-texto.js';
// Definición ÚNICA de existencia utilizable y compromiso por clave K=(laboratorio, almacén, SKU),
// compartida por el consumidor de reservas y por surtirMaterial. Todo en numeric de PostgreSQL.
//  E = Σ on_hand de lotes ELEGIBLES a la fecha del laboratorio (expires_at no nulo y ≥ fecha).
//  C = Σ (quantity − fulfilled) de reservas en estado 'reservada' (protección; no incluye faltante,
//      cancelada ni surtida).
//  L = max(0, E − C): existencia utilizable libre.
// La fecha del laboratorio se deriva de UN instante capturado tras adquirir los bloqueos de
// inventario, en la zona horaria operativa confirmada (config.laboratoryTimezone). La CTE
// MATERIALIZED evalúa el reloj UNA sola vez: `at` y `lab_date` salen del mismo valor. El instante
// solo puede sustituirse por una costura en proceso (pruebas); nunca por HTTP.
export const labDateSql=`WITH instant AS MATERIALIZED (SELECT coalesce($1::timestamptz,clock_timestamp()) AS at)
 SELECT at,(at AT TIME ZONE $2)::date::text AS lab_date FROM instant`;
export async function evaluationInstant(client,config,clock) {
 if(!config.laboratoryTimezone) throw new Error('ZONA_HORARIA_NO_CONFIGURADA: config.laboratoryTimezone es obligatoria');
 return (await client.query(labDateSql,[clock?.()??null,config.laboratoryTimezone])).rows[0];
}
// Validación de arranque, sin fallback: la zona debe existir como nombre IANA en PostgreSQL.
// Abreviaturas ('CST') y desplazamientos POSIX ('UTC+6') no se admiten.
export async function assertLaboratoryTimezone(db,config) {
 const tz=config.laboratoryTimezone;
 if(typeof tz!=='string'||!tz.trim()) throw new Error('ZONA_HORARIA_NO_CONFIGURADA: config.laboratoryTimezone es obligatoria');
 if(!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(tz)||!(await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[tz])).rowCount) throw new Error(`ZONA_HORARIA_INVALIDA: "${tz}" no es una zona IANA reconocida`);
}
// Un lote con retención vigente (cuarentena, bloqueo o dañado; Inventarios, migración 026) en ese almacén o en todos
// (warehouse_id nulo) no es utilizable. Misma definición que el módulo de Inventarios y que su disparador de salidas.
// Un almacén de tipo cuarentena (041) tampoco aporta existencia utilizable: todo lo que tiene está en evaluación.
const heldSql=(lot,warehouse)=>`(EXISTS (SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=$1 AND h.lot_id=${lot}
   AND h.released_at IS NULL AND (h.warehouse_id IS NULL OR h.warehouse_id=${warehouse}))
   OR EXISTS (SELECT 1 FROM inventory_warehouse_profiles wq WHERE wq.laboratory_id=$1 AND wq.warehouse_id=${warehouse} AND wq.kind='cuarentena'))`;
// Fragmentos ÚNICOS de E y C. `sku` es la expresión SQL del SKU; $1 laboratorio, $2 almacén, $4 fecha.
const eligibleSum=sku=>`(SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id)
   WHERE b.laboratory_id=$1 AND b.warehouse_id=$2 AND b.sku_id=${sku} AND lo.expires_at IS NOT NULL AND lo.expires_at>=$4::date
   AND NOT ${heldSql('b.lot_id','b.warehouse_id')})`;
const committedSum=sku=>`(SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r
   WHERE r.laboratory_id=$1 AND r.warehouse_id=$2 AND r.sku_id=${sku} AND r.status='reservada')`;
export const availabilitySql=`SELECT e::text AS e,c::text AS c,greatest(0,e-c)::text AS l FROM (SELECT
 ${eligibleSum('$3')} AS e,
 ${committedSum('$3')} AS c) x`;
// Misma definición para varias claves de un almacén en una sola consulta ($3 = uuid[] de SKUs).
export const availabilityForSkusSql=`SELECT k.sku_id,x.e::text AS e,x.c::text AS c,greatest(0,x.e-x.c)::text AS l
 FROM unnest($3::uuid[]) AS k(sku_id) CROSS JOIN LATERAL (SELECT
 ${eligibleSum('k.sku_id')} AS e,
 ${committedSum('k.sku_id')} AS c) x ORDER BY k.sku_id`;
export async function keyAvailability(client,config,warehouseId,skuId,labDate) {
 return (await client.query(availabilitySql,[config.labId,warehouseId,skuId,labDate])).rows[0];
}
// Elegibilidad de lotes a una fecha y en un almacén ($4): texto explicativo estable para el error.
export const lotEligibilitySql=`SELECT id,sku_id,expires_at::text AS expires_at,(expires_at IS NOT NULL AND expires_at>=$3::date AND NOT held) AS eligible,
 CASE WHEN expires_at IS NULL THEN 'sin fecha de vencimiento' WHEN expires_at<$3::date THEN 'vencido el '||${fechaDiaTextoSql('expires_at')}
  WHEN held THEN 'retenido (cuarentena, bloqueo o recall)' ELSE 'elegible' END AS reason
 FROM (SELECT lo.id,lo.sku_id,lo.expires_at,${heldSql('lo.id','$4::uuid')} AS held FROM stock_lots lo
  WHERE lo.laboratory_id=$1 AND lo.id=ANY($2::uuid[])) x`;
