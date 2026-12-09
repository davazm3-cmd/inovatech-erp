import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';

// Decisiones del 2026-10-08 (noche), sugerencias aceptadas por autorización previa de David, sobre AUD-117 (migración 078) y la 079,
// en PostgreSQL real con los comandos reales:
//  · AUD-126: cuando sube el excedente de una factura y lo nuevo pide autorización, aviso propio «Excedente de FP-… subió» a quien
//    autoriza excedentes (finanzas.cxp; con «lo autoriza otra persona» encendida, menos quien registró la factura), con su regla en
//    el catálogo de avisos y sin importes (AUD-40). Si deja de pedir autorización (se autoriza, baja o se anula), queda resuelto.
//  · AUD-127: factura ya pagada cuyo excedente subió después: no se revierte nada; queda marcada «pagada por encima de lo
//    autorizado» (Facturas de proveedor y bitácora) y pide una autorización posterior de otra persona de CxP; con la regla
//    apagada, solo la marca.
//  · AUD-40 (regla ya decidida): «Amparar recepciones» devuelve lo recibido y el excedente solo a quien ve precios de compra;
//    «Registrar factura», también (con el total de la OC, lo ya facturado y la diferencia).
//  · AUD-130 (2026-10-08, noche): con la regla apagada, una factura ya pagada y sin saldo no recibe el aviso de AUD-126 (no hay
//    nada que autorizar); la marca de AUD-127 queda. Con la regla encendida, o con saldo pendiente, el aviso sigue.
// Compras y precios de EJEMPLO, de un proveedor propio de esta prueba. Al terminar, finanzas.cxp vuelve a su payload original.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
// Precios de EJEMPLO: 10 × 211.37 = 2113.70 por OC; 4 = 845.48; 6 = 1268.22.
const PRECIO = '211.37', TOTAL_OC = '2113.70';
const URL_CXP = '/api/v1/configuracion/ajustes/finanzas.cxp';
const C = {};
let sku, original;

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
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.revision, note: 'AUD-127 (prueba)'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.revision}));
  return {id, revision: r.revision};
}
async function recibir(oc, cantidad) {
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: oc.revision,
    lines: [{line: 1, new_lot: {code: `LAP-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(300)}, quantity: cantidad}]}), 201);
  oc.revision = r.revision;
  return uno(`SELECT rl.receipt_id,rl.movement_id FROM inventory_purchase_receipt_lines rl JOIN inventory_purchase_receipts pr ON (pr.laboratory_id,pr.id)=(rl.laboratory_id,rl.receipt_id)
    WHERE rl.laboratory_id=$1 AND rl.purchase_order_id=$2 ORDER BY pr.created_at DESC LIMIT 1`, [lab, oc.id]);
}
const detalle = async ocId => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${ocId}`));
const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`)).revision;
async function facturar(oc, amount, receiptIds) {
  const det = await detalle(oc.id);
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: receiptIds, supplier_folio: `FAP-${sufijo}-${randomUUID().slice(0, 6)}`,
    invoice_date: await hoyMas(0), amount, expected_supplier_revision: det.supplier_revision}), 201);
}
const pagar = async (invoiceId, amount) => http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {supplier_id: C.proveedor, amount, method: 'efectivo',
  paid_on: await hoyMas(0), expected_supplier_revision: await revProveedor(), applications: [{invoice_id: invoiceId, amount}]});
const autorizar = async (who, invoiceId, reason = `Autorización posterior ${sufijo} (prueba)`) => http.post(who,
  `/api/v1/finanzas/cxp/facturas/${invoiceId}/autorizacion-excedente`, {reason, expected_supplier_revision: await revProveedor()});
const factura = async (id, who = S.finanzas) => ok(await http.get(who, `/api/v1/finanzas/cxp/facturas?supplier_id=${C.proveedor}&estado=todas`)).items.find(f => f.id === id);
const corregir = async (movementId, quantity) => http.post(S.almacen, `/api/v1/inventario/movimientos/${movementId}/correccion`,
  {quantity, reason: `Se capturó de más (prueba AUD-127 ${sufijo}) · SINTÉTICO`});
const bitacora = async (id, action) => (await owner.query(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2
  AND action=$3 ORDER BY occurred_at`, [lab, id, action])).rows;
