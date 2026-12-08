import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {operacion} from '../src/semillas/_util.js';

// AUD-117 (decisión de David del 2026-10-08; AUD-110, H-96; migración 078) sobre PostgreSQL real con los comandos reales: «se confirma
// "Amparar recepciones" (quien concilia elige) y la tolerancia guardada al registrar; el excedente se recalcula con lo vigente
// (recepciones y facturas vigentes) y puede subir o bajar; si sube por encima de lo autorizado, lo nuevo vuelve a pedir
// autorización». Se recalcula al amparar recepciones (cxp-excedente-recalculo.test.js), al anular otra factura de la misma OC y al
// corregir una recepción que ampara (Inventarios). Compras y precios de EJEMPLO, de un proveedor propio de esta prueba.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
// Precios de EJEMPLO: 10 × 211.37 = 2113.70 por OC; 4 = 845.48; 6 = 1268.22; 1 = 211.37.
const PRECIO = '211.37', TOTAL_OC = '2113.70';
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
async function comprar() {
  const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: C.proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const id = oc.purchase_order_id;
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: PRECIO}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.revision, note: 'AUD-117 (prueba)'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.revision}));
  return {id, revision: r.revision};
}
// Recepción real (Almacén); devuelve el id de la recepción y el movimiento de su línea.
async function recibir(oc, cantidad) {
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: oc.revision,
    lines: [{line: 1, new_lot: {code: `LAV-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(300)}, quantity: cantidad}]}), 201);
  oc.revision = r.revision;
  return uno(`SELECT rl.receipt_id,rl.movement_id FROM inventory_purchase_receipt_lines rl JOIN inventory_purchase_receipts pr ON (pr.laboratory_id,pr.id)=(rl.laboratory_id,rl.receipt_id)
    WHERE rl.laboratory_id=$1 AND rl.purchase_order_id=$2 ORDER BY pr.created_at DESC LIMIT 1`, [lab, oc.id]);
}
const detalle = async ocId => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${ocId}`));
const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`)).revision;
async function facturar(oc, amount, receiptIds) {
  const det = await detalle(oc.id);
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: receiptIds, supplier_folio: `FAV-${sufijo}-${randomUUID().slice(0, 6)}`,
    invoice_date: await hoyMas(0), amount, expected_supplier_revision: det.supplier_revision}), 201);
}
const anular = async (invoiceId, reason = `Prueba AUD-117 ${sufijo}`) => http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${invoiceId}/anulacion`,
  {reason, expected_supplier_revision: await revProveedor()});
const pagar = async (invoiceId, amount) => http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {supplier_id: C.proveedor, amount, method: 'efectivo',
  paid_on: await hoyMas(0), expected_supplier_revision: await revProveedor(), applications: [{invoice_id: invoiceId, amount}]});
const autorizar = async (who, invoiceId, reason = `Flete acordado ${sufijo} (prueba)`) => http.post(who,
  `/api/v1/finanzas/cxp/facturas/${invoiceId}/autorizacion-excedente`, {reason, expected_supplier_revision: await revProveedor()});
const factura = async (id, who = S.finanzas) => ok(await http.get(who, `/api/v1/finanzas/cxp/facturas?supplier_id=${C.proveedor}&estado=todas`)).items.find(f => f.id === id);
const fila = async id => uno('SELECT received_value::text,invoiced_before::text,excess::text FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, id]);
const corregir = async (movementId, quantity) => http.post(S.almacen, `/api/v1/inventario/movimientos/${movementId}/correccion`,
  {quantity, reason: `Se capturó de más (prueba AUD-117 ${sufijo}) · SINTÉTICO`});
const bitacora = async (id, action = 'excedente_factura_recalculado') => (await owner.query(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2
  AND action=$3 ORDER BY occurred_at`, [lab, id, action])).rows;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'recepcion', 'finanzas', 'lectura']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  S.otraCxp = await usuarioCon('Otra persona de cuentas por pagar AUD-117', ['finanzas.leer', 'finanzas.cxp']);
  C.proveedor = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVAV-${sufijo}`, name: `Proveedor vigente ${sufijo} · EJEMPLO`}), 201).supplier_id;
  sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await owner.end();});

