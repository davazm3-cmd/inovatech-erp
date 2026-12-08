import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {AMBITOS} from '../src/ajustes/finanzas.js';

// AUD-110 (decisión de David del 2026-10-08; AUD-14 b, FIN-12, FIN-22, H-96; migración 075) sobre PostgreSQL real con los comandos
// reales: «porcentaje, vacío de fábrica, como hoy; si llegan recepciones después, el excedente se recalcula y puede dejar de pedir
// autorización; "lo autoriza otra persona" se puede apagar en Configuración con motivo y bitácora, como AUD-09». Compras y precios
// de EJEMPLO, distintos de los de cxp-precios y cxp-tres-vias (que buscan los suyos en las respuestas); al terminar, finanzas.cxp
// vuelve a la versión de la semilla tal cual (sin las claves que el esquema completa al guardar desde Configuración).
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
// Precios de EJEMPLO: 10 × 211.37 = 2113.70 por OC; 4 recibidas = 845.48; 2 recibidas = 422.74.
const PRECIO = '211.37', TOTAL_OC = '2113.70';
const URL_CXP = '/api/v1/configuracion/ajustes/finanzas.cxp';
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
// Compra real: Almacén arma la OC sin precio, Recepción («Pagos y costos») captura el precio, Administración aprueba y Almacén envía.
async function comprar() {
  const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: C.proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const id = oc.purchase_order_id;
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: PRECIO}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.revision, note: 'AUD-110 (prueba)'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.revision}));
  return {id, folio: oc.folio, revision: r.revision};
}
// Recepción real de una parte de la OC (Almacén).
async function recibir(oc, cantidad) {
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: oc.revision,
    lines: [{line: 1, new_lot: {code: `LAR-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(300)}, quantity: cantidad}]}), 201);
  oc.revision = r.revision;
}
const detalle = async ocId => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${ocId}`));
const libres = async ocId => (await detalle(ocId)).receipts.filter(r => !r.invoice_folio).map(r => r.id);
async function facturar(oc, amount, who = S.finanzas) {
  const det = await detalle(oc.id);
  return ok(await http.post(who, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: det.receipts.filter(r => !r.invoice_folio).map(x => x.id),
    supplier_folio: `FAR-${sufijo}-${randomUUID().slice(0, 6)}`, invoice_date: await hoyMas(0), amount, expected_supplier_revision: det.supplier_revision}), 201);
}
const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`)).revision;
const amparar = async (who, invoiceId, receiptIds, extra = {}) => http.post(who, `/api/v1/finanzas/cxp/facturas/${invoiceId}/recepciones`,
  {receipt_ids: receiptIds, expected_supplier_revision: await revProveedor(), ...extra});
const pagar = async (invoiceId, amount) => http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {supplier_id: C.proveedor, amount, method: 'efectivo',
  paid_on: await hoyMas(0), expected_supplier_revision: await revProveedor(), applications: [{invoice_id: invoiceId, amount}]});
const autorizar = async (who, invoiceId, reason = `Flete acordado ${sufijo} (prueba)`) => http.post(who,
  `/api/v1/finanzas/cxp/facturas/${invoiceId}/autorizacion-excedente`, {reason, expected_supplier_revision: await revProveedor()});
const lista = async (who = S.finanzas) => ok(await http.get(who, `/api/v1/finanzas/cxp/facturas?supplier_id=${C.proveedor}&estado=todas`));
const factura = async (id, who) => (await lista(who)).items.find(f => f.id === id);
const fila = async id => uno('SELECT received_value::text,excess::text FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, id]);
const vigenteCxp = async () => ok(await http.get(S.admin, URL_CXP));
const guardarCxp = async (who, cambios, reason) => {
  const cur = await vigenteCxp();
  return http.post(who, URL_CXP, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, ...(reason === undefined ? {} : {reason})});
};

let original;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'recepcion', 'finanzas', 'lectura']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  S.otraCxp = await usuarioCon('Otra persona de cuentas por pagar', ['finanzas.leer', 'finanzas.cxp']);
  // AUD-116: quien configura Finanzas y tiene «Política de pagos manuales».
  S.politica = await usuarioCon('Finanzas con política de pagos manuales', ['finanzas.leer', 'finanzas.cxp', 'finanzas.configurar', 'finanzas.politica_pagos_manuales']);
  C.proveedor = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVAR-${sufijo}`, name: `Proveedor recálculo ${sufijo} · EJEMPLO`}), 201).supplier_id;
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
        [lab, 'finanzas.cxp', Number(v.revision) + 1, original, v.actor_id, v.operation_id, `Fin de la prueba AUD-110 ${sufijo}`]);
      await c.query("UPDATE settings_current SET revision=$2 WHERE laboratory_id=$1 AND scope='finanzas.cxp'", [lab, Number(v.revision) + 1]);
      await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  }
  await app.close(); await owner.end();
});

