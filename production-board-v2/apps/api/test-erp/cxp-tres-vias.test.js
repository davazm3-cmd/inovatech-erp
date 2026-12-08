import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';

// AUD-14 (b) (David, 2026-10-06; H-96 y H-102, migración 074) sobre PostgreSQL real con los comandos reales:
//  · la factura del proveedor se registra siempre y se compara con lo recibido y con la OC; lo que excede (más la tolerancia,
//    vacía de fábrica: toda diferencia cuenta) no se paga sin la autorización de otra persona, con motivo;
//  · una OC con factura vigente no se cancela.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
// Precios de EJEMPLO: 10 × 308.6425 = 3086.43 por OC.
const PRECIO = '308.6425', TOTAL_OC = '3086.43';
const C = {};
let sku;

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
// Compra real: Almacén arma la OC sin precio, Recepción («Pagos y costos») captura el precio, Administración aprueba y Almacén
// envía (y, si se pide, recibe todo).
async function comprar({recibir}) {
  const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: C.proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const id = oc.purchase_order_id;
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: PRECIO}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.revision, note: 'AUD-14 b (prueba)'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.revision}));
  if (recibir) {
    r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: r.revision,
      lines: [{line: 1, new_lot: {code: `L3V-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(300)}, quantity: '10'}]}), 201);
  }
  return {id, folio: oc.folio, revision: r.revision};
}
const detalle = async ocId => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${ocId}`));
async function facturar(oc, amount, {conRecepciones = true} = {}) {
  const det = await detalle(oc.id);
  return http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: conRecepciones ? det.receipts.map(x => x.id) : [],
    supplier_folio: `F3V-${sufijo}-${randomUUID().slice(0, 6)}`, invoice_date: await hoyMas(0), amount, expected_supplier_revision: det.supplier_revision});
}
const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`)).revision;
const pagar = async (s, invoiceId, amount, monto = amount) => http.post(s, '/api/v1/finanzas/cxp/pagos', {supplier_id: C.proveedor, amount: monto, method: 'efectivo',
  paid_on: await hoyMas(0), expected_supplier_revision: await revProveedor(), applications: invoiceId ? [{invoice_id: invoiceId, amount}] : []});
const autorizar = async (s, invoiceId, reason = `Flete acordado con el proveedor ${sufijo} (prueba)`) => http.post(s,
  `/api/v1/finanzas/cxp/facturas/${invoiceId}/autorizacion-excedente`, {reason, expected_supplier_revision: await revProveedor()});
const factura = async (s, id) => ok(await http.get(s, `/api/v1/finanzas/cxp/facturas?supplier_id=${C.proveedor}&estado=todas`)).items.find(f => f.id === id);
const pagos = async () => (await uno('SELECT count(*)::int AS n FROM supplier_payments WHERE laboratory_id=$1 AND supplier_id=$2', [lab, C.proveedor])).n;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'recepcion', 'finanzas', 'lectura']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  S.otraCxp = await usuarioCon('Otra persona de cuentas por pagar', ['finanzas.leer', 'finanzas.cxp']);
  C.proveedor = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRV3V-${sufijo}`, name: `Proveedor tres vías ${sufijo} · EJEMPLO`}), 201).supplier_id;
  sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await owner.end();});

