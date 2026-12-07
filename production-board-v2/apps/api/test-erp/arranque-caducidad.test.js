import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';

// Bloque 1 de la fase 17 (decisiones de David del 2026-10-04), sobre PostgreSQL real con los comandos reales:
//  · D11: el laboratorio elige el método de costeo en Configuración; el valor inicial es promedio ponderado.
//  · D18: «no caduca» explícito por categoría configurada (inventario.caducidad.categorias_sin_caducidad), distinto de «sin
//    dato». El lote queda con expires_at='infinity': elegible, sin días a caducidad, después de los lotes con fecha (FEFO) y
//    sin aviso de caducidad.
let app, http;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['admin', 'almacen'];

async function ajuste(scope, cambios, reason = 'Prueba automatizada del bloque 1 (sintético)') {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur;
}
const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const fecha = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
const recibir = lines => http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `Bloque 1 ${sufijo}`, lines});
const catalogo = async code => (await http.get(S.almacen, `/api/v1/inventario/recepcion/catalogo?q=${code}`)).body.skus.find(s => s.code === code);

test('D11: el valor inicial es promedio ponderado (aprobado); el laboratorio elige otro método en Configuración y las lecturas lo usan', async () => {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.costeo')).body;
  assert.equal(cur.payload.metodo, 'promedio_ponderado');
  // UX F4 (2026-12-05): el motivo ya no cita «D11» porque sale en pantalla; sigue declarando el valor inicial, no un ejemplo.
  assert.ok(cur.versiones.some(v => /^Valor inicial: promedio ponderado/.test(v.reason) && !/EJEMPLO/i.test(v.reason)), 'la versión inicial declara la decisión, no un ejemplo');
  for (const metodo of ['identificado_por_lote', 'estandar', 'promedio_ponderado']) {
    await ajuste('inventario.costeo', {metodo}, `Prueba D11: el laboratorio elige ${metodo} (sintético)`);
    const ex = (await http.get(S.admin, '/api/v1/inventario/existencias?limit=1')).body;
    assert.equal(ex.costs.method, metodo);
  }
});

