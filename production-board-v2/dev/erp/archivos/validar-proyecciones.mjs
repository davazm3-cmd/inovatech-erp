// Oráculo de recuperación independiente de los productores 099; caller conserva la RR.
import assert from 'node:assert/strict';

const LEGACY=`WITH demanda AS(
 SELECT DISTINCT ON(e.order_id,d->>'work_id') e.order_id,d
 FROM business_events e CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END)d
 WHERE e.laboratory_id=$1 AND e.type='orden_enviada' AND(e.content->>'origin') IS DISTINCT FROM 'material_adicional'
 ORDER BY e.order_id,d->>'work_id',e.sequence DESC)
 SELECT w.id AS work_id,(l->>'sku_id')::uuid AS sku_id,max(l->>'route_node') AS route_node
 FROM works w JOIN demanda d ON d.order_id=w.order_id AND d.d->>'work_id'=w.id::text
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.d->'lines')='array' THEN d.d->'lines' ELSE '[]'::jsonb END
  ||CASE WHEN jsonb_typeof(d.d->'material_coverage')='array' THEN d.d->'material_coverage' ELSE '[]'::jsonb END)l
 WHERE w.laboratory_id=$1 AND l->>'sku_id' IS NOT NULL GROUP BY w.id,(l->>'sku_id')::uuid`;

export async function verificarProyeccionesRestauradas(client,laboratoryId) {
  const hasUnits=(await client.query("SELECT to_regclass('public.unit_change_state') IS NOT NULL AS present")).rows[0].present;
  if(hasUnits)assert.equal((await client.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false,'No recertificar automáticamente Unidades tras recuperación/cola');
  const projections=(await client.query(`SELECT health_production_valid($1) AS production,
    health_custody_valid($1) AS custody,health_material_valid($1) AS material,
    inventory_demand_original_valid($1) AS original_demand`,[laboratoryId])).rows[0];
  assert.ok(Object.values(projections).every(v=>v===true),'Cuatro proyecciones válidas tras recuperación');
  const keys=(await client.query(`WITH expected AS(${LEGACY}),actual AS(
    SELECT work_id,sku_id,route_node FROM inventory_demand_original_pairs WHERE laboratory_id=$1),
    differences AS(SELECT * FROM expected EXCEPT ALL SELECT * FROM actual),
    extras AS(SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)
    SELECT (SELECT count(*)::text FROM expected) AS expected,
      (SELECT count(*)::text FROM actual) AS actual,
      (SELECT count(*)::text FROM differences) AS missing,
      (SELECT count(*)::text FROM extras) AS extra`,[laboratoryId])).rows[0];
  assert.equal(keys.missing,'0','Claves originales ausentes tras recuperación');
  assert.equal(keys.extra,'0','Claves originales adicionales tras recuperación');
  assert.equal(keys.actual,keys.expected);
  return {projections,original_keys:keys};
}
