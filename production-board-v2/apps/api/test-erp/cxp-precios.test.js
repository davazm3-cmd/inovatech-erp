import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {proyectarBitacora} from '../src/modulos/configuracion.js';

// AUD-40 (David, 2026-10-07; R18) sobre PostgreSQL real con los comandos reales: quien tiene el permiso de cuentas por pagar ve
// el precio de lo que paga, en Finanzas › Compras y CxP y en la bitácora (otra excepción acotada de DEC-5, como AUD-21). También
// quien tiene el permiso de costos. Quien solo lee Finanzas (Dirección de fábrica) recibe vacíos los precios de compra y lo que se
// calcula con ellos; las facturas, los pagos y los saldos del proveedor los sigue viendo. Los costos de lotes, la valuación y el
// kardex siguen solo con el permiso de costos.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
// Precio de EJEMPLO que no aparece en otra parte: 10 × 308.6425 = 3086.43 recibido; la factura es de 3100.00.
const PRECIO = '308.6425', VALOR = '3086.43', FACTURA = '3100.00';
const C = {};

async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}
const hoyMas = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'recepcion', 'finanzas', 'lectura']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  S.lectorCostos = await usuarioCon('Lee Finanzas con costos', ['finanzas.leer', 'inventario.costos']);
  S.cxpBitacora = await usuarioCon('Cuentas por pagar y bitácora', ['finanzas.cxp', 'auditoria.leer']);
  // Compra real: Almacén arma la OC sin precio, «Pagos y costos» (Recepción) lo captura, Administración la aprueba y Almacén la
  // envía y la recibe; Finanzas registra la factura del proveedor contra la recepción. Otra OC queda enviada sin recibir.
  const prv = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRV40-${sufijo}`, name: `Proveedor AUD-40 ${sufijo} · EJEMPLO`}), 201);
  C.proveedor = prv.supplier_id;
  const sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
  const comprar = async (recibir) => {
    const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: C.proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
    const id = oc.purchase_order_id;
    let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: PRECIO}]}));
    r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.revision, note: 'AUD-40 (prueba)'}));
    r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.revision}));
    if (recibir) {
      r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: r.revision,
        lines: [{line: 1, new_lot: {code: `L40-${sufijo}`, expires_at: await hoyMas(300)}, quantity: '10'}]}), 201);
      C.lote = r.lines[0].lot_id;
    }
    return {id, folio: oc.folio};
  };
  C.oc = await comprar(true);
  C.enviada = await comprar(false);
  const det = ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${C.oc.id}`));
  const f = ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: C.oc.id, receipt_ids: det.receipts.map(x => x.id),
    supplier_folio: `F40-${sufijo}`, invoice_date: await hoyMas(0), amount: FACTURA, expected_supplier_revision: det.supplier_revision}), 201);
  C.factura = f.invoice_id;
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await owner.end();});

const sinPrecios = (who, body) => {
  const t = JSON.stringify(body);
  assert.ok(!t.includes(PRECIO) && !t.includes(VALOR), `${who}: la respuesta trae un precio de compra: ${t.slice(0, 400)}`);
};

test('AUD-40: quien tiene el permiso de cuentas por pagar (Finanzas) ve los precios de compra en Finanzas › Compras y CxP; también quien lee Finanzas con el permiso de costos', async () => {
  for (const who of ['finanzas', 'lectorCostos']) {
    const s = S[who];
    const compras = ok(await http.get(s, `/api/v1/finanzas/cxp/compras?supplier_id=${C.proveedor}`));
    assert.equal(compras.precios_visibles, true, who);
    const fila = compras.items.find(o => o.id === C.oc.id);
    assert.deepEqual([fila.ordered_value, fila.received_value, fila.invoiced_amount], [VALOR, VALOR, FACTURA], who);
    const det = ok(await http.get(s, `/api/v1/finanzas/cxp/compras/${C.oc.id}`));
    assert.deepEqual([det.precios_visibles, det.lines[0].unit_cost, det.lines[0].amount, det.receipts[0].value, det.receipts[0].lines[0].unit_cost],
      [true, PRECIO, VALOR, VALOR, PRECIO], who);
    const fac = ok(await http.get(s, `/api/v1/finanzas/cxp/facturas?supplier_id=${C.proveedor}`));
    assert.equal(fac.precios_visibles, true);
    const f = fac.items.find(x => x.id === C.factura);
    assert.deepEqual([f.amount, f.balance, f.received_value, f.difference, f.conciliacion], [FACTURA, FACTURA, VALOR, '13.57', 'diferencia'], who);
    const res = ok(await http.get(s, '/api/v1/finanzas/cxp/resumen'));
    assert.ok([res.comprometido, res.recibido_sin_factura].every(x => /^\d+\.\d{2}$/.test(x)) && Number.isInteger(res.por_conciliar), JSON.stringify(res));
  }
});