test('D18: sin la categoría configurada, un lote nuevo sin fecha se rechaza; con ella queda «no caduca», elegible, al final del FEFO y sin aviso de caducidad', async () => {
  const cocr = await skuDe('SKU-COCR'), resina = await skuDe('SKU-RESINA');
  const antes = (await ajuste('inventario.caducidad', {categorias_sin_caducidad: []})).payload;
  try {
    const sinFecha = {sku_id: cocr, new_lot: {code: codigo('NC'), expires_at: null}, quantity: '5'};
    let r = await recibir([sinFecha]);
    assert.deepEqual([r.status, r.body.code], [422, 'CADUCIDAD_REQUERIDA'], 'sin configuración, toda categoría exige la fecha');
    assert.equal((await catalogo('SKU-COCR')).no_expiry, false);

    await ajuste('inventario.caducidad', {categorias_sin_caducidad: ['aleaciones']});
    assert.deepEqual([(await catalogo('SKU-COCR')).no_expiry, (await catalogo('SKU-RESINA')).no_expiry], [true, false]);
    r = await recibir([{sku_id: resina, new_lot: {code: codigo('NC'), expires_at: null}, quantity: '5'}]);
    assert.deepEqual([r.status, r.body.code], [422, 'CADUCIDAD_REQUERIDA'], 'acrílicos sigue exigiendo la fecha');

    const nc = codigo('NC'), conFecha = codigo('F');
    r = await recibir([{sku_id: cocr, new_lot: {code: nc, expires_at: null}, quantity: '5'}, {sku_id: cocr, new_lot: {code: conFecha, expires_at: await fecha(400)}, quantity: '5'}]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const linea = r.body.lines.find(l => l.lot_code === nc);
    assert.equal(linea.lot_expires_at, 'infinity');
    const db = (await owner.query('SELECT expires_at::text AS e,isfinite(expires_at) AS f,expires_at IS NULL AS sin_dato FROM stock_lots WHERE laboratory_id=$1 AND id=$2',
      [lab, linea.lot_id])).rows[0];
    assert.deepEqual([db.e, db.f, db.sin_dato], ['infinity', false, false], '«no caduca» es un dato explícito, no un NULL');

    // Elegible para salir, sin días a caducidad y después del lote con fecha (FEFO).
    const elegibles = (await http.get(S.almacen, `/api/v1/inventario/lotes-elegibles?sku_id=${cocr}&warehouse_id=${PRINCIPAL}`)).body.lots;
    const e = elegibles.find(x => x.code === nc);
    assert.deepEqual([e.eligible, e.expires_at, e.days_to_expiry], [true, 'infinity', null]);
    const lotes = (await http.get(S.almacen, `/api/v1/inventario/lotes?sku_id=${cocr}&limit=100`)).body.items.map(x => x.code);
    assert.ok(lotes.indexOf(conFecha) < lotes.indexOf(nc), 'el lote con fecha sale primero');
    const ex = (await http.get(S.admin, `/api/v1/inventario/existencias?q=${nc}`)).body.items[0];
    assert.deepEqual([ex.lot.expires_at, ex.lot.days_to_expiry, ex.eligible, ex.state], ['infinity', null, true, 'disponible']);
    // CX-01 (David, 2026-11-28; INV-12 a): el material no caduca. No hay pantalla ni lectura «por caducar», ni contador en el
    // resumen, ni aviso «Caduca en N día(s)» en el lote con fecha.
    assert.equal((await http.get(S.admin, '/api/v1/inventario/por-caducar?dias=todo')).status, 404, 'la lectura por-caducar ya no existe');
    assert.equal('por_caducar' in (await http.get(S.admin, '/api/v1/inventario/resumen')).body, false, 'el resumen no cuenta lotes por caducar');
    const idConFecha = (await http.get(S.admin, `/api/v1/inventario/lotes?sku_id=${cocr}&limit=100`)).body.items.find(x => x.code === conFecha).id;
    const detalle = (await http.get(S.admin, `/api/v1/inventario/lotes/${idConFecha}`)).body;
    assert.ok(!detalle.alerts.some(a => a.kind === 'por_caducar'), 'el lote con fecha no avisa «Caduca en N día(s)»');

    // Mismo código: sin fecha reutiliza el lote; con fecha es otro vencimiento y se rechaza sin corregir nada.
    r = await recibir([{sku_id: cocr, new_lot: {code: nc, expires_at: null}, quantity: '1'}]);
    assert.deepEqual([r.status, r.body.lines?.[0].lot_created], [201, false], JSON.stringify(r.body));
    r = await recibir([{sku_id: cocr, new_lot: {code: nc, expires_at: await fecha(100)}, quantity: '1'}]);
    assert.deepEqual([r.status, r.body.code], [409, 'LOTE_INCOMPATIBLE']);

    // Un lote «sin dato» (NULL, solo posible fuera de la API) sigue sin ser elegible.
    const sinDato = codigo('SD');
    await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,NULL)', [lab, randomUUID(), cocr, sinDato]);
    const q2 = (await http.get(S.almacen, `/api/v1/inventario/recepcion/lotes?sku_id=${cocr}&warehouse_id=${PRINCIPAL}&limit=100`)).body.lots;
    assert.deepEqual([q2.find(x => x.code === sinDato).receivable, q2.find(x => x.code === nc).receivable], [false, true]);

    // CSV de existencias: «No caduca», no la fecha especial.
    const csv = await app.inject({url: `/api/v1/inventario/existencias.csv?q=${nc}`, headers: {cookie: `innovatech_session=${S.admin.token}`, origin: config.origin}});
    assert.equal(csv.statusCode, 200);
    const fila = csv.body.split('\r\n').find(x => x.includes(nc));
    assert.ok(fila.includes('No caduca') && !fila.includes('infinity'), fila);
  } finally {
    await ajuste('inventario.caducidad', {categorias_sin_caducidad: antes.categorias_sin_caducidad ?? []});
  }
});

test('D18: la recepción contra OC acepta un lote sin fecha solo si la categoría del artículo no caduca', async () => {
  const fresa = await skuDe('SKU-FRESA-2MM'), resina = await skuDe('SKU-RESINA');
  const compras = (await ajuste('inventario.compras', {requiere_aprobacion: false})).payload;
  const antes = (await ajuste('inventario.caducidad', {categorias_sin_caducidad: ['repuestos']})).payload;
  try {
    const p = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRV'), name: `Proveedor bloque 1 ${sufijo} · EJEMPLO`});
    assert.equal(p.status, 201, JSON.stringify(p.body));
    let r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: p.body.supplier_id, warehouse_id: PRINCIPAL,
      lines: [{sku_id: fresa, quantity: '2', unit_cost: '300'}, {sku_id: resina, quantity: '500', unit_cost: '3'}]});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = r.body.purchase_order_id ?? r.body.id;
    let oc = (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`)).body;
    assert.deepEqual(oc.lines_list.map(l => [l.line, l.no_expiry]), [[1, true], [2, false]]);
    r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: oc.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    oc = (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`)).body;
    r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: oc.revision,
      lines: [{line: 2, new_lot: {code: codigo('OCR'), expires_at: null}, quantity: '500'}]});
    assert.deepEqual([r.status, r.body.code], [422, 'CADUCIDAD_REQUERIDA']);
    const lote = codigo('OCF');
    r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: oc.revision,
      lines: [{line: 1, new_lot: {code: lote, expires_at: null}, quantity: '2'}, {line: 2, new_lot: {code: codigo('OCR'), expires_at: await fecha(200)}, quantity: '500'}]});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const e = (await owner.query('SELECT expires_at::text AS e FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3', [lab, fresa, lote])).rows[0].e;
    assert.equal(e, 'infinity');
  } finally {
    await ajuste('inventario.caducidad', {categorias_sin_caducidad: antes.categorias_sin_caducidad ?? []});
    await ajuste('inventario.compras', {requiere_aprobacion: compras.requiere_aprobacion});
  }
});