test('AUD-110: la tolerancia sigue vacía de fábrica y «lo autoriza otra persona» viene encendida (sin la clave cuenta como encendida)', async () => {
  const fabrica = AMBITOS['finanzas.cxp'].esquema.parse({dias_credito_default: 30, dias_por_proveedor: {}});
  assert.deepEqual([fabrica.tolerancia_factura_pct, fabrica.excedente_autoriza_otra_persona], [null, true]);
  assert.equal(AMBITOS['finanzas.cxp'].esquema.safeParse({dias_credito_default: 30, dias_por_proveedor: {}, excedente_autoriza_otra_persona: 'no'}).success, false);
  const semilla = (await vigenteCxp()).payload;
  assert.equal('excedente_autoriza_otra_persona' in semilla, false, 'la semilla no trae la clave');
  assert.equal(semilla.tolerancia_factura_pct ?? null, null, 'ni tolerancia');
  assert.equal((await lista()).excedente_autoriza_otra_persona, true);
});

test('AUD-110: si llegan recepciones después y se amparan en la factura, el excedente se recalcula, deja de pedir autorización y se paga completa', async () => {
  const oc = await comprar();
  await recibir(oc, '4');
  const f = await facturar(oc, TOTAL_OC);
  assert.deepEqual([f.received_value, f.excess, f.requires_authorization], ['845.48', '1268.22', true], 'excede lo recibido hasta ese momento');
  let r = await pagar(f.invoice_id, TOTAL_OC);
  assert.deepEqual([r.status, r.body.code], [409, 'EXCEDENTE_SIN_AUTORIZACION']);
  // Llegan las otras 6: la lista lo dice y Finanzas las ampara en la factura.
  await recibir(oc, '6');
  assert.equal((await factura(f.invoice_id)).recepciones_sin_factura, 1);
  const nuevas = await libres(oc.id);
  assert.equal(nuevas.length, 1);
  const cuerpo = {receipt_ids: nuevas, expected_supplier_revision: await revProveedor()};
  const ra = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/recepciones`, cuerpo);
  const a = ok(ra);
  assert.deepEqual([a.receipts, a.received_value, a.excess_before, a.excess, a.requires_authorization], ['2', TOTAL_OC, '1268.22', '0.00', false]);
  // Idempotencia: la misma clave con el mismo cuerpo devuelve el mismo acuse, sin amparar ni registrar otra vez.
  const repetida = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/recepciones`, cuerpo, {key: ra.key});
  assert.deepEqual(ok(repetida), a);
  assert.equal((await uno(`SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='factura_proveedor_recepciones_amparadas'`,
    [lab, f.invoice_id])).n, 1);
  assert.equal((await uno('SELECT count(*)::int AS n FROM supplier_invoice_receipts WHERE laboratory_id=$1 AND invoice_id=$2', [lab, f.invoice_id])).n, 2);
  assert.deepEqual(await fila(f.invoice_id), {received_value: TOTAL_OC, excess: '0.00'});
  const v = await factura(f.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess, v.pagable, v.conciliacion, v.recepciones_sin_factura], [false, '0.00', TOTAL_OC, 'cuadra', 0]);
  // La bitácora no guarda lo que sale de los precios de compra (AUD-40): solo si pedía y si pide autorización.
  const bit = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='factura_proveedor_recepciones_amparadas'`, [lab, f.invoice_id]);
  assert.deepEqual([bit.data.receipts, bit.data.requires_authorization_before, bit.data.requires_authorization], ['1', true, false]);
  for (const k of ['received_value', 'excess', 'excess_before', 'amount']) assert.equal(k in bit.data, false, `sin ${k}`);
  // Ya no pide autorización: se paga completa.
  ok(await pagar(f.invoice_id, TOTAL_OC), 201);
  assert.equal((await factura(f.invoice_id)).balance, '0.00');
  // Quien solo lee Finanzas ve que ya no pide autorización, sin lo recibido ni el excedente.
  const d = await factura(f.invoice_id, S.lectura);
  assert.deepEqual([d.requiere_autorizacion, d.excess, d.recepciones_sin_factura], [false, null, 0]);
});

test('AUD-110: el recálculo puede bajar el excedente sin quitarlo (sigue pidiendo autorización); la base no deja fijarlo a mano', async () => {
  const oc = await comprar();
  await recibir(oc, '2');
  const f = await facturar(oc, '2200.00');
  assert.deepEqual([f.received_value, f.excess], ['422.74', '1777.26'], '2200.00 − 422.74');
  await recibir(oc, '8');
  const a = ok(await amparar(S.finanzas, f.invoice_id, await libres(oc.id)));
  assert.deepEqual([a.excess_before, a.excess, a.requires_authorization], ['1777.26', '86.30', true], 'queda lo que excede la OC: 2200.00 − 2113.70');
  const v = await factura(f.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess, v.pagable], [true, '86.30', TOTAL_OC]);
  // La base (078): el excedente no se fija a mano (ni para arriba ni para abajo), lo recibido es el de sus recepciones amparadas y lo
  // facturado antes, el de las facturas vigentes de su OC registradas antes.
  const intento = (sql, args) => assert.rejects(owner.query(sql, args), /EXCEDENTE_RECALCULO/);
  await intento('UPDATE supplier_invoices SET excess=0 WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  await intento('UPDATE supplier_invoices SET excess=100 WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  await intento('UPDATE supplier_invoices SET received_value=2200,excess=0 WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  await intento('UPDATE supplier_invoices SET invoiced_before=5000,excess=2200 WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  // Anular no cambia la comparación.
  await assert.rejects(owner.query(`UPDATE supplier_invoices SET cancelled_at=clock_timestamp(),cancelled_by=created_by,cancel_reason='x',cancel_operation_id=operation_id,excess=0
    WHERE laboratory_id=$1 AND id=$2`, [lab, f.invoice_id]), /immutable/);
  assert.deepEqual(await fila(f.invoice_id), {received_value: TOTAL_OC, excess: '86.30'});
  // Lo demás de la factura sigue inmutable.
  await assert.rejects(owner.query('UPDATE supplier_invoices SET amount=1 WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]), /immutable/);
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/anulacion`, {reason: `Cierre de la prueba AUD-110 ${sufijo}`, expected_supplier_revision: await revProveedor()}));
});

