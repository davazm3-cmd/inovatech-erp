import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {diasHabilesAtrasoCaptura} from '../../../shared/captura-fechas.mjs';

// INV-12 (d) (laboratorio, 2026-11-19: «Después de 1 día habil»; D-1, David, 2026-11-26): con el calendario del laboratorio,
// «Órdenes sin avance» cuenta días hábiles. Instala versiones de `laboratorio.calendario` (global, sin vuelta atrás): base propia
// en dev/erp/test-api.mjs. Valores SINTÉTICOS.
let app, http;
const S = {};
const lab = config.labId;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['coordinador', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function ajuste(scope, payload, {reemplazar = false} = {}) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision ?? null,
    payload: reemplazar ? payload : {...cur.payload, ...payload}, reason: 'Prueba INV-12 (d) (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const hoyLab = async () => (await owner.query("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).rows[0].d;
// Candidatas calculadas aparte: aprobadas, sin entregar ni cancelar, con reservas abiertas; día del último avance y días naturales.
async function candidatas(hoy) {
  return (await owner.query(`SELECT oa.folio,x.ultimo_dia,($2::date-x.ultimo_dia::date) AS naturales FROM order_admin oa
      CROSS JOIN LATERAL (SELECT (greatest(
        (SELECT max(e.at) FROM order_events e WHERE e.laboratory_id=oa.laboratory_id AND e.order_id=oa.order_id AND e.type NOT LIKE 'nota\\_%' AND e.type NOT LIKE 'archivo\\_%'),
        (SELECT max(m.created_at) FROM stock_movements m WHERE m.laboratory_id=oa.laboratory_id AND m.order_id=oa.order_id)) AT TIME ZONE 'America/Mexico_City')::date::text AS ultimo_dia) x
    WHERE oa.laboratory_id=$1 AND oa.approved_at IS NOT NULL AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL
      AND EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=oa.laboratory_id AND r.order_id=oa.order_id AND r.status IN ('reservada','faltante'))
    ORDER BY oa.folio`, [lab, hoy])).rows;
}
const lista = async () => (await http.get(S.coordinador, '/api/v1/tablero/ordenes/sin-avance')).body;

test('INV-12 (d): con el calendario del laboratorio, «Órdenes sin avance» cuenta días hábiles; el aviso lo dice', async () => {
  const hoy = await hoyLab();
  const c = await candidatas(hoy);
  assert.ok(c.some(x => x.naturales >= 2), 'la semilla tiene órdenes aprobadas con reservas y al menos 2 días naturales sin avance');

  // Lunes a viernes: lo esperado se calcula con el conteo de días hábiles compartido de Captura.
  const lv = {vigente_desde: '2026-01-01', dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: []};
  await ajuste('laboratorio.calendario', lv, {reemplazar: true});
  await ajuste('inventario.reservas', {dias_sin_avance: 1});
  let l = await lista();
  const esperado = c.filter(x => diasHabilesAtrasoCaptura({vencimiento: x.ultimo_dia, hoy, calendar: lv}) >= 1).map(x => x.folio);
  assert.equal(l.dias_habiles, true);
  assert.deepEqual(l.items.map(x => x.folio).sort(), esperado);
  assert.ok(l.items.every(x => x.dias_habiles === true && x.dias >= 1), JSON.stringify(l.items[0]));

  // Solo hoy es día abierto: cada orden con avance anterior lleva exactamente 1 día hábil, aunque lleve varios naturales.
  // Con plazo de 2 días hábiles la lista queda vacía; con 1, están todas las que avanzaron antes de hoy.
  const soloHoy = {vigente_desde: '2026-01-01', dias_laborables: [], dias_no_laborables: [], dias_abiertos_extraordinarios: [{fecha: hoy, descripcion: 'Abierto (prueba)'}]};
  await ajuste('laboratorio.calendario', soloHoy, {reemplazar: true});
  await ajuste('inventario.reservas', {dias_sin_avance: 2});
  l = await lista();
  assert.deepEqual([l.dias_habiles, l.items], [true, []], 'ninguna orden lleva 2 días hábiles aunque lleve 2 o más naturales');
  await ajuste('inventario.reservas', {dias_sin_avance: 1});
  l = await lista();
  const antes = c.filter(x => x.naturales >= 1).map(x => x.folio);
  assert.deepEqual(l.items.map(x => x.folio).sort(), antes);
  assert.ok(l.items.every(x => x.dias === 1), JSON.stringify(l.items[0]));

  // El aviso dice «día hábil» (solo los avisos de esta evaluación; uno por orden y día).
  const desde = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
  const r = await http.post(S.coordinador, '/api/v1/tablero/ordenes/sin-avance/evaluacion', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const titulos = (await owner.query("SELECT title FROM notifications WHERE laboratory_id=$1 AND kind='orden.sin_avance' AND created_at>=$2", [lab, desde])).rows.map(x => x.title);
  assert.equal(titulos.length, Number(r.body.notificadas));
  assert.ok(titulos.length > 0, 'hay órdenes sin aviso previo hoy');
  assert.ok(titulos.every(t => t.endsWith('sin avance hace 1 día hábil')), titulos[0]);
});
