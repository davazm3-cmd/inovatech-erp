import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden, aprobarOrden} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
import {expandirCorteOrdenes} from '../src/dominio/corte-ordenes.js';

// Hoja de ruta, rama 1 (fix/ordenes-atrasadas, David 2026-10-20): días de atraso, días en «Por aceptar», filtro y
// contador de atrasadas, y el ajuste `ordenes.alertas` (la semilla de ejemplo trae 1 día desde el 2026-10-22). Grupo aislado: cambia configuración global.
let app, http, admin, coordinador, recepcion, tecnico, hoy;
const ord = {};
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const dia = (n) => {const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);};
const fijarCompromiso = (orderId, fecha) => owner.query(`UPDATE order_admin SET committed_due_date=$3,revision=revision+1
  WHERE laboratory_id=$1 AND order_id=$2`, [config.labId, orderId, fecha]);

before(async () => {
  await exigirBaseDePrueba(owner, config.db.database);
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  [admin, coordinador, recepcion, tecnico] = await Promise.all(['admin', 'coordinador', 'recepcion', 'tecnico'].map(sesion));
  hoy = (await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  // Datos fijados antes de la primera lectura del tablero: el envío antiguo se escribe sin disparadores.
  for (const k of ['atrasada', 'entregada', 'aTiempo', 'hoy']) {
    ord[k] = (await capturarOrden(http, recepcion, {patient: `Atrasadas ${k} · SINTÉTICO`})).orderId;
    await aprobarOrden(http, coordinador, ord[k]);
  }
  ord.porAceptar = (await capturarOrden(http, recepcion, {patient: 'Atrasadas por aceptar · SINTÉTICO'})).orderId;
  await fijarCompromiso(ord.atrasada, dia(-3));
  await fijarCompromiso(ord.entregada, dia(-2));
  await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId, ord.entregada]);
  await fijarCompromiso(ord.aTiempo, dia(5));
  await fijarCompromiso(ord.hoy, hoy);
  const c = await owner.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL session_replication_role=replica');
    await c.query("UPDATE orders SET submitted_at=now()-interval '4 days' WHERE laboratory_id=$1 AND id=$2", [config.labId, ord.porAceptar]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
});
after(async () => {await app?.close(); await owner.end();});

const porId = (items) => new Map(items.map(o => [o.order_id, o]));
const corte = async (who, filtros) => {
  const cut = ok(await http.post(who, '/api/v1/tablero/ordenes/consultas', filtros, {key: randomUUID()}), 201);
  const items = [];
  let cursor = null, primera = null;
  do {
    const p = expandirCorteOrdenes(ok(await http.get(who,
      `/api/v1/tablero/ordenes?consulta_id=${cut.consulta_id}&limit=100${cursor ? `&cursor=${cursor}` : ''}`)));
    primera ??= p; items.push(...p.items); cursor = p.next_cursor;
  } while (cursor);
  return {items, counts: primera.counts};
};

test('lista: días de atraso solo en abiertas vencidas y días por aceptar desde el envío, con o sin economía', async () => {
  for (const who of [admin, tecnico]) {
    const lista = ok(await http.get(who, '/api/v1/tablero/ordenes'));
    assert.equal(lista.today, hoy);
    const m = porId(lista.items);
    assert.equal(m.get(ord.atrasada).dias_atraso, 3);
    assert.equal(m.get(ord.atrasada).dias_por_aceptar, null);
    assert.equal(m.get(ord.entregada).dias_atraso, null, 'entregada ya no cuenta');
    assert.equal(m.get(ord.aTiempo).dias_atraso, null);
    assert.equal(m.get(ord.hoy).dias_atraso, null, 'el día del compromiso aún no es atraso');
    const pa = m.get(ord.porAceptar);
    assert.equal(pa.estado_general, 'en-revision');
    assert.equal(pa.dias_por_aceptar, 4);
    assert.equal(pa.dias_atraso, null);
    assert.equal(m.get(ord.atrasada).economy.visible, who === admin);
  }
  // El detalle lleva los mismos días.
  const d = ok(await http.get(tecnico, `/api/v1/tablero/ordenes/${ord.atrasada}`));
  assert.equal(d.dias_atraso, 3);
  assert.equal(ok(await http.get(admin, `/api/v1/tablero/ordenes/${ord.porAceptar}`)).dias_por_aceptar, 4);
});

