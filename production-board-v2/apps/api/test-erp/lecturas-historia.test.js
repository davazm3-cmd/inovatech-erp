import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {createApp} from '../src/app.js';
import {poolRuntime} from '../src/conexiones.js';

// Etapa 1 de la auditoría técnica del 2026-10-06 («lecturas con historia»): lo que vuelve lentas las lecturas con la historia
// acumulada no debe volver. Con la semilla (pocos datos) se comprueba la FORMA, que es lo que crece:
//  · H-10: las funciones de costo y la línea de material D20 (054) se expanden en la consulta que las une (ningún «Function
//    Scan» que se recorra por cada fila) y conservan sus valores y su validación del método;
//  · H-11: Inteligencia no lee otros módulos con su transacción abierta: 16 lecturas simultáneas con un pool de 10 responden 200;
//  · H-09: Metas y la portada no ejecutan la conciliación completa de Inventarios para la cobertura global;
//  · H-12: el historial de Producción por ventana da lo mismo que la definición por día de antes.
// El volumen y los tiempos los mide dev/erp/volumen (npm run erp:volumen y el job manual de CI).
const lab = config.labId;
let app, http, runtime;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 2});
  for (const u of ['admin', 'coordinador', 'almacen', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

// Plan del runtime (con sus privilegios: una función se expande solo si quien consulta puede ejecutarla).
async function plan(sql, params) {
  const c = await runtime.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return (await c.query(`EXPLAIN (FORMAT JSON) ${sql}`, params)).rows[0]['QUERY PLAN'][0].Plan;
  } finally {await c.query('ROLLBACK'); c.release();}
}
const nodos = p => [p, ...(p.Plans ?? []).flatMap(nodos)];
const escaneosDeFuncion = p => nodos(p).filter(n => n['Node Type'] === 'Function Scan').map(n => n['Function Name']);
const uno = async (sql, params) => (await owner.query(sql, params)).rows[0];

test('H-10: las funciones de costo, la línea D20 y la demanda vigente se expanden en la consulta que las une (sin Function Scan)', async () => {
  const work = (await uno('SELECT work_id FROM inventory_consumptions WHERE laboratory_id=$1 ORDER BY number LIMIT 1', [lab]))?.work_id;
  assert.ok(work, 'la semilla tiene consumos');
  const consultas = {
    inventory_movement_costs: [`SELECT m.id,mc.unit_cost FROM stock_movements m LEFT JOIN inventory_movement_costs($1,'promedio_ponderado') mc ON mc.movement_id=m.id
      WHERE m.laboratory_id=$1`, [lab]],
    inventory_lot_costs: [`SELECT b.lot_id,lc.unit_cost FROM stock_balances b JOIN inventory_lot_costs($1,'identificado_por_lote') lc ON lc.lot_id=b.lot_id
      WHERE b.laboratory_id=$1`, [lab]],
    inventory_material_charges: ['SELECT * FROM inventory_material_charges($1,$2::text,$3::uuid)', [lab, 'estandar', work]],
    inventory_custody_value: ['SELECT * FROM inventory_custody_value($1,$2::text)', [lab, 'promedio_ponderado']],
    inventory_material_line: [`SELECT sr.id,ml.pending FROM stock_reservations sr CROSS JOIN LATERAL inventory_material_line(sr.laboratory_id,sr.work_id,sr.sku_id) ml
      WHERE sr.laboratory_id=$1`, [lab]],
    // Demanda vigente (055, sin SET desde la 059): la usan la línea D20 y las lecturas de demanda.
    inventory_work_demand: ['SELECT w.id,d.sku_id,d.quantity FROM works w CROSS JOIN LATERAL inventory_work_demand(w.laboratory_id,w.id) d WHERE w.laboratory_id=$1', [lab]],
  };
  for (const [fn, [sql, params]] of Object.entries(consultas)) {
    const p = await plan(sql, params);
    assert.deepEqual(escaneosDeFuncion(p).filter(n => n.startsWith('inventory_')), [], `${fn} se recorre como función en lugar de expandirse: ${JSON.stringify(p).slice(0, 400)}`);
  }
});

test('H-10: mismos costos por método, sin método no hay filas y un método desconocido falla', async () => {
  for (const [metodo, col] of [['estandar', 'cost_estandar'], ['promedio_ponderado', 'cost_promedio'], ['identificado_por_lote', 'cost_lote']]) {
    const x = await uno(`SELECT count(*)::int AS n,(SELECT count(*)::int FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1) AS esperado,
      count(*) FILTER (WHERE mc.unit_cost IS DISTINCT FROM s.${col})::int AS distintos
      FROM inventory_movement_costs($1,$2) mc JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=($1,mc.movement_id)`, [lab, metodo]);
    assert.ok(x.esperado > 0);
    assert.equal(x.n, x.esperado, `${metodo}: un costo por movimiento`);
    assert.equal(x.distintos, 0, `${metodo}: el costo de su columna`);
  }
  // Valuación por lote (046/051): estándar = referencia; promedio = promedio vigente del artículo (o la referencia). AUD-36 (067):
  // una referencia cero cuenta como ninguna.
  const lotes = await uno(`SELECT count(*)::int AS lotes,
      count(*) FILTER (WHERE e.unit_cost IS DISTINCT FROM nullif(p.reference_cost,0)::numeric)::int AS estandar,
      count(*) FILTER (WHERE pp.unit_cost IS DISTINCT FROM coalesce(round(r.avg,4),nullif(p.reference_cost,0)::numeric))::int AS promedio
    FROM stock_lots l LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(l.laboratory_id,l.sku_id)
    LEFT JOIN inventory_cost_running r ON (r.laboratory_id,r.sku_id)=(l.laboratory_id,l.sku_id)
    JOIN inventory_lot_costs($1,'estandar') e ON e.lot_id=l.id JOIN inventory_lot_costs($1,'promedio_ponderado') pp ON pp.lot_id=l.id WHERE l.laboratory_id=$1`, [lab]);
  assert.ok(lotes.lotes > 0);
  assert.deepEqual({estandar: lotes.estandar, promedio: lotes.promedio}, {estandar: 0, promedio: 0});
  const sinMetodo = await uno(`SELECT (SELECT count(*) FROM inventory_movement_costs($1,NULL))::int AS movimientos,(SELECT count(*) FROM inventory_lot_costs($1,NULL))::int AS lotes,
    (SELECT count(*) FILTER (WHERE unit_cost IS NOT NULL) FROM inventory_material_charges($1,NULL,NULL))::int AS cargos_con_costo,
    (SELECT count(*) FROM inventory_material_charges($1,NULL,NULL))::int AS cargos,(SELECT count(*) FROM inventory_material_charges($1,'estandar',NULL))::int AS cargos_estandar`, [lab]);
  assert.deepEqual({movimientos: sinMetodo.movimientos, lotes: sinMetodo.lotes, cargos_con_costo: sinMetodo.cargos_con_costo}, {movimientos: 0, lotes: 0, cargos_con_costo: 0});
  assert.ok(sinMetodo.cargos > 0 && sinMetodo.cargos === sinMetodo.cargos_estandar, 'sin método, los mismos cargos (solo cantidades)');
  for (const f of ["inventory_movement_costs($1,'fifo')", "inventory_lot_costs($1,'fifo')"]) {
    await assert.rejects(owner.query(`SELECT count(*) FROM ${f}`, [lab]), /METODO_COSTEO_INVALIDO: fifo/);
  }
});

test('H-09: RESERVA_ATENDIDA suma surtido y consumo una vez por reserva y sigue detectando una reserva descuadrada', async () => {
  const {auditarInventario} = await import('../src/dominio/consistencia-inventario.js');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const limpia = (await auditarInventario(c, {labId: lab})).checks.find(x => x.code === 'RESERVA_ATENDIDA');
    assert.equal(limpia.failures, 0, JSON.stringify(limpia.examples));
    // Una reserva surtida a la que se le altera lo atendido (sin disparadores, solo en esta transacción que se revierte).
    const r = (await c.query(`SELECT r.id FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.fulfilled>0
      AND EXISTS(SELECT 1 FROM stock_movements m WHERE m.laboratory_id=r.laboratory_id AND m.reason='surtido de reserva '||r.id) ORDER BY r.id LIMIT 1`, [lab])).rows[0];
    assert.ok(r, 'la semilla tiene reservas surtidas');
    await c.query('SET LOCAL session_replication_role = replica');
    await c.query('UPDATE stock_reservations SET fulfilled=fulfilled-0.0001 WHERE laboratory_id=$1 AND id=$2', [lab, r.id]);
    const sucia = (await auditarInventario(c, {labId: lab})).checks.find(x => x.code === 'RESERVA_ATENDIDA');
    assert.equal(sucia.failures, 1);
    assert.equal(sucia.examples[0].reservation_id, r.id);
    assert.match(sucia.examples[0].ref, /: atendido \d+\.\d{4}, registros \d+(\.\d+)?$/);
  } finally {await c.query('ROLLBACK'); c.release();}
});

