import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config} from './helpers.js';
import {estadoMaterialesSql} from '../src/dominio/inventarios.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-131 (aceptada por autorización previa de David, 2026-10-08, noche), sobre PostgreSQL real con los comandos reales: en las
// listas GET /tablero/ordenes y GET /produccion/unidades no se calcula el estado de materiales de lo ya entregado o cancelado
// (`materials_status: null`, «no aplica»: la lista ya lo muestra entregado o cancelado). El detalle de la orden (GET
// /tablero/ordenes/:id) y el de la UP en Inventarios (GET /inventario/consumo-up/:id, y su lista de consumo por UP) lo siguen
// calculando, con las correcciones posteriores incluidas. Nada cambia para lo abierto.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const ESTADOS = ['demanda-pendiente', 'sin-demanda', 'por-reservar', 'incompleto', 'reservado', 'surtido', 'consumido'];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 2});
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'calidad', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const unidad = async id => (await owner.query('SELECT id,status,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];
// Orden de una corona de zirconio (lleva material: disco y colorante), aprobada e incorporada, con su demanda reservada.
async function ordenConMaterial() {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente AUD-131 ${sufijo}-${++seq} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  await procesarEventos(runtime, o.orderId);
  const u = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).rows[0];
  return {orderId: o.orderId, unitId: u.id};
}
// La unidad avanza hasta Calidad, Calidad la libera (con la justificación de materiales incompletos) y se entrega la orden.
async function entregar(o) {
  let revision = (await unidad(o.unitId)).revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${o.unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  r = ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${o.unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(x => ({item_id: x.id, ...(x.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba AUD-131 (material sin consumo registrado)'}));
  assert.equal(r.status, 'lista');
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/entrega`, {received_by: 'Recepción de prueba · SINTÉTICO'}));
  assert.equal((await unidad(o.unitId)).status, 'entregada');
}
const cancelar = async orderId => ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`,
  {expected_revision: ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).revision, reason: 'El dentista canceló el caso (prueba AUD-131)'}));
const enLista = async orderId => ok(await http.get(S.coordinador, '/api/v1/tablero/ordenes')).items.find(x => x.order_id === orderId);
const enUnidades = async unitId => ok(await http.get(S.coordinador, '/api/v1/produccion/unidades')).items.find(x => x.unit_id === unitId);
const detalle = async orderId => ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
// El estado de materiales calculado directamente con la definición del servidor (estadoMaterialesSql), para comparar.
const calculadoOrden = async orderId => (await owner.query(`SELECT ${estadoMaterialesSql('o', 'sr.order_id=o.id')} AS e FROM orders o
  WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, orderId])).rows[0].e;
const calculadoUnidad = async unitId => (await owner.query(`SELECT ${estadoMaterialesSql('pu', 'sr.work_id=pu.work_id')} AS e FROM production_units pu
  WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, unitId])).rows[0].e;

test('AUD-131: la orden y la UP abiertas siguen con su estado de materiales en las listas, igual que en el detalle', async () => {
  const o = await ordenConMaterial();
  const fila = await enLista(o.orderId), d = await detalle(o.orderId);
  assert.ok(ESTADOS.includes(fila.materials_status), JSON.stringify(fila.materials_status));
  assert.notEqual(fila.materials_status, 'sin-demanda', 'la corona lleva material reservado');
  assert.equal(fila.materials_status, d.materials_status, 'la lista y el detalle calculan lo mismo para lo abierto');
  const up = await enUnidades(o.unitId);
  assert.ok(ESTADOS.includes(up.materials_status) && up.materials_status !== 'sin-demanda', JSON.stringify(up.materials_status));
});

test('AUD-131: la orden y la UP entregadas no calculan su estado de materiales en las listas; el detalle sí', async () => {
  const o = await ordenConMaterial();
  await entregar(o);
  const fila = await enLista(o.orderId);
  assert.equal(fila.estado_general, 'entregada');
  assert.equal(fila.materials_status, null, 'la lista de Órdenes no lo calcula para lo entregado');
  const up = await enUnidades(o.unitId);
  assert.equal(up.status, 'entregada');
  assert.equal(up.materials_status, null, 'la lista de Producción › Unidades no lo calcula para lo entregado');
  // El detalle de la orden lo calcula al abrirla, con la misma definición de siempre.
  const d = await detalle(o.orderId);
  assert.ok(ESTADOS.includes(d.materials_status), JSON.stringify(d.materials_status));
  assert.equal(d.materials_status, await calculadoOrden(o.orderId));
  // El de la UP en Inventarios también: su lista de consumo por UP da el estado y su detalle, las líneas de material.
  const consumo = ok(await http.get(S.almacen, '/api/v1/inventario/consumo-up?estado=todas')).items.find(x => x.id === o.unitId);
  assert.ok(ESTADOS.includes(consumo.materials_status), JSON.stringify(consumo.materials_status));
  assert.equal(consumo.materials_status, await calculadoUnidad(o.unitId), 'Inventarios › Consumo por UP calcula el estado de la UP entregada');
  const det = ok(await http.get(S.almacen, `/api/v1/inventario/consumo-up/${o.unitId}`));
  assert.ok(det.materials.some(m => m.sku_code === 'SKU-ZIR-DISCO'), JSON.stringify(det.materials));
});

test('AUD-131: la orden cancelada no calcula su estado de materiales en la lista; el detalle sí', async () => {
  const o = await ordenConMaterial();
  await cancelar(o.orderId);
  const fila = await enLista(o.orderId);
  assert.equal(fila.estado_general, 'cancelada');
  assert.equal(fila.materials_status, null, 'la lista de Órdenes no lo calcula para lo cancelado');
  const d = await detalle(o.orderId);
  assert.ok(ESTADOS.includes(d.materials_status), JSON.stringify(d.materials_status));
  assert.equal(d.materials_status, await calculadoOrden(o.orderId));
  // La UP de una orden cancelada en producción queda cancelada: sale de la lista de Producción › Unidades.
  assert.equal((await unidad(o.unitId)).status, 'cancelada');
  assert.equal(await enUnidades(o.unitId), undefined);
});