test('corte: «solo atrasadas» deja solo órdenes con atraso y el contador coincide con la lista completa', async () => {
  const todo = await corte(admin, {});
  const atrasadasTodo = todo.items.filter(o => o.dias_atraso != null).map(o => o.order_id).sort();
  assert.ok(atrasadasTodo.includes(ord.atrasada));
  assert.equal(todo.counts.atrasadas, atrasadasTodo.length);
  const solo = await corte(admin, {solo_atrasadas: true});
  assert.deepEqual(solo.items.map(o => o.order_id).sort(), atrasadasTodo);
  assert.ok(solo.items.every(o => o.dias_atraso > 0));
  for (const k of ['entregada', 'aTiempo', 'hoy', 'porAceptar']) assert.ok(!solo.items.some(o => o.order_id === ord[k]), k);
  // Técnico, sin economía: mismo filtro y mismos días.
  const tec = await corte(tecnico, {solo_atrasadas: true});
  assert.deepEqual(tec.items.map(o => o.order_id).sort(), atrasadasTodo);
  assert.ok(tec.items.every(o => o.economy.visible === false));
  // Combinado con estado: el filtro se suma; la orden por aceptar no tiene compromiso y no aparece.
  assert.ok(!(await corte(admin, {solo_atrasadas: true, estado: 'en-revision'})).items.some(o => o.order_id === ord.porAceptar));
  assert.equal(ok(await http.post(admin, '/api/v1/tablero/ordenes/consultas', {solo_atrasadas: 'si'}), 400).code, 'DATOS_INVALIDOS');
});

test('resumen del panel cuenta las atrasadas', async () => {
  const r = ok(await http.get(admin, '/api/v1/tablero/ordenes/resumen?actualizar=1'));
  const lista = ok(await http.get(admin, '/api/v1/tablero/ordenes?dias_historial=60'));
  assert.equal(r.counts.atrasadas, lista.items.filter(o => o.dias_atraso != null).length);
  assert.ok(r.counts.atrasadas >= 1);
});

test('ajuste ordenes.alertas: la semilla de ejemplo trae 1 día (decisión de David, 2026-10-22), lo leen quienes leen órdenes y solo lo cambia Configuración', async () => {
  const ruta = '/api/v1/configuracion/ajustes/ordenes.alertas';
  const inicial = ok(await http.get(tecnico, ruta));
  // La instalación real no lo siembra (se captura al poner en marcha); la semilla de ejemplo trae el valor confirmado por David.
  assert.equal(inicial.configurado, true);
  assert.deepEqual(inicial.payload, {dias_por_aceptar: 1});
  assert.equal(ok(await http.post(tecnico, ruta, {expected_revision: inicial.revision, payload: {dias_por_aceptar: 3},
    reason: 'Prueba sin permiso'}), 403).code, 'NO_AUTORIZADO');
  for (const malo of [{dias_por_aceptar: 0}, {dias_por_aceptar: 2.5}, {dias_por_aceptar: '3'}, {}, {dias_por_aceptar: 3, extra: 1}]) {
    assert.equal((await http.post(admin, ruta, {expected_revision: inicial.revision, payload: malo, reason: 'Valor inválido'})).status, 422,
      JSON.stringify(malo));
  }
  const guardado = ok(await http.post(admin, ruta, {expected_revision: inicial.revision, payload: {dias_por_aceptar: 3},
    reason: 'Umbral sintético de prueba'}));
  const leido = ok(await http.get(tecnico, ruta));
  assert.equal(leido.configurado, true);
  assert.deepEqual(leido.payload, {dias_por_aceptar: 3});
  assert.equal(leido.revision, guardado.revision);
  // Vaciarlo vuelve a «solo mostrar días».
  ok(await http.post(admin, ruta, {expected_revision: leido.revision, payload: {dias_por_aceptar: null}, reason: 'Sin umbral'}));
  assert.deepEqual(ok(await http.get(admin, ruta)).payload, {dias_por_aceptar: null});
  assert.equal((await http.post(admin, ruta, {expected_revision: leido.revision, payload: {dias_por_aceptar: 4}, reason: 'Revisión vieja'})).status, 409);
});