test('AUD-110: amparar exige cuentas por pagar, recepciones libres de la misma OC, una factura vigente y la revisión del proveedor; si no, nada cambia', async () => {
  const oc = await comprar();
  const f = await facturar(oc, '500.00');
  assert.equal(f.excess, '500.00', 'sin recepción, todo excede lo recibido');
  await recibir(oc, '3');
  const propia = await libres(oc.id);
  const otra = await comprar();
  await recibir(otra, '1');
  const ajena = await libres(otra.id);
  const sigue = async () => assert.deepEqual(await fila(f.invoice_id), {received_value: '0.00', excess: '500.00'});
  // Permisos: quien solo lee Finanzas no ampara.
  assert.equal((await amparar(S.lectura, f.invoice_id, propia)).status, 403);
  // Datos: al menos una, sin repetir, sin campos extra.
  assert.equal((await amparar(S.finanzas, f.invoice_id, [])).status, 400);
  assert.equal((await amparar(S.finanzas, f.invoice_id, [propia[0], propia[0]])).status, 400);
  assert.equal((await amparar(S.finanzas, f.invoice_id, propia, {amount: '1.00'})).status, 400);
  // Recepción de otra OC.
  let r = await amparar(S.finanzas, f.invoice_id, ajena);
  assert.deepEqual([r.status, r.body.code], [422, 'RECEPCION_AJENA']);
  // Revisión del proveedor vieja.
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/recepciones`, {receipt_ids: propia, expected_supplier_revision: String(Number(await revProveedor()) - 1)});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  await sigue();
  // Ya amparada en otra factura vigente.
  const segunda = await facturar(otra, '10.00');
  r = await amparar(S.finanzas, f.invoice_id, ajena);
  assert.equal(r.status, 422, 'de otra OC aunque esté amparada');
  ok(await amparar(S.finanzas, f.invoice_id, propia));
  r = await amparar(S.finanzas, segunda.invoice_id, propia);
  assert.equal(r.status, 422);
  const tercera = await facturar(oc, '1.00');
  assert.equal(tercera.received_value, null, 'ya no quedaban recepciones libres');
  r = await amparar(S.finanzas, tercera.invoice_id, propia);
  assert.deepEqual([r.status, r.body.code], [409, 'RECEPCION_YA_FACTURADA']);
  // Factura anulada.
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${tercera.invoice_id}/anulacion`, {reason: `Prueba AUD-110 ${sufijo}`, expected_supplier_revision: await revProveedor()}));
  await recibir(oc, '1');
  r = await amparar(S.finanzas, tercera.invoice_id, await libres(oc.id));
  assert.deepEqual([r.status, r.body.code], [409, 'YA_ANULADA']);
  for (const id of [f.invoice_id, segunda.invoice_id]) {
    ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${id}/anulacion`, {reason: `Cierre de la prueba AUD-110 ${sufijo}`, expected_supplier_revision: await revProveedor()}));
  }
});

test('AUD-110: «lo autoriza otra persona» se apaga en Configuración con motivo y bitácora; apagada, quien registró la factura autoriza (excepción en la bitácora); encendida, no', async () => {
  const oc = await comprar();
  const f = await facturar(oc, '250.00');
  assert.equal(f.requires_authorization, true);
  // Encendida (de fábrica): quien la registró no la autoriza, tampoco en la base.
  let r = await autorizar(S.finanzas, f.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'AUTORIZA_OTRA_PERSONA']);
  const reg = await uno('SELECT created_by,operation_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [lab, f.invoice_id]);
  await assert.rejects(owner.query('INSERT INTO supplier_invoice_excess_authorizations(laboratory_id,invoice_id,reason,authorized_by,operation_id) VALUES($1,$2,$3,$4,$5)',
    [lab, f.invoice_id, 'x', reg.created_by, reg.operation_id]), /AUTORIZA_OTRA_PERSONA/);
  // Apagarla exige escribir finanzas.cxp (Finanzas o Configuración), motivo y, desde AUD-116, «Política de pagos manuales».
  assert.equal((await guardarCxp(S.otraCxp, {excedente_autoriza_otra_persona: false}, `Prueba AUD-110 ${sufijo}`)).status, 403, 'cuentas por pagar sin configurar Finanzas');
  for (const reason of [undefined, '', '   ']) assert.equal((await guardarCxp(S.politica, {excedente_autoriza_otra_persona: false}, reason)).status, 400, String(reason));
  const sinPolitica = await guardarCxp(S.finanzas, {excedente_autoriza_otra_persona: false}, `Prueba AUD-116 ${sufijo}`);
  assert.deepEqual([sinPolitica.status, sinPolitica.body.code], [403, 'APAGAR_REGLA_NO_AUTORIZADO'], 'AUD-116: Finanzas sin «Política de pagos manuales» no la apaga');
  assert.equal((await lista()).excedente_autoriza_otra_persona, true, 'nada cambió');
  const motivo = `Prueba AUD-110: una sola persona en cuentas por pagar ${sufijo} · SINTÉTICO`;
  const g = ok(await guardarCxp(S.politica, {excedente_autoriza_otra_persona: false}, motivo));
  try {
    const v = await vigenteCxp();
    assert.deepEqual([v.payload.excedente_autoriza_otra_persona, v.versiones[0].reason], [false, motivo]);
    const bit = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='configuracion_guardada' AND operation_id=$2`, [lab, g.operation_id]);
    assert.deepEqual([bit.data.scope, bit.data.reason, bit.data.revision], ['finanzas.cxp', motivo, g.revision]);
    assert.equal((await lista()).excedente_autoriza_otra_persona, false);
    // Apagada: quien la registró la autoriza, con motivo, y queda como excepción con la revisión de la regla (sin importes).
    const razon = `El proveedor cobró el flete pactado ${sufijo} (prueba)`;
    ok(await autorizar(S.finanzas, f.invoice_id, razon));
    const exc = await uno(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='excedente_autorizado_con_regla_apagada'`, [lab, f.invoice_id]);
    assert.deepEqual([exc.actor_id, exc.data.revision_regla, exc.data.reason], [S.finanzas.user, g.revision, razon]);
    assert.equal('excess' in exc.data, false);
    assert.deepEqual([(await factura(f.invoice_id)).excess_authorized, (await factura(f.invoice_id)).requiere_autorizacion], [true, false]);
    // Otra persona que autoriza no deja excepción.
    const otraF = await facturar(oc, '20.00');
    ok(await autorizar(S.otraCxp, otraF.invoice_id));
    assert.equal((await owner.query(`SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='excedente_autorizado_con_regla_apagada'`,
      [lab, otraF.invoice_id])).rowCount, 0);
  } finally {
    // Encenderla no exige «Política de pagos manuales» (AUD-116 solo cubre apagarla): Finanzas la vuelve a encender.
    ok(await guardarCxp(S.finanzas, {excedente_autoriza_otra_persona: true}, `Cierre de la prueba AUD-110: se vuelve a encender ${sufijo}`));
  }
  // Encendida otra vez: quien la registró ya no autoriza.
  const nueva = await facturar(oc, '30.00');
  r = await autorizar(S.finanzas, nueva.invoice_id);
  assert.deepEqual([r.status, r.body.code], [409, 'AUTORIZA_OTRA_PERSONA']);
});
