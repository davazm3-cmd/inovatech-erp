import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config} from './helpers.js';

// 080 (volumen en CI, 2026-10-09): inventory_material_line lleva en línea los cuerpos de sus tres componentes en lugar de
// llamar a inventory_estimated_quantity, inventory_satisfied_quantity e inventory_accepted_quantity. Esta prueba fija que el
// resultado es el MISMO que la definición de la 054 (las tres funciones, que siguen existiendo, con sus fórmulas) para cada
// trabajo y artículo con reserva, consumo, inutilización o diferencia en la base de prueba (las pruebas anteriores dejan
// consumos, custodia, diferencias aceptadas y unidades abiertas), más un par sin trabajo.
after(async () => {await owner.end();});

const REFERENCIA_054 = `SELECT b.e::numeric(14,4) AS estimated,b.r::numeric(14,4) AS consumed,b.a::numeric(14,4) AS accepted,
  (CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4) AS accepted_effective,
  (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4) AS duplicated,
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4) AS pending,
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4) AS excess,b.o AS open_unit
 FROM (SELECT public.inventory_estimated_quantity(k.lab,k.work,k.sku) AS e,coalesce(public.inventory_satisfied_quantity(k.lab,k.work,k.sku),0) AS r,
   public.inventory_accepted_quantity(k.lab,k.work,k.sku) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=k.lab AND u.work_id=k.work AND u.sku_id=k.sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o
   OFFSET 0) b`;

test('080: la línea de material da lo mismo que sus tres funciones componentes (definición de la 054)', async () => {
  const {rows} = await owner.query(`WITH k AS (
      SELECT laboratory_id AS lab,work_id AS work,sku_id AS sku FROM stock_reservations WHERE laboratory_id=$1
      UNION SELECT laboratory_id,work_id,sku_id FROM inventory_consumptions WHERE laboratory_id=$1 AND work_id IS NOT NULL
      UNION SELECT laboratory_id,work_id,sku_id FROM inventory_consumption_inutilizations WHERE laboratory_id=$1
      UNION SELECT laboratory_id,work_id,sku_id FROM inventory_demand_differences WHERE laboratory_id=$1
      UNION SELECT $1::uuid,gen_random_uuid(),(SELECT id FROM skus WHERE laboratory_id=$1 LIMIT 1))
    SELECT k.work,k.sku,to_jsonb(l) AS linea,to_jsonb(r) AS referencia,
      (l.consumed>0) AS con_consumo,(l.accepted>0) AS con_aceptada,l.open_unit AS con_unidad_abierta,(l.pending=0) AS satisfecha
    FROM k CROSS JOIN LATERAL public.inventory_material_line(k.lab,k.work,k.sku) l
    CROSS JOIN LATERAL (${REFERENCIA_054}) r`, [config.labId]);
  assert.ok(rows.length > 1, 'sin líneas que comparar');
  const distintas = rows.filter(x => JSON.stringify(x.linea) !== JSON.stringify(x.referencia));
  assert.deepEqual(distintas.map(x => ({work: x.work, sku: x.sku, linea: x.linea, referencia: x.referencia})), []);
  // La comparación cubre los casos que mueven la línea, no solo líneas en cero.
  assert.ok(rows.some(x => x.con_consumo), 'ninguna línea con consumo');
  assert.ok(rows.some(x => x.satisfecha) && rows.some(x => !x.satisfecha), 'faltan líneas satisfechas o pendientes');
});
