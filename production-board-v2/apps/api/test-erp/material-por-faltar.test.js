import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, ALMACEN_PRINCIPAL, almacenHeredado} from './helpers.js';
import {materialPorFaltarSql} from '../src/modulos/inventarios/abastecimiento-sql.js';
import {fechaLaboratorio} from '../src/dominio/inventarios.js';
import {poolRuntime} from '../src/conexiones.js';

// Material por faltar (paso 5, decisiones de David del 2026-10-21), sobre PostgreSQL real con los comandos reales:
//  · necesidad = demanda vigente de las órdenes enviadas y sin aprobar (menos lo aceptado como diferencia) + faltantes;
//  · disponible = libre (existencia utilizable − comprometido, como Reorden) + lo pendiente de las OC abiertas;
//  · la lectura solo lista lo que no alcanza, con los folios que lo piden.
// Comparte base con otras pruebas en la suite: cada aserción mide la diferencia que causa su propia orden.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const DISCO = 'SKU-ZIR-DISCO', PORC = 'SKU-PORC-OPACA';
const ZIRCONIO = 'Corona de zirconio · EJEMPLO', CARILLA = 'Carilla de porcelana · EJEMPLO';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const paciente = t => `${t} ${sufijo}-${++seq} · SINTÉTICO`;
const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const folioDe = async orderId => (await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].folio;
const n = x => Number(x ?? 0);

// La fila completa de la consulta para un artículo y almacén (también cuando alcanza), o ceros si no hay necesidad.
async function fila(code, warehouseId = PRINCIPAL) {
  const fecha = await fechaLaboratorio(owner, config);
  const r = await materialPorFaltarSql(owner, config, fecha, {skuId: await skuDe(code), warehouseId});
  return r.items[0] ?? {demand: '0', shortages: '0', on_order: '0', l: '0', need: '0', available: '0', missing: '0', short: false, folios: []};
}
// Demanda vigente de una orden para un artículo, leída de la tabla que escribe la demanda (081).
async function demandaDe(orderId, code) {
  return n((await owner.query(`SELECT sum(dl.quantity)::text AS q FROM inventory_work_demand_current_lines dl
    JOIN works w ON (w.laboratory_id,w.id)=(dl.laboratory_id,dl.work_id) WHERE dl.laboratory_id=$1 AND w.order_id=$2 AND dl.kind='linea'
    AND dl.sku_id=(SELECT id FROM skus WHERE laboratory_id=$1 AND code=$3)`, [lab, orderId, code])).rows[0].q);
}
const faltantesDe = async (orderId, code) => n((await owner.query(`SELECT sum(r.quantity-r.fulfilled)::text AS q FROM stock_reservations r
  WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.status='faltante' AND r.sku_id=(SELECT id FROM skus WHERE laboratory_id=$1 AND code=$3)`,
[lab, orderId, code])).rows[0].q);
const lista = async (who = S.almacen, query = '') => http.get(who, `/api/v1/inventario/material-por-faltar${query}`);

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'almacen', 'calidad', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app?.close?.(); await runtime?.end(); await owner.end();});

test('una orden enviada sin aprobar suma su demanda a la necesidad con su folio; al rebasar lo disponible aparece en la lista', async () => {
  const antes = await fila(DISCO);
  const a = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente por faltar A')});
  const da = await demandaDe(a.orderId, DISCO);
  assert.ok(da > 0, 'la corona de zirconio pide disco en su demanda');
  let x = await fila(DISCO);
  assert.equal(n(x.demand) - n(antes.demand), da, 'la demanda de la orden enviada entra en la necesidad');
  assert.equal(n(x.need), n(x.demand) + n(x.shortages));
  assert.equal(n(x.available), n(x.l) + n(x.on_order));
  assert.ok(x.folios.includes(await folioDe(a.orderId)), JSON.stringify(x.folios));
  // Una orden más grande hasta rebasar lo disponible.
  const falta = Math.max(0, n(x.available) - n(x.need));
  const qty = String(Math.ceil((falta + 1) / da) + 1);
  const b = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: qty, patient: paciente('Paciente por faltar B')});
  x = await fila(DISCO);
  assert.equal(x.short, true, JSON.stringify(x));
  assert.equal(n(x.missing), n(x.need) - n(x.available));
  const r = await lista();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const it = r.body.items.find(i => i.sku_code === DISCO && i.warehouse_id === PRINCIPAL);
  assert.ok(it, 'el disco aparece por faltar');
  assert.ok(it.folios.includes(await folioDe(a.orderId)) && it.folios.includes(await folioDe(b.orderId)), JSON.stringify(it.folios));
  assert.ok(r.body.items.every(i => i.short === true), 'la lectura solo lista lo que no alcanza');
  assert.equal(typeof r.body.lineas_sin_dato, 'number');
  assert.match(r.body.lab_date, /^\d{4}-\d{2}-\d{2}$/);
});

