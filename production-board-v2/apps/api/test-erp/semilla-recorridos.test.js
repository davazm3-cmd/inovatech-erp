import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {sid} from '../src/semillas/_util.js';

// Los casos que siembra src/semillas/055_inventarios.js se terminan de recorrer con los comandos reales (decisión del
// 2026-10-04: los datos nuevos deben permitir probar los recorridos completos y sus excepciones). Cada prueba parte del
// estado sembrado de una orden y la auditoría de consistencia queda limpia al final.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['almacen', 'calidad', 'tecnico', 'admin', 'coordinador']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
  // Sin criterios de reutilización: lo devuelto lo evalúa Calidad a mano (como en la semilla).
  const actual = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.reutilizacion')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.reutilizacion', {expected_revision: actual.revision ?? '0', payload: {criterios: []},
    reason: 'Sin criterios (prueba de la semilla)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['almacen', 'admin'];

const orden = key => sid(`orden:${key}`);
const unidad = async key => (await owner.query('SELECT id,code,work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orden(key)])).rows[0];
const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const custodias = async (workId, skuCode) => (await owner.query(`SELECT k.delivery_movement_id,k.lot_id,k.revision::text AS revision,k.assigned::text AS assigned,
    k.in_return::text AS in_return,k.returned::text AS returned,k.consumed::text AS consumed FROM inventory_delivery_custody k JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id)
  WHERE k.laboratory_id=$1 AND k.work_id=$2 AND s.code=$3 ORDER BY k.created_at,k.delivery_movement_id`, [lab, workId, skuCode])).rows;
const itemDe = async movementId => (await owner.query(`SELECT id,revision::text AS revision,pending::text AS pending,released::text AS released,rejected::text AS rejected,
  written_off::text AS written_off FROM inventory_quarantine_items WHERE laboratory_id=$1 AND movement_id=$2`, [lab, movementId])).rows[0];
const costo = async movementId => (await owner.query('SELECT cost_promedio::text AS c,source_promedio AS s FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2',
  [lab, movementId])).rows[0];
const medicion = (quantity, unit = 'disco') => ({quantity, unit, method: 'conteo'});
const evaluarCuarentena = (id, revision, result, measurement, justification = 'Dictamen SINTÉTICO (prueba de la semilla)') =>
  http.post(S.calidad, `/api/v1/inventario/cuarentena/${id}/evaluacion`, {expected_revision: revision, result, measurement, justification, warehouse_id: null}, {key: randomUUID()});
const auditar = async () => {
  const c = await owner.connect();
  try {return await auditarInventario(c, config);} finally {c.release();}
};
const estado = async u => (await http.get(S.coordinador, '/api/v1/produccion/unidades')).body.items.find(x => x.unit_id === u.id).materials_status;

test('recall (OT-0009): la devolución registrada de los discos se recibe a cuarentena al costo de su entrega; Calidad no puede liberarla, la declara no apta y Almacén la da de baja', async () => {
  const [dev] = (await owner.query(`SELECT id,quantity::text AS q,delivery_movement_id FROM inventory_delivery_returns WHERE laboratory_id=$1 AND order_id=$2 AND status='registrada'`,
    [lab, orden('o09')])).rows;
  assert.equal(dev.q, '2.0000');
  let r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/devoluciones/${dev.id}/recepcion`, {measurement: medicion('2'), note: 'Discos del lote en recall (prueba)'},
    {key: randomUUID()});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Bodega única (270): se retiene en el lote «en revisión» de su lote, dentro de la Bodega.
  assert.deepEqual([r.body.status, r.body.warehouse_code, r.body.retained, r.body.shortfall], ['recibida', 'ALMACEN-PRINCIPAL', true, '0.0000']);
  assert.equal((await owner.query('SELECT l.review_of_lot_id IS NOT NULL AS rev FROM stock_movements m JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id) WHERE m.laboratory_id=$1 AND m.id=$2',
    [lab, r.body.movement_id])).rows[0].rev, true, 'entra al lote en revisión');
  assert.deepEqual(await costo(r.body.movement_id), {c: (await costo(dev.delivery_movement_id)).c, s: 'entrega'}, 'vuelve al costo de su entrega');
  const it = await itemDe(r.body.movement_id);
  assert.equal(it.pending, '2.0000');
  r = await evaluarCuarentena(it.id, it.revision, 'apto', medicion('2'));
  assert.deepEqual([r.status, r.body.code], [409, 'LOTE_RETENIDO'], 'un lote en recall no se libera');
  r = await evaluarCuarentena(it.id, it.revision, 'no_apto', medicion('2'), 'Lote en recall RC-00001 (prueba)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/evaluaciones/${r.body.evaluation_id}/baja`, {quantity: '2', reason_code: 'rechazo_calidad', note: 'Recall (prueba)'},
    {key: randomUUID()});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const fin = (await owner.query('SELECT pending::text AS p,written_off::text AS w FROM inventory_quarantine_items WHERE laboratory_id=$1 AND id=$2', [lab, it.id])).rows[0];
  assert.deepEqual([fin.p, fin.w], ['0.0000', '2.0000'], 'dado de baja una sola vez');
});

test('sustitución (OT-0027): el tornillo devuelto a cuarentena muestra su entrega de origen; Calidad lo declara apto y vuelve al almacén de la entrega', async () => {
  const [it] = (await owner.query(`SELECT qi.id,qi.revision::text AS revision,qi.pending::text AS pending FROM inventory_quarantine_items qi
    JOIN inventory_custody_entries e ON (e.laboratory_id,e.movement_id)=(qi.laboratory_id,qi.movement_id)
    JOIN inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
    WHERE qi.laboratory_id=$1 AND k.order_id=$2`, [lab, orden('o27')])).rows;
  assert.equal(it.pending, '1.0000');
  const fila = (await http.get(S.calidad, '/api/v1/inventario/material-entregado?estado=abiertos')).body.quarantine.find(x => x.id === it.id);
  assert.equal(fila.order_folio, 'OT-0027');
  assert.match(fila.return_folio, /^MC-\d+$/);
  const r = await evaluarCuarentena(it.id, it.revision, 'apto', medicion('1', 'unidad'), 'Blíster íntegro tras revisión (prueba)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.warehouse_code, 'ALMACEN-PRINCIPAL');
});

test('sobrante de un trabajo entregado (OT-0024): Almacén lo devuelve, se recibe sin cuantificar y se cuantifica después; ya no queda material asignado', async () => {
  const u = await unidad('o24');
  const [k] = (await custodias(u.work_id, 'SKU-ZIR-DISCO')).filter(x => x.assigned !== '0.0000');
  assert.equal(k.assigned, '1.0000');
  let r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/${k.delivery_movement_id}/resolucion`, {expected_revision: k.revision, origen: 'asignado',
    motivo: 'excedente', lines: [{kind: 'devolucion', quantity: '1'}], note: 'Disco sin usar de un trabajo entregado (prueba)'}, {key: randomUUID()});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.additional_reservation, null, 'excedente: sin necesidad');
  const id = r.body.returns[0].return_id;
  r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/devoluciones/${id}/recepcion`, {sin_cuantificar: true, note: 'Caja cerrada: se cuenta al abrirla (prueba)'},
    {key: randomUUID()});
  assert.deepEqual([r.status, r.body.status], [200, 'sin_cuantificar']);
  r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/devoluciones/${id}/cuantificacion`, {measurement: medicion('1')}, {key: randomUUID()});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.warehouse_code, r.body.shortfall], ['recibida', 'ALMACEN-PRINCIPAL', '0.0000']);
  assert.equal((await owner.query('SELECT l.review_of_lot_id IS NOT NULL AS rev FROM stock_movements m JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id) WHERE m.laboratory_id=$1 AND m.id=$2',
    [lab, r.body.movement_id])).rows[0].rev, true, 'entra al lote en revisión');
  const [k2] = await custodias(u.work_id, 'SKU-ZIR-DISCO');
  assert.deepEqual([k2.assigned, k2.in_return, k2.returned], ['0.0000', '0.0000', '1.0000']);
});

test('pérdida (OT-0014): se surte la reserva adicional y el trabajo consume lo entregado completo; sus materiales quedan consumidos', async () => {
  const u = await unidad('o14');
  const resina = await skuDe('SKU-RESINA');
  const [res] = (await owner.query(`SELECT id,warehouse_id,quantity::text AS q FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3
    AND status IN ('reservada','faltante')`, [lab, u.work_id, resina])).rows;
  assert.equal(res.q, '2.0000', 'la pérdida dejó reservado solo lo perdido');
  const [lote] = (await owner.query(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id WHERE b.laboratory_id=$1 AND b.sku_id=$2 AND b.warehouse_id=$3
    AND b.on_hand>=2 AND l.expires_at>current_date+3 AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.lot_id=b.lot_id AND h.released_at IS NULL) ORDER BY l.expires_at LIMIT 1`,
  [lab, resina, res.warehouse_id])).rows;
  let r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orden('o14'), warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote.lot_id, quantity: '2'}]}, {key: randomUUID()});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const porLote = new Map();
  for (const k of await custodias(u.work_id, 'SKU-RESINA')) porLote.set(k.lot_id, ((porLote.get(k.lot_id) ?? 0) + Number(k.assigned)));
  r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: u.id, warehouse_id: null,
    lines: [...porLote].filter(([, q]) => q > 0).map(([lot_id, q]) => ({lot_id, quantity: q.toFixed(4)}))}, {key: randomUUID()});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT inventory_satisfied_quantity($1,$2,$3)::numeric(14,4)::text AS q', [lab, u.work_id, resina])).rows[0].q, '12.0000');
  assert.equal(await estado(u), 'consumido');
});