test('H-09: las comprobaciones D20 por línea, en un solo cálculo, dan lo mismo que su definición por comprobación', async () => {
  const {auditarInventario} = await import('../src/dominio/consistencia-inventario.js');
  const {RESERVA_SATISFECHA_SQL} = await import('../src/dominio/inventarios.js');
  // Definición de cada comprobación por separado (la de antes de agruparlas): oráculo.
  const oraculo = async c => ({
    TRABAJO_ENTREGADO: (await c.query(`SELECT sr.id FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND sr.status<>'cancelada'
      AND EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=sr.laboratory_id AND pu.work_id=sr.work_id)
      AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=sr.laboratory_id AND pu.work_id=sr.work_id AND pu.status<>'entregada')
      AND (sr.status IN ('reservada','faltante') OR NOT ${RESERVA_SATISFECHA_SQL}) ORDER BY 1`, [lab])).rows.map(r => r.id),
    CONSUMO_SUPERIOR_SIN_MOTIVO: (await c.query(`WITH l AS (SELECT co.work_id,co.sku_id,sum(co.excess_quantity) AS motivado FROM inventory_consumptions co
        JOIN works w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.work_id) WHERE co.laboratory_id=$1 AND co.work_revision=w.work_revision GROUP BY co.work_id,co.sku_id)
      SELECT l.work_id||'/'||l.sku_id AS k FROM l CROSS JOIN LATERAL inventory_material_line($1,l.work_id,l.sku_id) ml WHERE NOT ml.open_unit AND ml.excess>l.motivado ORDER BY 1`,
    [lab])).rows.map(r => r.k),
  });
  const auditadas = async c => {
    const r = await auditarInventario(c, {labId: lab});
    const x = code => r.checks.find(k => k.code === code);
    return {te: x('TRABAJO_ENTREGADO'), cs: x('CONSUMO_SUPERIOR_SIN_MOTIVO')};
  };
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    let a = await auditadas(c), o = await oraculo(c);
    assert.deepEqual([a.te.failures, a.cs.failures], [o.TRABAJO_ENTREGADO.length, o.CONSUMO_SUPERIOR_SIN_MOTIVO.length]);
    // Se descuadran una reserva de un trabajo entregado y el consumo de una línea (solo en esta transacción, que se revierte).
    await c.query('SET LOCAL session_replication_role = replica');
    const res = (await c.query(`SELECT sr.id FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND sr.status='surtida'
      AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=sr.laboratory_id AND pu.work_id=sr.work_id AND pu.status<>'entregada')
      AND EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=sr.laboratory_id AND pu.work_id=sr.work_id) ORDER BY sr.id LIMIT 1`, [lab])).rows[0];
    const con = (await c.query(`SELECT co.id,co.work_id,co.sku_id FROM inventory_consumptions co JOIN works w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.work_id)
      WHERE co.laboratory_id=$1 AND co.work_revision=w.work_revision AND co.open_unit_id IS NULL ORDER BY co.number LIMIT 1`, [lab])).rows[0];
    assert.ok(res && con, 'la semilla tiene un trabajo entregado con reserva y un consumo vigente');
    await c.query("UPDATE stock_reservations SET status='reservada' WHERE laboratory_id=$1 AND id=$2", [lab, res.id]);
    await c.query('UPDATE inventory_consumptions SET quantity=quantity+5 WHERE laboratory_id=$1 AND id=$2', [lab, con.id]);
    a = await auditadas(c); o = await oraculo(c);
    assert.ok(o.TRABAJO_ENTREGADO.includes(res.id) && o.CONSUMO_SUPERIOR_SIN_MOTIVO.includes(`${con.work_id}/${con.sku_id}`), 'el oráculo ve los dos descuadres');
    assert.equal(a.te.failures, o.TRABAJO_ENTREGADO.length);
    assert.equal(a.cs.failures, o.CONSUMO_SUPERIOR_SIN_MOTIVO.length);
    assert.ok(a.te.examples.every(e => o.TRABAJO_ENTREGADO.includes(e.reservation_id) && e.work_id && Object.keys(e).join() === 'ref,reservation_id,work_id'));
    assert.ok(a.cs.examples.every(e => o.CONSUMO_SUPERIOR_SIN_MOTIVO.includes(`${e.work_id}/${e.sku_id}`) && Object.keys(e).join() === 'ref,work_id,sku_id'));
    assert.ok(a.cs.examples.some(e => /: excede \d+\.\d{4}, con motivo \d+(\.\d+)?$/.test(e.ref)));
  } finally {await c.query('ROLLBACK'); c.release();}
});