test('AUD-40: quien solo lee Finanzas (Dirección) recibe vacíos los precios de compra y lo que sale de ellos, en listas, detalle, facturas y resumen; las facturas, pagos y saldos los sigue viendo', async () => {
  const caps = new Set((await http.get(S.lectura, '/api/v1/session')).body.lab_capabilities);
  assert.ok(caps.has('finanzas.leer') && !caps.has('finanzas.cxp') && !caps.has('inventario.costos'), 'Dirección de fábrica');
  const compras = ok(await http.get(S.lectura, `/api/v1/finanzas/cxp/compras?supplier_id=${C.proveedor}`));
  assert.equal(compras.precios_visibles, false);
  assert.deepEqual(compras.items.map(o => [o.id, o.ordered_value, o.received_value]).sort(), [[C.oc.id, null, null], [C.enviada.id, null, null]].sort());
  assert.equal(compras.items.find(o => o.id === C.oc.id).invoiced_amount, FACTURA, 'lo facturado es el importe de la factura del proveedor');
  sinPrecios('compras', compras);
  const det = ok(await http.get(S.lectura, `/api/v1/finanzas/cxp/compras/${C.oc.id}`));
  assert.equal(det.precios_visibles, false);
  assert.deepEqual(det.lines.map(l => [l.quantity, l.unit_cost, l.amount]), [['10.0000', null, null]]);
  assert.deepEqual(det.receipts.map(r => [r.value, r.lines.map(l => [l.quantity, l.unit_cost])]), [[null, [['10.0000', null]]]]);
  assert.deepEqual(det.invoices.map(i => [i.amount, i.balance]), [[FACTURA, FACTURA]]);
  sinPrecios('detalle', det);
  const fac = ok(await http.get(S.lectura, `/api/v1/finanzas/cxp/facturas?estado=todas`));
  assert.equal(fac.precios_visibles, false);
  assert.ok(fac.items.length > 0 && fac.items.every(f => f.received_value === null && f.difference === null && f.conciliacion === null), 'ninguna factura dice lo recibido');
  const f = fac.items.find(x => x.id === C.factura);
  assert.deepEqual([f.amount, f.balance, f.receipts, f.estado], [FACTURA, FACTURA, 1, 'abierta']);
  sinPrecios('facturas', fac);
  const res = ok(await http.get(S.lectura, '/api/v1/finanzas/cxp/resumen'));
  assert.deepEqual([res.comprometido, res.recibido_sin_factura, res.por_conciliar], [null, null, null]);
  assert.ok(/^\d+\.\d{2}$/.test(res.saldo) && Number.isInteger(res.facturas_abiertas) && Number.isInteger(res.oc_abiertas), JSON.stringify(res));
  // Cuentas del proveedor, pagos y antigüedad: importes de CxP, sin precios de compra.
  for (const url of [`/api/v1/finanzas/cxp/proveedores/${C.proveedor}`, '/api/v1/finanzas/cxp/proveedores', '/api/v1/finanzas/cxp/pagos']) {
    sinPrecios(url, ok(await http.get(S.lectura, url)));
  }
  assert.equal(ok(await http.get(S.lectura, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`)).saldo, FACTURA);
});

test('AUD-40: el permiso de cuentas por pagar no abre los costos de lotes, la valuación, el kardex ni Compras de Inventarios', async () => {
  const caps = new Set((await http.get(S.finanzas, '/api/v1/session')).body.lab_capabilities);
  assert.ok(caps.has('finanzas.cxp') && caps.has('inventario.leer') && !caps.has('inventario.costos'));
  const lote = ok(await http.get(S.finanzas, `/api/v1/inventario/lotes/${C.lote}`));
  assert.deepEqual([lote.costs.visible, lote.value], [false, null]);
  assert.ok(lote.origins.length > 0 && lote.origins.every(o => !('purchase_unit_cost' in o)), JSON.stringify(lote.origins));
  assert.ok(lote.kardex.every(m => !('unit_cost' in m) && !('value' in m)));
  sinPrecios('lote', lote);
  for (const url of ['/api/v1/inventario/valor', '/api/v1/inventario/costos/procedencia', '/api/v1/finanzas/inventario/valuacion', '/api/v1/inventario/compras/ordenes']) {
    assert.equal((await http.get(S.finanzas, url)).status, 403, url);
  }
  const kardex = ok(await http.get(S.finanzas, `/api/v1/inventario/kardex?lot_id=${C.lote}`));
  assert.ok(kardex.items.length > 0 && kardex.items.every(m => !('unit_cost' in m)));
});

test('AUD-40 en la bitácora: los precios de compra (cotización y OC) los ve también quien tiene el permiso de cuentas por pagar; quien solo lee Finanzas, no; la referencia de un artículo sigue solo con el permiso de costos', async () => {
  // Una cotización con su precio (la registra «Pagos y costos»).
  const sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
  const sol = ok(await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: sku, warehouse_id: ALMACEN_PRINCIPAL, quantity: '2', reason: `AUD-40 ${sufijo}`}), 201);
  ok(await http.post(S.recepcion, `/api/v1/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: '1', supplier_id: C.proveedor, unit_cost: PRECIO}), 201);
  const entradas = async (who, id) => {
    const r = await http.get(who, `/api/v1/configuracion/auditoria?entidad_id=${id}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.items;
  };
  // Con el permiso de cuentas por pagar (Administración de fábrica, o solo cxp y la bitácora): el precio de la OC y de la cotización.
  for (const who of [S.admin, S.cxpBitacora]) {
    const oc = (await entradas(who, C.oc.id)).find(e => e.action === 'orden_compra_precios_capturados');
    assert.deepEqual([oc.data.lines, oc.data.importes_ocultos], [[{line: '1', unit_cost: PRECIO}], undefined], JSON.stringify(oc.data));
    const cot = (await entradas(who, sol.request_id)).find(e => e.action === 'cotizacion_registrada');
    assert.deepEqual([cot.data.unit_cost, cot.data.importes_ocultos], [PRECIO, undefined]);
  }
  // Quien solo lee Finanzas (Dirección, con auditoria.leer): quién, qué y cuándo, sin el precio.
  const oc = (await entradas(S.lectura, C.oc.id)).find(e => e.action === 'orden_compra_precios_capturados');
  assert.deepEqual(oc.data.lines, [{line: '1'}]);
  assert.equal(oc.data.importes_ocultos, 'unit_cost: requiere «Pagos y costos» o el permiso de cuentas por pagar');
  const cot = (await entradas(S.lectura, sol.request_id)).find(e => e.action === 'cotizacion_registrada');
  assert.ok(!('unit_cost' in cot.data) && cot.actor_id === S.recepcion.user, JSON.stringify(cot));
  // La proyección: los precios de compra con costos o con cuentas por pagar; la referencia y los costos de lotes, solo con costos.
  const lector = permisos => ({grants: permisos.map(permission => ({permission, scope: 'laboratorio', dentist_id: null}))});
  const ver = (permisos, entrada) => proyectarBitacora(entrada, lector(permisos)).data;
  const precio = {module: 'inventarios', entity: 'orden_compra', action: 'orden_compra_precios_capturados', data: {folio: 'OC-1', lines: [{line: '1', unit_cost: '9.5'}]}};
  assert.deepEqual(ver(['auditoria.leer', 'finanzas.cxp'], precio), precio.data);
  assert.deepEqual(ver(['auditoria.leer', 'inventario.costos'], precio), precio.data);
  assert.deepEqual(ver(['auditoria.leer', 'finanzas.leer', 'inventario.aprobar_compras'], precio),
    {folio: 'OC-1', lines: [{line: '1'}], importes_ocultos: 'unit_cost: requiere «Pagos y costos» o el permiso de cuentas por pagar'});
  const referencia = {module: 'inventarios', entity: 'articulo', action: 'costo_referencia_fijado', data: {code: 'A-1', reference_cost_before: null, reference_cost: '4'}};
  assert.deepEqual(ver(['auditoria.leer', 'finanzas.cxp'], referencia), {code: 'A-1', importes_ocultos: 'reference_cost, reference_cost_before: requiere «Pagos y costos»'});
  assert.deepEqual(ver(['inventario.costos'], referencia), referencia.data);
  const lote = {module: 'inventarios', entity: 'carga_inicial', action: 'carga_inicial', data: {folio: 'CI-1', unit_cost: '3'}};
  assert.deepEqual(ver(['auditoria.leer', 'finanzas.cxp'], lote), {folio: 'CI-1', importes_ocultos: 'unit_cost: requiere «Pagos y costos»'});
});