test('lo pendiente de una OC abierta suma a lo disponible y saca el artículo de la lista', async () => {
  const antes = await fila(DISCO);
  assert.equal(antes.short, true, 'la prueba anterior dejó el disco por faltar');
  const prv = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVMF-${sufijo}`, name: `Proveedor material por faltar ${sufijo} · EJEMPLO`});
  assert.equal(prv.status, 201, JSON.stringify(prv.body));
  const cantidad = String(Math.ceil(n(antes.missing)) + 5);
  // Almacén prepara la OC sin precio (AUD-03): basta para contar lo pendiente de recibir.
  const oc = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.body.supplier_id, warehouse_id: PRINCIPAL,
    lines: [{sku_id: await skuDe(DISCO), quantity: cantidad}]});
  assert.equal(oc.status, 201, JSON.stringify(oc.body));
  const x = await fila(DISCO);
  assert.equal(n(x.on_order) - n(antes.on_order), n(cantidad), 'la OC en borrador cuenta como en pedido');
  assert.equal(x.short, false, JSON.stringify(x));
  assert.equal((await lista()).body.items.some(i => i.sku_code === DISCO && i.warehouse_id === PRINCIPAL), false);
});

test('al aprobar, la demanda sale de la necesidad y lo que no cupo vuelve como faltante con su folio', async () => {
  const c = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente por faltar C')});
  const dc = await demandaDe(c.orderId, DISCO);
  await procesarEventos(runtime, c.orderId);
  const antes = await fila(DISCO);
  await aprobarOrden(http, S.coordinador, c.orderId);
  const fc = await faltantesDe(c.orderId, DISCO);
  const x = await fila(DISCO);
  assert.equal(n(antes.demand) - n(x.demand), dc, 'la orden aprobada ya no está en la demanda sin aprobar');
  assert.equal(n(x.shortages) - n(antes.shortages), fc, 'lo que no se reservó entra como faltante');
  assert.equal(x.folios.includes(await folioDe(c.orderId)), fc > 0, JSON.stringify({fc, folios: x.folios}));
});

test('lo aceptado como diferencia antes de aprobar ya no cuenta como necesidad', async () => {
  const o = await capturarOrden(http, S.recepcion, {variant: CARILLA, patient: paciente('Paciente por faltar D')});
  await procesarEventos(runtime, o.orderId);
  const d = await demandaDe(o.orderId, PORC);
  assert.ok(d > 0, 'la carilla pide porcelana opaca');
  const antes = await fila(PORC);
  assert.ok(antes.folios.includes(await folioDe(o.orderId)));
  const work = (await owner.query('SELECT id,work_revision::text AS r FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).rows[0];
  let r = await http.post(S.coordinador, '/api/v1/inventario/diferencias', {work_id: work.id, sku_id: await skuDe(PORC), expected_work_revision: work.r,
    cause: 'no_necesario', reason: 'No se requiere opaco (prueba material por faltar)', expected_pending: String(d)});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.calidad, `/api/v1/inventario/diferencias/${r.body.difference_id}/revision`, {result: 'confirmada', note: 'Verificado (prueba material por faltar)'});
  assert.deepEqual([r.status, r.body.status], [200, 'aceptada'], JSON.stringify(r.body));
  const x = await fila(PORC);
  assert.equal(n(antes.demand) - n(x.demand), d);
  assert.equal(x.folios.includes(await folioDe(o.orderId)), false, 'sin necesidad restante, su folio no se lista');
});

test('filtros por almacén y por texto, y sin permiso de leer Inventarios no hay lectura', async () => {
  // Bodega única (270): la semilla ya no trae otro almacén; el filtro se prueba con uno heredado sin demanda.
  const otro = await almacenHeredado('HEREDADO-MPF');
  // Vuelve a dejar el disco por faltar con una orden sin aprobar más grande que lo disponible.
  const da = await demandaDe((await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente por faltar E')})).orderId, DISCO);
  const x = await fila(DISCO);
  const qty = String(Math.ceil(Math.max(0, n(x.available) - n(x.need) + 1) / da) + 1);
  assert.match(qty, /^[1-9]\d*$/, JSON.stringify({da, x}));
  await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: qty, patient: paciente('Paciente por faltar F')});
  assert.equal((await fila(DISCO)).short, true);
  let r = await lista(S.almacen, `?warehouse_id=${PRINCIPAL}&q=zir-disco`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.items.length > 0 && r.body.items.every(i => i.warehouse_id === PRINCIPAL && `${i.sku_code} ${i.sku_name}`.toLowerCase().includes('zir-disco')), JSON.stringify(r.body.items));
  r = await lista(S.almacen, `?warehouse_id=${otro}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.items, [], 'el almacén heredado no tiene demanda: el filtro no trae lo de la Bodega');
  assert.equal(r.body.items.some(i => i.sku_code === DISCO), false, 'la demanda está en el almacén principal');
  assert.equal((await lista(S.almacen, '?warehouse_id=no-es-uuid')).status, 400);
  assert.equal((await lista(S.recepcion)).status, 403, 'Atención a clientes no lee Inventarios');
});