test('AUD-117: corregir una recepción que ampara una factura recalcula su excedente, que sube y vuelve a pedir autorización; la bitácora lo anota sin importes', async () => {
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
  assert.deepEqual([f.received_value, f.excess, f.requires_authorization], [TOTAL_OC, '0.00', false], 'cuadra con lo recibido');
  const revAntes = await revProveedor();
  // Inventarios corrige 4 de las 10 recibidas: lo recibido que ampara baja a 1268.22 y el excedente sube a 845.48.
  const c = ok(await corregir(rec.movement_id, '4'), 201);
  assert.equal(c.purchase_order.invoice, f.folio);
  assert.deepEqual(await fila(f.invoice_id), {received_value: '1268.22', invoiced_before: '0.00', excess: '845.48'});
  assert.notEqual(await revProveedor(), revAntes, 'la cuenta del proveedor cambió de revisión (quien la tenía abierta vuelve a consultar)');
  const v = await factura(f.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess, v.excess_pending, v.pagable], [true, '845.48', '845.48', '1268.22']);
  const [b] = await bitacora(f.invoice_id);
  assert.equal(b.actor_id, S.almacen.user);
  assert.deepEqual([b.data.requires_authorization_before, b.data.requires_authorization, b.data.sube], [false, true, true]);
  assert.match(b.data.motivo, /corrección de recepción COR-/);
  for (const k of ['excess', 'received_value', 'amount']) assert.equal(k in b.data, false, `sin ${k}`);
  // El aviso a Finanzas lo dice, sin importes.
  const aviso = await uno("SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.recepcion_corregida' AND entity_id=$2 ORDER BY created_at DESC LIMIT 1", [lab, oc.id]);
  assert.match(aviso.body, /excedente se recalculó con lo recibido vigente y ahora pide autorización/);
  assert.ok(!aviso.body.includes('845.48'));
  // Sin autorización se paga solo hasta lo que no excede.
  let r = await pagar(f.invoice_id, TOTAL_OC);
  assert.deepEqual([r.status, r.body.code], [409, 'EXCEDENTE_SIN_AUTORIZACION']);
  ok(await pagar(f.invoice_id, '1268.22'), 201);
  // Quien solo lee Finanzas ve que pide autorización, sin importes.
  const d = await factura(f.invoice_id, S.lectura);
  assert.deepEqual([d.requiere_autorizacion, d.excess, d.excess_pending, d.excess_authorized_amount], [true, null, null, null]);
});