test('retrabajo (OT-0020): el colorante entregado para repetir la caracterización se consume y vuelve a satisfacer la demanda', async () => {
  const u = await unidad('o20');
  const colorante = await skuDe('SKU-COLORANTE');
  const antes = (await owner.query('SELECT inventory_satisfied_quantity($1,$2,$3)::numeric(14,4)::text AS q', [lab, u.work_id, colorante])).rows[0].q;
  assert.equal(antes, '0.0000', 'lo inutilizado dejó de satisfacerla');
  const [k] = (await custodias(u.work_id, 'SKU-COLORANTE')).filter(x => x.assigned !== '0.0000');
  const r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: u.id, warehouse_id: null, lines: [{lot_id: k.lot_id, quantity: k.assigned}]}, {key: randomUUID()});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT inventory_satisfied_quantity($1,$2,$3)::numeric(14,4)::text AS q', [lab, u.work_id, colorante])).rows[0].q, '0.2000');
});

test('faltantes de tornillos: al recibir la OC-00002 aprobada, la protección de faltantes las convierte en reservas; la auditoría queda limpia', async () => {
  const tornillo = await skuDe('SKU-TORNILLO');
  const faltantes = async () => (await owner.query("SELECT count(*)::int AS n FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=$2 AND status='faltante'",
    [lab, tornillo])).rows[0].n;
  // D1 (2026-10-04): la reserva nace al aprobar; OT-0003, aún en revisión, ya no compromete su tornillo. Quedan OT-0007 y OT-0011.
  assert.ok(await faltantes() >= 2, 'la semilla deja faltantes de tornillos');
  const oc = (await owner.query('SELECT revision::text AS r,approval_status FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [lab, sid('oc:2')])).rows[0];
  assert.equal(oc.approval_status, 'aprobada');
  const vence = (await owner.query("SELECT (current_date+700)::text AS d")).rows[0].d;
  let r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${sid('oc:2')}/recepcion`, {expected_revision: oc.r, reference: 'Remisión PRV-C (prueba)',
    lines: [{line: 1, new_lot: {code: `TP-PRUEBA-${randomUUID().slice(0, 4).toUpperCase()}`, expires_at: vence}, quantity: '40'}]}, {key: randomUUID()});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'recibida');
  r = await http.post(S.almacen, '/api/v1/inventario/reservas/proteccion', {sku_id: tornillo}, {key: randomUUID()});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await faltantes(), 0);
  const a = await auditar();
  assert.deepEqual(a.checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`), []);
  assert.equal(a.checks.find(x => x.code === 'SOBRANTE_ENTREGADO').failures, 0, 'el sobrante de OT-0024 quedó resuelto');
});