const avisosDe = async id => (await owner.query(`SELECT n.id,n.title,n.body,n.audience_permission,n.audience_except_user_id,
  EXISTS(SELECT 1 FROM notification_resolutions r WHERE r.laboratory_id=n.laboratory_id AND r.notification_id=n.id) AS resuelto
  FROM notifications n WHERE n.laboratory_id=$1 AND n.kind='finanzas.excedente_subio' AND n.entity='factura_proveedor' AND n.entity_id=$2 ORDER BY n.created_at`, [lab, id])).rows;
const avisosApi = async who => ok(await http.get(who, '/api/v1/avisos?tipo=finanzas&limit=100')).items.filter(a => a.kind === 'finanzas.excedente_subio');
const marcas = async id => (await owner.query(`SELECT excess::text,covered::text,applied::text,rule_active,marked_by FROM supplier_invoice_overpayment_marks
  WHERE laboratory_id=$1 AND invoice_id=$2 ORDER BY excess`, [lab, id])).rows;
const aplicado = async id => (await uno('SELECT coalesce(sum(amount),0)::text AS a FROM supplier_payment_applications WHERE laboratory_id=$1 AND invoice_id=$2', [lab, id])).a;
const vigenteCxp = async () => ok(await http.get(S.admin, URL_CXP));
const guardarCxp = async (who, cambios, reason) => {
  const cur = await vigenteCxp();
  return http.post(who, URL_CXP, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason});
};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'recepcion', 'finanzas', 'lectura']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  S.otraCxp = await usuarioCon('Otra persona de cuentas por pagar AUD-127', ['finanzas.leer', 'finanzas.cxp']);
  S.politica = await usuarioCon('Finanzas con política de pagos manuales AUD-127', ['finanzas.leer', 'finanzas.cxp', 'finanzas.configurar', 'finanzas.politica_pagos_manuales']);
  C.proveedor = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVAP-${sufijo}`, name: `Proveedor pagada ${sufijo} · EJEMPLO`}), 201).supplier_id;
  sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
  original = (await vigenteCxp()).payload;
});
after(async () => {
  await pagosYCostos(http, S.admin, ['recepcion'], false);
  const cur = await vigenteCxp();
  if (JSON.stringify(cur.payload) !== JSON.stringify(original)) {
    // Versión nueva con el payload original exacto (como la de la semilla), con la operación de la versión vigente.
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const v = (await c.query("SELECT s.revision,v.operation_id,v.actor_id FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='finanzas.cxp' FOR UPDATE OF s", [lab])).rows[0];
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, 'finanzas.cxp', Number(v.revision) + 1, original, v.actor_id, v.operation_id, `Fin de la prueba AUD-127 ${sufijo}`]);
      await c.query("UPDATE settings_current SET revision=$2 WHERE laboratory_id=$1 AND scope='finanzas.cxp'", [lab, Number(v.revision) + 1]);
      await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  }
  await app.close(); await owner.end();
});

test('AUD-126: el excedente sube → aviso propio a quien autoriza excedentes, sin importes y sin quien registró la factura; se resuelve al autorizar', async () => {
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
  assert.equal(f.excess, '0.00');
  assert.deepEqual(await avisosDe(f.invoice_id), [], 'sin excedente, sin aviso');
  // Inventarios corrige 4: el excedente sube a 845.48 y lo nuevo pide autorización.
  ok(await corregir(rec.movement_id, '4'), 201);
  const [a] = await avisosDe(f.invoice_id);
  assert.equal(a.title, `Excedente de ${f.folio} subió`);
  assert.equal(a.audience_permission, 'finanzas.cxp');
  assert.equal(a.audience_except_user_id, S.finanzas.user, 'con la regla encendida, quien registró la factura no lo autoriza: no lo recibe');
  assert.match(a.body, /lo nuevo pide autorización de una persona con cuentas por pagar distinta de quien la registró/);
  assert.match(a.body, /corrección de recepción COR-/);
  for (const importe of ['845.48', '1268.22', TOTAL_OC, PRECIO]) assert.ok(!a.body.includes(importe), `sin el importe ${importe}`);
  assert.doesNotMatch(a.body, /pagada por encima/, 'sin pagos, sin marca');
  assert.deepEqual(await marcas(f.invoice_id), []);
  // Lo ve otra persona de CxP; quien registró la factura y quien solo lee Finanzas, no.
  assert.ok((await avisosApi(S.otraCxp)).some(x => x.entity_id === f.invoice_id));
  assert.ok(!(await avisosApi(S.finanzas)).some(x => x.entity_id === f.invoice_id));
  assert.ok(!(await avisosApi(S.lectura)).some(x => x.entity_id === f.invoice_id));
  // Se autoriza: el aviso ya no pide nada.
  ok(await autorizar(S.otraCxp, f.invoice_id));
  assert.equal((await avisosDe(f.invoice_id))[0].resuelto, true);
});

test('AUD-126: si el excedente baja o no cambia, no hay aviso nuevo; si la factura se anula, su aviso queda resuelto', async () => {
  const oc = await comprar();
  const r4 = await recibir(oc, '4');
  // A: toda la OC amparando 4 (excede lo recibido en 1268.22). B: 10.00 sin recepción, registrada después (excede en 10.00).
  const A = await facturar(oc, TOTAL_OC, [r4.receipt_id]);
  const B = await facturar(oc, '10.00', []);
  assert.deepEqual([A.excess, B.excess], ['1268.22', '10.00']);
  // Se corrige 1 de las 4 de A: el excedente de A sube (un aviso para A); el de B no cambia (ninguno).
  oc.revision = ok(await corregir(r4.movement_id, '1'), 201).purchase_order.revision;
  assert.equal((await avisosDe(A.invoice_id)).length, 1);
  assert.deepEqual(await avisosDe(B.invoice_id), []);
  // Llegan 6 y se amparan en A: su excedente baja, pero sigue pidiendo autorización; no hay aviso nuevo ni se resuelve.
  const r6 = await recibir(oc, '6');
  const am = ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${A.invoice_id}/recepciones`,
    {receipt_ids: [r6.receipt_id], expected_supplier_revision: await revProveedor()}));
  assert.deepEqual([am.excess_before, am.excess, am.requires_authorization], ['1479.59', '211.37', true]);
  let avisos = await avisosDe(A.invoice_id);
  assert.deepEqual(avisos.map(a => a.resuelto), [false]);
  // Se anula A: su aviso queda resuelto; B (sin recepción) se recalcula sin subir y sin aviso.
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${A.invoice_id}/anulacion`, {reason: `Prueba AUD-126 ${sufijo}`, expected_supplier_revision: await revProveedor()}));
  avisos = await avisosDe(A.invoice_id);
  assert.deepEqual(avisos.map(a => a.resuelto), [true]);
  assert.deepEqual(await avisosDe(B.invoice_id), []);
  assert.equal((await factura(B.invoice_id)).excess, '10.00');
});

test('AUD-127: factura pagada cuyo excedente sube después → no se revierte nada, marca «pagada por encima de lo autorizado» y autorización posterior de otra persona', async () => {
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
  ok(await pagar(f.invoice_id, TOTAL_OC), 201);
  let v = await factura(f.invoice_id);
  assert.deepEqual([v.balance, v.pagada_sobre_autorizado, v.autorizacion_posterior, v.requiere_autorizacion], ['0.00', false, null, false]);
  // Inventarios corrige 4 de las 10: el excedente sube a 845.48 y lo aplicado (2113.70) pasa de lo que se paga sin autorización.
  ok(await corregir(rec.movement_id, '4'), 201);
  assert.equal(await aplicado(f.invoice_id), TOTAL_OC, 'no se revierte ningún pago');
  assert.deepEqual(await marcas(f.invoice_id), [{excess: '845.48', covered: '0.00', applied: TOTAL_OC, rule_active: true, marked_by: S.almacen.user}],
    'la base fija el excedente, lo cubierto, lo aplicado y la regla');
  v = await factura(f.invoice_id);
  assert.deepEqual([v.pagada_sobre_autorizado, v.pagada_sobre_autorizado_regla, v.autorizacion_posterior, v.requiere_autorizacion, v.pagable, v.balance],
    [true, true, 'pendiente', true, '0.00', '0.00']);
  assert.ok(v.pagada_sobre_autorizado_at);
  // Quien solo lee Finanzas ve la marca y que pide autorización posterior, sin importes.
  const d = await factura(f.invoice_id, S.lectura);
  assert.deepEqual([d.pagada_sobre_autorizado, d.autorizacion_posterior, d.excess, d.excess_pending, d.pagable], [true, 'pendiente', null, null, null]);
  // Bitácora: la marca, sin importes y sin revertir pagos.
  const [b] = await bitacora(f.invoice_id, 'factura_pagada_por_encima_de_lo_autorizado');
  assert.equal(b.actor_id, S.almacen.user);
  assert.deepEqual([b.data.regla_encendida, b.data.autorizacion_posterior, b.data.pagos_revertidos], [true, 'pendiente', false]);
  assert.match(b.data.motivo, /corrección de recepción COR-/);
  for (const k of ['excess', 'applied', 'amount', 'covered']) assert.equal(k in b.data, false, `sin ${k}`);
  // El aviso de AUD-126 lo dice.
  const [a] = await avisosDe(f.invoice_id);
  assert.match(a.body, /no se revierte ningún pago y queda marcada «pagada por encima de lo autorizado»; pide una autorización posterior/);
  // Autorización posterior: quien registró la factura no (regla encendida); otra persona de CxP, sí.
  let r = await autorizar(S.finanzas, f.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'AUTORIZA_OTRA_PERSONA']);
  ok(await autorizar(S.otraCxp, f.invoice_id));
  const [aut] = await bitacora(f.invoice_id, 'excedente_factura_autorizado');
  assert.equal(aut.data.autorizacion_posterior, true);
  v = await factura(f.invoice_id);
  assert.deepEqual([v.pagada_sobre_autorizado, v.autorizacion_posterior, v.requiere_autorizacion], [true, 'autorizada', false], 'la marca queda; ya se autorizó');
  assert.equal((await avisosDe(f.invoice_id))[0].resuelto, true);
  assert.equal(await aplicado(f.invoice_id), TOTAL_OC);
  // Ya autorizado: no se autoriza dos veces.
  r = await autorizar(S.otraCxp, f.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'YA_AUTORIZADA']);
});

test('AUD-127 (revisión): si el excedente de una factura marcada baja sin que nadie autorice, no se dice «ya se autorizó después»', async () => {
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
  ok(await pagar(f.invoice_id, TOTAL_OC), 201);
  oc.revision = ok(await corregir(rec.movement_id, '4'), 201).purchase_order.revision;
  let v = await factura(f.invoice_id);
  assert.deepEqual([v.pagada_sobre_autorizado, v.autorizacion_posterior, v.requiere_autorizacion], [true, 'pendiente', true]);
  // Llegan las 4 que faltaban y se amparan: el excedente vuelve a 0.00 sin autorización de nadie.
  const r4 = await recibir(oc, '4');
  const am = ok(await http.post(S.otraCxp, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/recepciones`,
    {receipt_ids: [r4.receipt_id], expected_supplier_revision: await revProveedor()}));
  assert.deepEqual([am.excess, am.requires_authorization], ['0.00', false]);
  v = await factura(f.invoice_id);
  assert.deepEqual([v.pagada_sobre_autorizado, v.autorizacion_posterior, v.requiere_autorizacion], [true, 'ya_no_se_requiere', false],
    'la marca queda, pero nadie autorizó: no es «autorizada»');
  assert.deepEqual(await bitacora(f.invoice_id, 'excedente_factura_autorizado'), []);
  assert.deepEqual((await avisosDe(f.invoice_id)).map(a => a.resuelto), [true], 'el aviso ya no pide nada');
  assert.equal(await aplicado(f.invoice_id), TOTAL_OC);
});