test('Inteligencia: la alerta material_por_faltar toma la severidad configurada y su detalle repite la lectura de Inventarios', async () => {
  assert.equal((await fila(DISCO)).short, true, 'la prueba anterior dejó el disco por faltar');
  const cfg = (await owner.query("SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.alertas'", [lab])).rows[0].payload;
  assert.equal(cfg.reglas.material_por_faltar?.activa, true, 'la semilla 096 la deja activa');
  const inv = (await lista(S.coordinador)).body.items;
  const hoy = await http.get(S.coordinador, '/api/v1/inteligencia/hoy');
  assert.equal(hoy.status, 200, JSON.stringify(hoy.body));
  const al = hoy.body.alertas.items.find(a => a.id === 'material_por_faltar');
  assert.ok(al, JSON.stringify(hoy.body.alertas));
  assert.equal(al.severidad, cfg.reglas.material_por_faltar.severidad);
  assert.equal(al.conteo, inv.length);
  const det = await http.get(S.coordinador, '/api/v1/inteligencia/alertas/material_por_faltar');
  assert.equal(det.status, 200, JSON.stringify(det.body));
  assert.deepEqual(det.body.items.map(i => `${i.sku}@${i.almacen}:${i.falta}`).sort(), inv.map(i => `${i.sku_code}@${i.warehouse_name}:${i.missing}`).sort());
  const disco = det.body.items.find(i => i.sku === DISCO);
  assert.ok(disco.folios.length > 0 && Number(disco.falta) > 0, JSON.stringify(disco));
});

// Aviso a Surtido (S3): uno abierto por artículo, con los folios; no se repite y se resuelve cuando el artículo alcanza.
const avisosDisco = async () => (await owner.query(`SELECT n.id,n.body,n.audience_permission,
  EXISTS(SELECT 1 FROM notification_resolutions s WHERE (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)) AS resuelto
  FROM notifications n WHERE n.laboratory_id=$1 AND n.kind='inventario.material_por_faltar' AND n.entity='articulo' AND n.entity_id=$2
  ORDER BY n.created_at`, [lab, await skuDe(DISCO)])).rows;

test('aviso a Surtido: uno abierto por artículo con sus folios, sin repetirse, y resuelto cuando el material alcanza', async () => {
  const x = await fila(DISCO);
  assert.equal(x.short, true, 'las pruebas anteriores dejaron el disco por faltar');
  let avisos = await avisosDisco();
  let abiertos = avisos.filter(a => !a.resuelto);
  assert.equal(abiertos.length, 1, JSON.stringify(avisos));
  assert.equal(abiertos[0].audience_permission, 'inventario.surtir');
  for (const f of x.folios) assert.ok(abiertos[0].body.includes(f), JSON.stringify({f, body: abiertos[0].body}));
  assert.ok(avisos.some(a => a.resuelto), 'la OC de la segunda prueba sacó el disco de la lista y el siguiente envío resolvió el primer aviso');
  const r = await http.get(S.almacen, '/api/v1/avisos?tipo=inventarios');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.items.some(i => i.id === abiertos[0].id), 'Almacén surte y ve el aviso');

  // Otro envío que sigue sin alcanzar no crea un segundo aviso.
  const g = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente por faltar G')});
  const dg = await demandaDe(g.orderId, DISCO);
  assert.equal((await fila(DISCO)).short, true);
  const total = avisos.length;
  avisos = await avisosDisco();
  assert.equal(avisos.length, total, 'sin aviso repetido mientras haya uno abierto');

  // Una OC que cubre lo que falta y otro envío del disco: la evaluación lo resuelve.
  const prv = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVMF2-${sufijo}`, name: `Proveedor material por faltar 2 ${sufijo} · EJEMPLO`});
  assert.equal(prv.status, 201, JSON.stringify(prv.body));
  const cantidad = String(Math.ceil(n((await fila(DISCO)).missing) + 2 * dg) + 5);
  const oc = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.body.supplier_id, warehouse_id: PRINCIPAL,
    lines: [{sku_id: await skuDe(DISCO), quantity: cantidad}]});
  assert.equal(oc.status, 201, JSON.stringify(oc.body));
  assert.equal((await avisosDisco()).filter(a => !a.resuelto).length, 1, 'crear la OC no evalúa el aviso');
  await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente por faltar H')});
  assert.equal((await fila(DISCO)).short, false);
  avisos = await avisosDisco();
  assert.equal(avisos.length, total);
  assert.ok(avisos.every(a => a.resuelto), JSON.stringify(avisos));
});