test('H-09: la cobertura «salidas con inicio» de Salud del dato da lo mismo que su definición por salida', async () => {
  const salud = (await http.get(S.admin, '/api/v1/inteligencia/salud')).body;
  const cb = salud.coberturas.find(x => x.id === 'pasos_inicio');
  const esperado = await uno(`SELECT count(*) FILTER (WHERE EXISTS(SELECT 1 FROM production_unit_events i WHERE i.laboratory_id=e.laboratory_id AND i.unit_id=e.unit_id
      AND i.type='inicio' AND i.seq<e.seq AND i.seq>coalesce((SELECT max(x.seq) FROM production_unit_events x WHERE x.laboratory_id=e.laboratory_id AND x.unit_id=e.unit_id
      AND x.type='entrada' AND x.seq<e.seq),0)))::int AS num,count(*)::int AS den FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='salida'`, [lab]);
  assert.ok(esperado.den > 0);
  assert.deepEqual({num: cb.num, den: cb.den}, esperado);
});

test('H-11: 16 lecturas de Inteligencia a la vez con un pool de 10 responden 200 y completas', async () => {
  // AUD-132 subió el pool por defecto a 20; esta prueba fija 10 a propósito para seguir probando el caso exigente.
  const chica = await createApp({...config, db: {...config.db, max: 10}});
  const httpChica = cliente(chica);
  try {
  const url = '/api/v1/inteligencia/inventario?periodo=30d';
  const sesiones = await Promise.all(Array.from({length: 16}, () => sesion('direccion')));
  const t0 = Date.now();
  const rs = await Promise.all(sesiones.map(s => httpChica.get(s, url)));
  const ms = Date.now() - t0;
  assert.deepEqual(rs.map(r => r.status), Array(16).fill(200), `estados: ${rs.map(r => r.status)}`);
  for (const r of rs) {
    const txt = JSON.stringify(r.body);
    assert.ok(!txt.includes('"no_disponible"') && !txt.includes('lectura pendiente'), `sección sin lectura del módulo: ${txt.slice(0, 300)}`);
    assert.equal(r.body.reorden.estado, 'ok', 'el reorden de Inventarios llegó');
    assert.deepEqual({...r.body, corte: null}, {...rs[0].body, corte: null}, 'todas con los mismos datos');
  }
  assert.ok(ms < 15000, `16 lecturas simultáneas en ${ms} ms (antes: esperas de 5 s por conexión y 503)`);
  } finally {await chica.close();}
});