test('AUD-127: la base solo marca una factura pagada por encima de lo que se paga sin autorización, y la marca no se cambia ni se borra', async () => {
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
  const reg = await uno('SELECT created_by,operation_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  const insertar = () => owner.query(`INSERT INTO supplier_invoice_overpayment_marks(laboratory_id,invoice_id,excess,covered,applied,rule_active,reason,marked_by,operation_id)
    VALUES($1,$2,1,0,0,true,'prueba',$3,$4)`, [lab, f.invoice_id, reg.created_by, reg.operation_id]);
  await assert.rejects(insertar(), /SIN_PAGO_SOBRE_AUTORIZADO/, 'sin excedente');
  // Con excedente, pero sin pagar: tampoco.
  ok(await corregir(rec.movement_id, '4'), 201);
  await assert.rejects(insertar(), /SIN_PAGO_SOBRE_AUTORIZADO/, 'excede, pero lo aplicado no pasa de lo pagable');
  ok(await pagar(f.invoice_id, '1268.22'), 201);
  await assert.rejects(insertar(), /SIN_PAGO_SOBRE_AUTORIZADO/, 'pagado hasta lo pagable: no pasa');
  assert.deepEqual(await marcas(f.invoice_id), []);
  // Una marca (de la otra prueba) no se cambia ni se borra.
  const m = await uno('SELECT laboratory_id,invoice_id,excess FROM supplier_invoice_overpayment_marks WHERE laboratory_id=$1 LIMIT 1', [lab]);
  assert.ok(m, 'hay al menos una marca');
  await assert.rejects(owner.query('UPDATE supplier_invoice_overpayment_marks SET rule_active=NOT rule_active WHERE laboratory_id=$1 AND invoice_id=$2', [lab, m.invoice_id]), /immutable/);
  await assert.rejects(owner.query('DELETE FROM supplier_invoice_overpayment_marks WHERE laboratory_id=$1 AND invoice_id=$2', [lab, m.invoice_id]), /immutable/);
});

test('AUD-127 y AUD-130: con «el excedente lo autoriza otra persona» apagada, una factura pagada y sin saldo solo queda marcada, sin aviso', async () => {
  ok(await guardarCxp(S.politica, {excedente_autoriza_otra_persona: false}, `Prueba AUD-127 con la regla apagada ${sufijo}`));
  try {
    const oc = await comprar();
    const rec = await recibir(oc, '10');
    const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
    ok(await pagar(f.invoice_id, TOTAL_OC), 201);
    ok(await corregir(rec.movement_id, '4'), 201);
    assert.deepEqual((await marcas(f.invoice_id)).map(m => [m.excess, m.rule_active]), [['845.48', false]]);
    const v = await factura(f.invoice_id);
    assert.deepEqual([v.pagada_sobre_autorizado, v.pagada_sobre_autorizado_regla, v.autorizacion_posterior, v.requiere_autorizacion, v.balance],
      [true, false, null, false, '0.00'], 'solo la marca: no pide autorización');
    const [b] = await bitacora(f.invoice_id, 'factura_pagada_por_encima_de_lo_autorizado');
    assert.deepEqual([b.data.regla_encendida, b.data.autorizacion_posterior], [false, 'no_requerida']);
    // AUD-130: no hay nada que autorizar: no hay aviso, ni para quien la registró ni para otra persona de CxP.
    assert.deepEqual(await avisosDe(f.invoice_id), [], 'pagada, sin saldo y con la regla apagada: sin aviso');
    assert.ok(!(await avisosApi(S.finanzas)).some(x => x.entity_id === f.invoice_id));
    assert.ok(!(await avisosApi(S.otraCxp)).some(x => x.entity_id === f.invoice_id));
    assert.equal(await aplicado(f.invoice_id), TOTAL_OC);
  } finally {
    ok(await guardarCxp(S.finanzas, {excedente_autoriza_otra_persona: true}, `Cierre de la prueba AUD-127: se vuelve a encender ${sufijo}`));
  }
});

test('AUD-130: con la regla apagada pero saldo pendiente, el aviso sigue (también para quien la registró) y la marca queda', async () => {
  ok(await guardarCxp(S.politica, {excedente_autoriza_otra_persona: false}, `Prueba AUD-130 con saldo pendiente ${sufijo}`));
  try {
    const oc = await comprar();
    const rec = await recibir(oc, '10');
    const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
    // Pagado 1500.00 de 2113.70: tras corregir 4, lo que se paga sin autorización es 1268.22; queda saldo (613.70).
    ok(await pagar(f.invoice_id, '1500.00'), 201);
    ok(await corregir(rec.movement_id, '4'), 201);
    assert.deepEqual((await marcas(f.invoice_id)).map(m => [m.excess, m.rule_active]), [['845.48', false]]);
    const v = await factura(f.invoice_id);
    assert.deepEqual([v.pagada_sobre_autorizado, v.requiere_autorizacion, v.balance], [true, true, '613.70']);
    const [a, ...resto] = await avisosDe(f.invoice_id);
    assert.deepEqual(resto, []);
    assert.equal(a.title, `Excedente de ${f.folio} subió`);
    assert.equal(a.audience_except_user_id, null, 'con la regla apagada, quien la registró también autoriza');
    assert.match(a.body, /está apagada: solo queda la marca/);
  } finally {
    ok(await guardarCxp(S.finanzas, {excedente_autoriza_otra_persona: true}, `Cierre de la prueba AUD-130: se vuelve a encender ${sufijo}`));
  }
});

test('AUD-130: con la regla encendida, una factura pagada y sin saldo cuyo excedente sube sí recibe el aviso', async () => {
  assert.equal((await vigenteCxp()).payload.excedente_autoriza_otra_persona !== false, true, 'la regla está encendida');
  const oc = await comprar();
  const rec = await recibir(oc, '10');
  const f = await facturar(oc, TOTAL_OC, [rec.receipt_id]);
  ok(await pagar(f.invoice_id, TOTAL_OC), 201);
  ok(await corregir(rec.movement_id, '4'), 201);
  assert.equal((await factura(f.invoice_id)).balance, '0.00');
  assert.deepEqual((await marcas(f.invoice_id)).map(m => [m.excess, m.rule_active]), [['845.48', true]]);
  const avisos = await avisosDe(f.invoice_id);
  assert.equal(avisos.length, 1);
  assert.deepEqual([avisos[0].title, avisos[0].audience_except_user_id, avisos[0].resuelto], [`Excedente de ${f.folio} subió`, S.finanzas.user, false]);
  assert.ok((await avisosApi(S.otraCxp)).some(x => x.entity_id === f.invoice_id));
});

test('AUD-40: «Registrar factura» devuelve lo recibido, el total de la OC, lo ya facturado y el excedente a quien ve precios de compra', async () => {
  const oc = await comprar();
  const r4 = await recibir(oc, '4');
  const f = await facturar(oc, TOTAL_OC, [r4.receipt_id]);
  // Cuentas por pagar ve precios de compra; la rama sin precios no se alcanza (el comando exige finanzas.cxp).
  assert.deepEqual([f.received_value, f.difference, f.order_total, f.invoiced_before, f.excess, f.requires_authorization],
    ['845.48', '1268.22', TOTAL_OC, '0.00', '1268.22', true]);
  const d = await http.post(S.lectura, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: [], supplier_folio: `FAP-${sufijo}-D`,
    invoice_date: await hoyMas(0), amount: '1.00', expected_supplier_revision: (await detalle(oc.id)).supplier_revision});
  assert.equal(d.status, 403);
});

test('AUD-40: «Amparar recepciones» devuelve lo recibido y el excedente a quien ve precios de compra; sin cuentas por pagar no se ampara', async () => {
  const oc = await comprar();
  const r4 = await recibir(oc, '4');
  const f = await facturar(oc, TOTAL_OC, [r4.receipt_id]);
  const r6 = await recibir(oc, '6');
  const cuerpo = async () => ({receipt_ids: [r6.receipt_id], expected_supplier_revision: await revProveedor()});
  // Quien solo lee Finanzas (no ve precios de compra) no ampara: el comando exige cuentas por pagar.
  const d = await http.post(S.lectura, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/recepciones`, await cuerpo());
  assert.equal(d.status, 403);
  assert.equal(JSON.stringify(d.body).includes('1268.22'), false);
  // Cuentas por pagar ve precios de compra (AUD-40): recibe lo recibido y el excedente antes y después.
  const a = ok(await http.post(S.otraCxp, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/recepciones`, await cuerpo()));
  assert.deepEqual([a.received_value, a.excess_before, a.excess, a.requires_authorization], [TOTAL_OC, '1268.22', '0.00', false]);
});
