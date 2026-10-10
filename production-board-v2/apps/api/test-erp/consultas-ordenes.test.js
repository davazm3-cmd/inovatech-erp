import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

let app, http, admin, recepcion;
before(async () => {
  await exigirBaseDePrueba(owner, config.db.database);
  app = await nuevaApp(); http = cliente(app); admin = await sesion('admin'); recepcion = await sesion('recepcion');
});
after(async () => {await app?.close(); await owner.end();});
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const crear = async (filters = {}, who = admin, key = randomUUID()) => ok(await http.post(who, '/api/v1/tablero/ordenes/consultas', filters, {key}), 201);
const pagina = (cut, cursor = null, who = admin) => http.get(who,
  `/api/v1/tablero/ordenes?consulta_id=${cut.consulta_id}&limit=5${cursor ? `&cursor=${cursor}` : ''}`);

test('el recorrido coincide con un oráculo completo; hay totales globales y no duplica filas', async () => {
  const expected = (await owner.query(`SELECT o.id FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND ((a.delivered_at IS NULL AND a.cancelled_at IS NULL)
      OR coalesce(a.delivered_at,a.cancelled_at)>now()-interval '60 days') ORDER BY o.submitted_at DESC,o.id`, [config.labId])).rows.map(r => r.id);
  const cut = await crear(); let cursor = null; const ids = [];
  do {
    const p = ok(await pagina(cut, cursor));
    assert.equal(p.total, expected.length); assert.equal(p.counts.all, expected.length); assert.ok(p.items.length <= 5);
    ids.push(...p.items.map(r => r.order_id)); cursor = p.next_cursor;
  } while (cursor);
  assert.deepEqual(ids, expected); assert.equal(new Set(ids).size, ids.length);
});

test('la pendiente de 400 días aparece y el corte sobrevive a inserciones y cambios posteriores', async () => {
  const o = await capturarOrden(http, recepcion, {patient: 'Búsqueda ácida 400 · SINTÉTICO'});
  const c = await owner.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL session_replication_role=replica');
    await c.query("UPDATE orders SET submitted_at=now()-interval '400 days' WHERE laboratory_id=$1 AND id=$2", [config.labId, o.orderId]);
    await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  const cut = await crear({q: 'busqueda acida 400'});
  const first = ok(await pagina(cut)); assert.equal(first.total, 1); assert.equal(first.items[0].order_id, o.orderId);
  await capturarOrden(http, recepcion, {patient: 'Búsqueda ácida 400 segunda · SINTÉTICO'});
  assert.deepEqual(ok(await pagina(cut)).items, first.items);
  assert.equal(ok(await pagina(await crear({q: 'busqueda acida 400'}))).total, 2);
});

test('idempotencia, dueño del corte, cursores incompatibles y filtros económicos conservan permisos', async () => {
  const key = randomUUID(), cut = await crear({}, admin, key);
  assert.deepEqual(await crear({}, admin, key), cut);
  assert.equal((await pagina(cut, null, recepcion)).status, 404);
  const first = ok(await pagina(cut)); assert.ok(first.next_cursor);
  const other = await crear({estado: 'aprobada'});
  const bad = await pagina(other, first.next_cursor); assert.equal(bad.status, 400); assert.equal(bad.body.code, 'CURSOR_INCOMPATIBLE');
  const deny = await http.post(recepcion, '/api/v1/tablero/ordenes/consultas', {cobranza: 'por-decidir'});
  assert.equal(deny.status, 403);
});

test('un cambio de autorización invalida el corte y la expiración es explícita', async () => {
  const cut = await crear();
  await owner.query('UPDATE users SET auth_revision=auth_revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, admin.user]);
  const changed = await pagina(cut); assert.equal(changed.status, 409); assert.equal(changed.body.code, 'AUTORIZACION_CAMBIO');
  const next = await crear();
  await owner.query("UPDATE read_queries SET created_at=now()-interval '10 minutes',expires_at=now()-interval '1 minute' WHERE laboratory_id=$1 AND id=$2", [config.labId, next.consulta_id]);
  const expired = await pagina(next); assert.equal(expired.status, 409); assert.equal(expired.body.code, 'CONSULTA_VENCIDA');
});