test('H-09: Metas y la portada calculan la cobertura global sin correr la conciliación completa de Inventarios', async () => {
  const cur = (await http.get(S.admin, '/api/v1/inteligencia/metas')).body;
  const puesta = await http.post(S.admin, '/api/v1/inteligencia/metas', {expected_revision: cur.revision, metas: {'salud.cobertura_global': '99'}, motivo: 'Prueba H-09 · SINTÉTICA'});
  assert.equal(puesta.status, 200, JSON.stringify(puesta.body));
  // Consultas que hace la API en proceso durante una lectura (sin las de control de transacción).
  const original = pg.Client.prototype.query;
  const capturar = async fn => {
    const textos = [];
    pg.Client.prototype.query = function (text, ...resto) {textos.push(typeof text === 'string' ? text : text?.text ?? ''); return original.call(this, text, ...resto);};
    try {return {r: await fn(), textos};} finally {pg.Client.prototype.query = original;}
  };
  // Firmas de la conciliación de Inventarios (dominio/consistencia-inventario.js). La rentabilidad, que con el permiso de costos
  // (Administración lo trae desde el 2026-12-18) también lee la custodia, no es la conciliación.
  const auditoria = t => t.includes("'surtido de reserva '") || t.includes('inventory_custody_entries e JOIN inventory_delivery_custody k');
  try {
    const salud = await capturar(() => http.get(S.admin, '/api/v1/inteligencia/salud'));
    assert.equal(salud.r.status, 200);
    assert.ok(salud.textos.some(auditoria), 'Salud del dato sí concilia Inventarios');
    const global = salud.r.body.kpis.find(k => k.id === 'salud.cobertura_global').valor;
    for (const url of ['/api/v1/inteligencia/metas', '/api/v1/inteligencia/hoy', '/api/v1/inteligencia/hechos?kpi=salud.cobertura_global']) {
      const x = await capturar(() => http.get(S.admin, url));
      assert.equal(x.r.status, 200, url);
      assert.ok(!x.textos.some(auditoria), `${url} ejecutó la conciliación completa de Inventarios`);
    }
    const metas = (await http.get(S.admin, '/api/v1/inteligencia/metas')).body;
    assert.equal(metas.items.find(i => i.kpi_id === 'salud.cobertura_global').actual, global, 'la misma cobertura global que Salud del dato');
    const hoy = (await http.get(S.admin, '/api/v1/inteligencia/hoy')).body;
    assert.equal(hoy.observaciones.configuradas, true);
    assert.equal(hoy.observaciones.items.some(o => o.id === 'salud.cobertura_global'), global !== null && Number(global) < 99);
  } finally {
    const ahora = (await http.get(S.admin, '/api/v1/inteligencia/metas')).body;
    assert.equal((await http.post(S.admin, '/api/v1/inteligencia/metas', {expected_revision: ahora.revision, metas: {'salud.cobertura_global': null},
      motivo: 'Restituir prueba H-09'})).status, 200);
  }
});