// Revisión de aud11/avisoscxp: una factura anterior a la 074 (sin comparación guardada, como la de la semilla) no se recalcula; el
// aviso a Finanzas no dice que su excedente se recalculó.
test('AUD-117: corregir una recepción que ampara una factura sin comparación guardada (anterior a la 074) no la recalcula y el aviso dice que no cambia', async () => {
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  // Como la registraba el sistema antes de la 074 (la semilla lo hace igual): sin total de la OC, tolerancia ni excedente.
  const op = await operacion(owner, config, {actor: S.finanzas.user, command: 'registrarFacturaProveedor'});
  const id = randomUUID();
  await owner.query(`INSERT INTO supplier_invoices(laboratory_id,id,supplier_id,purchase_order_id,supplier_folio,invoice_date,credit_days,due_date,amount,notes,created_by,operation_id)
    VALUES($1,$2,$3,$4,$5,$6::date,30,$6::date+30,$7,$8,$9,$10)`, [lab, id, C.proveedor, oc.id, `FAV0-${sufijo}`, await hoyMas(0), TOTAL_OC,
    'Factura anterior a la 074 (prueba) · SINTÉTICO', S.finanzas.user, op]);
  await owner.query('INSERT INTO supplier_invoice_receipts(laboratory_id,invoice_id,purchase_order_id,receipt_id) VALUES($1,$2,$3,$4)', [lab, id, oc.id, rec.receipt_id]);
  const antes = await fila(id);
  assert.equal(antes.excess, null);
  const c = ok(await corregir(rec.movement_id, '2'), 201);
  const {folio} = await uno('SELECT folio FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, id]);
  assert.equal(c.purchase_order.invoice, folio);
  assert.deepEqual(await fila(id), antes, 'sin comparación guardada no hay excedente que recalcular');
  assert.deepEqual(await bitacora(id), []);
  const aviso = await uno("SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.recepcion_corregida' AND entity_id=$2 ORDER BY created_at DESC LIMIT 1", [lab, oc.id]);
  assert.match(aviso.body, new RegExp(`La factura ${folio} no cambia: revisa su conciliación`));
  assert.doesNotMatch(aviso.body, /recalcul/);
});

test('AUD-117: si el excedente sube por encima de lo autorizado, lo nuevo vuelve a pedir autorización (otra autorización); lo ya autorizado se sigue pagando', async () => {
  const oc = await comprar();
  const r6 = await recibir(oc, '6');
  // Factura por toda la OC amparando 6: excede lo recibido en 845.48; otra persona lo autoriza.
  const f = await facturar(oc, TOTAL_OC, [r6.receipt_id]);
  assert.equal(f.excess, '845.48');
  ok(await autorizar(S.otraCxp, f.invoice_id));
  let v = await factura(f.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess_authorized, v.excess_authorized_amount, v.excess_pending, v.pagable], [false, true, '845.48', '0.00', TOTAL_OC]);
  // Ya autorizado: no se autoriza dos veces el mismo excedente (tampoco en la base).
  let r = await autorizar(S.otraCxp, f.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'YA_AUTORIZADA']);
  const reg = await uno('SELECT operation_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  await assert.rejects(owner.query('INSERT INTO supplier_invoice_excess_authorizations(laboratory_id,invoice_id,reason,authorized_by,operation_id) VALUES($1,$2,$3,$4,$5)',
    [lab, f.invoice_id, 'x', S.otraCxp.user, reg.operation_id]), /YA_AUTORIZADA/);
  // Inventarios corrige 1 de las 6: lo recibido baja a 1056.85 y el excedente sube a 1056.85, 211.37 por encima de lo autorizado.
  ok(await corregir(r6.movement_id, '1'), 201);
  v = await factura(f.invoice_id);
  assert.deepEqual([v.excess, v.excess_authorized_amount, v.excess_pending, v.requiere_autorizacion, v.pagable], ['1056.85', '845.48', '211.37', true, '1902.33'],
    'lo autorizado se sigue pagando; lo nuevo (211.37) no');
  r = await pagar(f.invoice_id, TOTAL_OC);
  assert.deepEqual([r.status, r.body.code], [409, 'EXCEDENTE_SIN_AUTORIZACION']);
  assert.match(r.body.message, /211\.37 sin autorizar/);
  // Quien registró la factura no autoriza lo nuevo (la regla sigue encendida); otra persona sí, y la bitácora lo dice.
  r = await autorizar(S.finanzas, f.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'AUTORIZA_OTRA_PERSONA']);
  ok(await autorizar(S.otraCxp, f.invoice_id, `El proveedor justificó el cobro ${sufijo} (prueba)`));
  const auts = (await owner.query('SELECT authorized_excess::text AS e FROM supplier_invoice_excess_authorizations WHERE laboratory_id=$1 AND invoice_id=$2 ORDER BY authorized_excess',
    [lab, f.invoice_id])).rows.map(x => x.e);
  assert.deepEqual(auts, ['845.48', '1056.85'], 'cada autorización cubre el excedente que tenía la factura al autorizarse (lo fija la base)');
  const [ultima] = (await bitacora(f.invoice_id, 'excedente_factura_autorizado')).slice(-1);
  assert.equal(ultima.data.autoriza_lo_nuevo, true);
  v = await factura(f.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess_pending, v.pagable], [false, '0.00', TOTAL_OC]);
  ok(await pagar(f.invoice_id, TOTAL_OC), 201);
});