test('AUD-14 (b): la factura de una OC sin recepciones y mayor que la OC se registra con su comparación; sin tolerancia, todo el importe excede y no se paga', async () => {
  const oc = await comprar({recibir: false});
  const f = ok(await facturar(oc, '9999.00', {conRecepciones: false}), 201);
  assert.deepEqual([f.order_total, f.received_value, f.invoiced_before, f.tolerance_pct, f.excess, f.requires_authorization],
    [TOTAL_OC, null, '0.00', null, '9999.00', true], 'sin recepción, todo el importe excede lo recibido');
  const fila = await uno('SELECT order_total::text,received_value::text,invoiced_before::text,tolerance_pct,excess::text FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2',
    [lab, f.invoice_id]);
  assert.deepEqual(fila, {order_total: TOTAL_OC, received_value: '0.00', invoiced_before: '0.00', tolerance_pct: null, excess: '9999.00'});
  const antes = await pagos();
  let r = await pagar(S.finanzas, f.invoice_id, '100.00');
  assert.deepEqual([r.status, r.body.code], [409, 'EXCEDENTE_SIN_AUTORIZACION'], JSON.stringify(r.body));
  assert.equal(await pagos(), antes, 'nada se escribe');
  // Aplicar un anticipo después tampoco lo paga.
  const anticipo = ok(await pagar(S.finanzas, null, '50.00', '50.00'), 201);
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${anticipo.payment_id}/aplicacion`, {expected_supplier_revision: await revProveedor(),
    applications: [{invoice_id: f.invoice_id, amount: '50.00'}]});
  assert.deepEqual([r.status, r.body.code], [409, 'EXCEDENTE_SIN_AUTORIZACION']);
  // La vista de Finanzas la marca por autorizar y dice lo que se paga sin autorización.
  const v = await factura(S.finanzas, f.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess, v.pagable, v.registrada_por_mi, v.excess_authorized], [true, '9999.00', '0.00', true, false]);
  C.sinRecepcion = f.invoice_id;
  C.ocSinRecepcion = oc;
});

test('AUD-14 (b): el excedente lo autoriza otra persona con cuentas por pagar y motivo; quien registró la factura, no; después se paga completa', async () => {
  const id = C.sinRecepcion;
  let r = await autorizar(S.finanzas, id);
  assert.deepEqual([r.status, r.body.code], [409, 'AUTORIZA_OTRA_PERSONA'], JSON.stringify(r.body));
  assert.equal((await autorizar(S.otraCxp, id, ' ')).status, 400, 'sin motivo');
  assert.equal((await autorizar(S.lectura, id)).status, 403, 'quien solo lee Finanzas no autoriza');
  // La base repite la regla: quien registró la factura no la autoriza aunque se salte el comando.
  const reg = await uno('SELECT created_by,operation_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, id]);
  await assert.rejects(owner.query('INSERT INTO supplier_invoice_excess_authorizations(laboratory_id,invoice_id,reason,authorized_by,operation_id) VALUES($1,$2,$3,$4,$5)',
    [lab, id, 'x', reg.created_by, reg.operation_id]), /AUTORIZA_OTRA_PERSONA/);
  const motivo = `El proveedor incluyó el flete pactado ${sufijo} (prueba)`;
  r = ok(await autorizar(S.otraCxp, id, motivo));
  assert.equal(r.excess, '9999.00');
  r = await autorizar(S.otraCxp, id);
  assert.deepEqual([r.status, r.body.code], [409, 'YA_AUTORIZADA']);
  const v = await factura(S.finanzas, id);
  assert.deepEqual([v.requiere_autorizacion, v.excess_authorized, v.excess_reason, v.pagable], [false, true, motivo, '9999.00']);
  const bitacora = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='excedente_factura_autorizado'`, [lab, id]);
  assert.equal(bitacora.data.reason, motivo);
  // AUD-40 / AUD-03: la bitácora no guarda lo que sale de los precios de compra (total de la OC, lo recibido, lo facturado antes ni
  // el excedente): Dirección (auditoria.leer y finanzas.leer, sin cuentas por pagar ni costos) la lee y en CxP no los ve.
  const registro = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='factura_proveedor_registrada'`, [lab, id]);
  assert.deepEqual([registro.data.requires_authorization, registro.data.tolerance_pct], [true, null]);
  const vistaDireccion = ok(await http.get(S.lectura, `/api/v1/configuracion/auditoria?entidad_id=${id}`)).items;
  assert.deepEqual(vistaDireccion.map(e => e.action).sort(), ['excedente_factura_autorizado', 'factura_proveedor_registrada']);
  for (const e of vistaDireccion) {
    for (const k of ['order_total', 'received_value', 'invoiced_before', 'excess']) assert.equal(k in e.data, false, `${e.action} no lleva ${k}`);
  }
  ok(await pagar(S.finanzas, id, '9999.00'), 201);
  assert.equal((await factura(S.finanzas, id)).balance, '0.00');
});

test('AUD-14 (b): con recepción, lo que cuadra se paga sin autorización; lo que excede lo recibido solo hasta el importe recibido; una sin excedente no se autoriza', async () => {
  const oc = await comprar({recibir: true});
  const cuadra = ok(await facturar(oc, TOTAL_OC), 201);
  assert.deepEqual([cuadra.received_value, cuadra.excess, cuadra.requires_authorization], [TOTAL_OC, '0.00', false]);
  let r = await autorizar(S.otraCxp, cuadra.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'SIN_EXCEDENTE']);
  ok(await pagar(S.finanzas, cuadra.invoice_id, TOTAL_OC), 201);
  // Otra OC: factura 3100.00 contra 3086.43 recibido → excede 13.57; se pagan hasta 3086.43.
  const oc2 = await comprar({recibir: true});
  const f = ok(await facturar(oc2, '3100.00'), 201);
  assert.deepEqual([f.excess, f.requires_authorization], ['13.57', true]);
  ok(await pagar(S.finanzas, f.invoice_id, TOTAL_OC), 201);
  r = await pagar(S.finanzas, f.invoice_id, '0.01');
  assert.deepEqual([r.status, r.body.code], [409, 'EXCEDENTE_SIN_AUTORIZACION']);
  assert.match(r.body.message ?? r.body.detail ?? JSON.stringify(r.body), /13\.57/);
  // La segunda factura de una OC ya facturada excede la OC en todo su importe.
  const segunda = ok(await facturar(oc2, '10.00', {conRecepciones: false}), 201);
  assert.deepEqual([segunda.invoiced_before, segunda.excess], ['3100.00', '10.00']);
  // DEC-5 / AUD-40: quien solo lee Finanzas ve que pide autorización, sin el excedente ni lo pagable (salen de precios de compra).
  const vista = await factura(S.lectura, f.invoice_id);
  assert.deepEqual([vista.requiere_autorizacion, vista.excess, vista.pagable, vista.order_total], [true, null, null, null]);
});

test('AUD-14 (b): la tolerancia del laboratorio (%) se descuenta del excedente; vacía de fábrica, toda diferencia cuenta', async () => {
  const actual = await uno("SELECT s.revision,v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='finanzas.cxp'", [lab]);
  assert.equal(actual.payload.tolerancia_factura_pct, undefined, 'la semilla no trae tolerancia');
  // Versión con tolerancia del 1 % (como la guardaría Configuración una vez que el ámbito la admita; ver notas de la entrega).
  const fijar = async payload => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const cur = (await c.query("SELECT revision FROM settings_current WHERE laboratory_id=$1 AND scope='finanzas.cxp' FOR UPDATE", [lab])).rows[0].revision;
      const op = (await c.query("SELECT operation_id,actor_id FROM settings_versions WHERE laboratory_id=$1 AND scope='finanzas.cxp' AND revision=$2", [lab, cur])).rows[0];
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, 'finanzas.cxp', Number(cur) + 1, payload, op.actor_id, op.operation_id, `Tolerancia de prueba ${sufijo}`]);
      await c.query("UPDATE settings_current SET revision=$2 WHERE laboratory_id=$1 AND scope='finanzas.cxp'", [lab, Number(cur) + 1]);
      await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  };
  await fijar({...actual.payload, tolerancia_factura_pct: 1});
  try {
    const oc = await comprar({recibir: true});
    const dentro = ok(await facturar(oc, '3100.00'), 201);
    assert.deepEqual([dentro.tolerance_pct, dentro.excess, dentro.requires_authorization], ['1', '0.00', false], '3100.00 ≤ 3086.43 × 1.01');
    const oc2 = await comprar({recibir: true});
    const fuera = ok(await facturar(oc2, '3200.00'), 201);
    assert.equal(fuera.excess, '82.71', '3200.00 − 3086.43 × 1.01 = 82.71');
  } finally {await fijar(actual.payload);}
});

test('H-102 (AUD-14 b): una OC con factura vigente no se cancela; anulada la factura, sí', async () => {
  const oc = await comprar({recibir: false});
  const f = ok(await facturar(oc, '100.00', {conRecepciones: false}), 201);
  let r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/cancelacion`, {expected_revision: oc.revision, reason: 'Ya no se necesita (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'OC_CON_FACTURA'], JSON.stringify(r.body));
  assert.equal((await uno('SELECT status FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [lab, oc.id])).status, 'enviada');
  // La base repite la regla.
  await assert.rejects(owner.query(`UPDATE inventory_purchase_orders SET status='cancelada',cancelled_by=$3,cancelled_at=clock_timestamp(),cancel_reason='x',revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [lab, oc.id, (await uno('SELECT created_by FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [lab, oc.id])).created_by]),
  /OC_CON_FACTURA/);
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/anulacion`, {reason: 'Factura de una OC que se cancela (prueba)', expected_supplier_revision: await revProveedor()}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/cancelacion`, {expected_revision: oc.revision, reason: 'Ya no se necesita (prueba)'}));
  assert.equal(r.status, 'cancelada');
  // Y una OC cancelada ya no se factura.
  r = await facturar(oc, '100.00', {conRecepciones: false});
  assert.deepEqual([r.status, r.body.code], [409, 'OC_NO_FACTURABLE']);
});