test('H-12: el historial de Producción por ventana da lo mismo que la definición por día', async () => {
  const tz = config.laboratoryTimezone;
  for (const dias of [1, 14, 120]) {
    const r = await http.get(S.coordinador, `/api/v1/produccion/historial?dias=${dias}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.days.length, dias);
    // Definición anterior: una subconsulta por día sobre toda la historia (oráculo).
    const esperado = (await owner.query(`WITH d AS (SELECT generate_series((clock_timestamp() AT TIME ZONE $2)::date-($3::int-1),(clock_timestamp() AT TIME ZONE $2)::date,'1 day')::date AS day)
      SELECT d.day::text AS day,
       (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='entregada' AND (e.at AT TIME ZONE $2)::date=d.day)::int AS delivered,
       (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='creada' AND (e.at AT TIME ZONE $2)::date=d.day)::int AS created,
       (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='lista' AND (e.at AT TIME ZONE $2)::date=d.day)::int AS completed,
       (SELECT count(*) FROM reworks r WHERE r.laboratory_id=$1 AND (r.created_at AT TIME ZONE $2)::date=d.day)::int AS reworks,
       (SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=$1 AND (x.created_at AT TIME ZONE $2)::date=d.day)::int AS nonconformities,
       (SELECT round(avg(extract(epoch FROM pu.delivered_at-pu.created_at)/86400)::numeric,2)::text FROM production_units pu
         WHERE pu.laboratory_id=$1 AND (pu.delivered_at AT TIME ZONE $2)::date=d.day) AS lead_time_days,
       (SELECT count(*) FILTER (WHERE (pu.delivered_at AT TIME ZONE $2)::date<=CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END)::int FROM production_units pu
         JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
         JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
         LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id)
         WHERE pu.laboratory_id=$1 AND (pu.delivered_at AT TIME ZONE $2)::date=d.day) AS delivered_on_time,
       (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=$1
        AND pu.created_at<((d.day+1)::timestamp AT TIME ZONE $2) AND (pu.delivered_at IS NULL OR pu.delivered_at>=((d.day+1)::timestamp AT TIME ZONE $2))
        AND (pu.cancelled_at IS NULL OR pu.cancelled_at>=((d.day+1)::timestamp AT TIME ZONE $2)))::int AS wip_close
      FROM d ORDER BY d.day`, [lab, tz, dias])).rows;
    assert.deepEqual(r.body.days, esperado, `dias=${dias}`);
    if (dias === 120) assert.ok(esperado.some(d => d.delivered > 0) && esperado.some(d => d.wip_close > 0), 'la ventana tiene entregas y trabajo en proceso');
  }
});

test('H-12: Surtido y consumo: la página sin filtros y sus totales cuadran con el listado completo', async () => {
  const todas = [];
  let cursor = null;
  do {
    const r = await http.get(S.almacen, `/api/v1/inventario/surtido-consumo?limit=7${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.status, 200);
    todas.push(...r.body.items);
    cursor = r.body.next_cursor;
  } while (cursor);
  const completo = (await http.get(S.almacen, '/api/v1/inventario/surtido-consumo?limit=500')).body;
  assert.ok(completo.items.length > 7 && completo.items.length < 500, 'la semilla cabe en una página de 500');
  assert.deepEqual(todas.map(x => x.id), completo.items.map(x => x.id), 'el cursor recorre lo mismo que una sola página');
  assert.equal(completo.total.registros, completo.items.length, 'el total cuenta lo mismo que se lista');
  // Por tipo, la página directa y su total cuentan lo mismo que el listado completo.
  for (const tipo of ['surtido', 'consumo', 'devolucion']) {
    const directa = (await http.get(S.almacen, `/api/v1/inventario/surtido-consumo?tipo=${tipo}&limit=500`)).body;
    const esperado = completo.items.filter(x => x.kind === tipo || (tipo === 'consumo' && x.kind === 'correccion')).length;
    assert.ok(esperado > 0, tipo);
    assert.equal(directa.total.registros, esperado, tipo);
    assert.deepEqual(directa.items.map(x => x.id), completo.items.filter(x => x.kind === tipo || (tipo === 'consumo' && x.kind === 'correccion')).map(x => x.id), tipo);
  }
  // Con búsqueda de texto (todas las uniones) el total sigue contando lo listado.
  const sku = completo.items[0].sku_code;
  const buscada = (await http.get(S.almacen, `/api/v1/inventario/surtido-consumo?q=${encodeURIComponent(sku)}&limit=500`)).body;
  assert.ok(buscada.items.some(x => x.sku_code === sku), 'la búsqueda encuentra el artículo');
  assert.equal(buscada.total.registros, buscada.items.length);
});