test('AUD-117: anular otra factura de la misma OC recalcula el excedente de las registradas después (baja); las anteriores y las de otra OC no cambian', async () => {
  const oc = await comprar();
  const r4 = await recibir(oc, '4');
  const r6 = await recibir(oc, '6');
  // A: toda la OC amparando 4 (excede lo recibido en 1268.22). B: 1268.22 amparando 6: lo recibido cuadra, pero con A la OC se
  // pasa en 1268.22 → B excede por lo facturado antes. C: 10.00 sin recepción, registrada al final.
  const A = await facturar(oc, TOTAL_OC, [r4.receipt_id]);
  const B = await facturar(oc, '1268.22', [r6.receipt_id]);
  const Cf = await facturar(oc, '10.00', []);
  assert.deepEqual([A.excess, B.invoiced_before, B.excess, Cf.excess], ['1268.22', TOTAL_OC, '1268.22', '10.00']);
  // Otra OC del mismo proveedor, con su factura: no se toca.
  const otra = await comprar();
  const ro = await recibir(otra, '1');
  const O = await facturar(otra, '300.00', [ro.receipt_id]);
  const filaO = await fila(O.invoice_id);
  // Anular C (registrada después de A y B): A y B no cambian.
  const filaA = await fila(A.invoice_id), filaB = await fila(B.invoice_id);
  ok(await anular(Cf.invoice_id));
  assert.deepEqual([await fila(A.invoice_id), await fila(B.invoice_id)], [filaA, filaB], 'las anteriores no cuentan las posteriores');
  assert.deepEqual(await bitacora(B.invoice_id), []);
  // Anular A: B ya no cuenta A en lo facturado antes; su excedente baja a 0 y deja de pedir autorización.
  ok(await anular(A.invoice_id));
  assert.deepEqual(await fila(B.invoice_id), {received_value: '1268.22', invoiced_before: '0.00', excess: '0.00'});
  const [b] = await bitacora(B.invoice_id);
  assert.equal(b.actor_id, S.finanzas.user);
  assert.deepEqual([b.data.requires_authorization_before, b.data.requires_authorization, b.data.sube], [true, false, false]);
  assert.match(b.data.motivo, new RegExp(`anulación de ${A.folio}`));
  assert.deepEqual(await fila(O.invoice_id), filaO, 'la factura de otra OC no cambia');
  assert.equal((await factura(B.invoice_id)).requiere_autorizacion, false);
  ok(await pagar(B.invoice_id, '1268.22'), 201);
});

test('AUD-117: la base fija el excedente que cubre una autorización (no lo elige quien la registra) y no autoriza lo que ya está cubierto', async () => {
  const oc = await comprar();
  const f = await facturar(oc, '50.00', []);
  const reg = await uno('SELECT operation_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  ok(await autorizar(S.otraCxp, f.invoice_id));
  const [a] = (await owner.query('SELECT authorized_excess::text AS e FROM supplier_invoice_excess_authorizations WHERE laboratory_id=$1 AND invoice_id=$2', [lab, f.invoice_id])).rows;
  assert.equal(a.e, '50.00');
  await assert.rejects(owner.query(`INSERT INTO supplier_invoice_excess_authorizations(laboratory_id,invoice_id,reason,authorized_by,operation_id,authorized_excess)
    VALUES($1,$2,'x',$3,$4,999)`, [lab, f.invoice_id, S.otraCxp.user, reg.operation_id]), /YA_AUTORIZADA/);
  // Inmutable: no se cambia lo autorizado.
  await assert.rejects(owner.query('UPDATE supplier_invoice_excess_authorizations SET authorized_excess=1 WHERE laboratory_id=$1 AND invoice_id=$2', [lab, f.invoice_id]));
  ok(await anular(f.invoice_id, `Cierre AUD-117 ${sufijo}`), 200);
});
