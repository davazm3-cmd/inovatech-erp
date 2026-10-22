import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden, USERS} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {exigirCatalogoDentalPermitido} from '../src/dental-contract.js';

// Etapa 3 (parte B) de la auditoría técnica del 2026-10-06, sobre PostgreSQL real con los comandos reales:
//  · H-06 (REQ-02; TRV-05 y CLI-05): el CSV de órdenes lleva la columna Paciente solo con `ordenes.exportar_pacientes`.
//  · H-24 (REQ-07, FIN-16 d), DAT-03 y AUD-27: el importe manual solo cuando falta un precio, con motivo y hasta 2 decimales;
//    puede ser 0 (la orden se aprueba sin cargo) y los negativos se rechazan. En producción: precio-importe-manual.test.js (AUD-28).
// Los costos de compra (H-74, R14, R16/R25, R17) están en compras-costos.test.js.
//  · H-75 (SEG-12): nadie se pone el nombre visible de otro usuario activo.
//  · H-23 (FUN-12): fuera de desarrollo no se guarda el catálogo dental de prueba.
// H-26 (REQ-12, configuración pendiente al aprobar) se prueba sobre una instalación real: tests/instalacion-aprobacion.e2e.mjs.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'recepcion', 'tecnico', 'coordinador', 'lectura']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

// Usuario sintético con un rol propio (solo los permisos indicados).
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

// ── H-06 · CSV con el nombre del paciente ───────────────────────────────────────────────────────────────────────────
test('H-06: el CSV de órdenes sale sin la columna Paciente a quien solo lee órdenes y con ella a quien tiene ordenes.exportar_pacientes', async () => {
  const paciente = `Paciente CSV ${sufijo} · SINTÉTICO`;
  await capturarOrden(http, S.recepcion, {patient: paciente});
  const csv = async who => {
    const r = await http.raw(who, {url: '/api/v1/tablero/ordenes.csv'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(String(r.headers['content-type']), /text\/csv/);
    const lineas = String(r.body).replace(/^﻿/, '').split('\r\n');
    return {cabecera: lineas[0].split(','), texto: String(r.body)};
  };
  // Técnico: lee órdenes (ve al paciente en pantalla, CLI-05), pero no exporta su nombre.
  const sin = await csv(S.tecnico);
  assert.equal(sin.cabecera[0], 'Folio');
  assert.ok(!sin.cabecera.includes('Paciente'), sin.cabecera.join(','));
  assert.ok(!sin.texto.includes(paciente), 'el nombre del paciente no viaja en el archivo');
  // Con el permiso (Administración lo tiene de fábrica; un rol propio también lo concede): con la columna.
  for (const who of [S.admin, await usuarioCon('Exporta pacientes', ['ordenes.leer', 'ordenes.exportar_pacientes'])]) {
    const con = await csv(who);
    assert.deepEqual(con.cabecera.slice(0, 3), ['Folio', 'Paciente', 'Dentista']);
    assert.ok(con.texto.includes(paciente));
  }
  // El permiso existe y ningún rol propuesto lo trae (nadie decidió quién más lo recibe de fábrica).
  assert.ok(await uno("SELECT 1 FROM permissions WHERE code='ordenes.exportar_pacientes'"));
  assert.deepEqual(Object.entries(ROLES).filter(([, r]) => r.permisos?.includes('ordenes.exportar_pacientes')), []);
  const deFabrica = (await owner.query(`SELECT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='ordenes.exportar_pacientes' AND r.label=ANY($2::text[])`, [lab, Object.values(ROLES).map(r => r.label)])).rows.map(r => r.label);
  assert.deepEqual(deFabrica.sort(), [ROLES.administracion.label, ROLES.direccion.label].sort(), 'Administración y Dirección (respuesta 42)');
});

// ── H-24 y DAT-03 · Importe manual ──────────────────────────────────────────────────────────────────────────────────
async function paraAprobar(orderId) {
  const d = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  return {d, q, aprobar: (extra, who = S.admin) => http.post(who, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, ...extra})};
}

test('H-24: con todos los precios de lista el importe manual se rechaza (409) y la orden se aprueba con la lista', async () => {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente con precio ${sufijo} · SINTÉTICO`});
  const {q, aprobar} = await paraAprobar(o.orderId);
  assert.deepEqual([q.pricing.missing_prices, q.manual_amount_allowed, q.pending_settings], [[], false, []]);
  let r = await aprobar({manual_amount: '100.00', manual_reason: 'Intento con todos los precios (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'IMPORTE_MANUAL_NO_PERMITIDO'], JSON.stringify(r.body));
  // AUD-27: el importe manual de 0 (sin cargo) también exige que falte un precio.
  r = await aprobar({manual_amount: '0', manual_reason: 'Sin cargo con todos los precios (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'IMPORTE_MANUAL_NO_PERMITIDO'], JSON.stringify(r.body));
  r = await aprobar({});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.amount, q.pricing.total);
  const oa = await uno('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.deepEqual(oa, {amount: q.pricing.total, amount_source: 'lista'});
  const desglose = await uno('SELECT count(*) FILTER (WHERE unit_price IS NOT NULL)::int AS con_precio FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.equal(desglose.con_precio, 1, 'se conserva el desglose de la lista');
});

// Toda variante sembrada tiene precio: el faltante se obtiene retirando el precio de la lista del cliente con el comando real
// (como retiro-precios.test.js) y se restituye al terminar.
async function sinPrecio(fn) {
  const variante = 'Corona de zirconio · EJEMPLO';
  const o = await capturarOrden(http, S.recepcion, {variant: variante, patient: `Paciente sin precio ${sufijo}-${++seq} · SINTÉTICO`});
  const listId = (await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).body.pricing.price_list_id;
  const item = (await uno(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, variante])).id;
  const fila = async () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const antes = await fila();
  const r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar el importe manual (${sufijo})`,
    retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    await fn(o);
  } finally {
    const r2 = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio (${sufijo})`,
      cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await fila()).revision, price: antes.price}]});
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
  }
}

test('H-24, DAT-03 y AUD-27: si falta un precio, el importe manual se acepta con motivo y hasta 2 decimales; negativos y más decimales, 422; acuse, bitácora, orden y cargo coinciden', () => sinPrecio(async o => {
  const {q, aprobar} = await paraAprobar(o.orderId);
  assert.equal(q.manual_amount_allowed, true);
  assert.ok(q.pricing.missing_prices.length > 0, JSON.stringify(q.pricing));
  // AUD-27: más de dos decimales (también 0.004, que no es cero) y los negativos se rechazan con 422, sin aprobar.
  for (const monto of ['1234.565', '0.004', '1.12345', '-1', '-0.01', '-1234.56', '-0']) {
    const r = await aprobar({manual_amount: monto, manual_reason: 'Importe inválido (prueba)'});
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], `${monto}: ${JSON.stringify(r.body)}`);
  }
  // Fuera del formato (signo +, exponente, ceros a la izquierda, más de 12 enteros) sigue siendo 400.
  for (const monto of ['+1', '1e3', '01', '1234567890123']) {
    assert.equal((await aprobar({manual_amount: monto, manual_reason: 'Formato inválido (prueba)'})).status, 400, monto);
  }
  // Sin motivo no se acepta (400), y Coordinación, que revisa pero no ve la economía, no fija importes (403).
  assert.equal((await aprobar({manual_amount: '1234.56'})).status, 400);
  assert.equal((await aprobar({manual_amount: '1234.56', manual_reason: 'Sin economía (prueba)'}, S.coordinador)).status, 403);
  assert.equal((await uno('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).review_status, 'en_revision');
  const r = await aprobar({manual_amount: '1234.56', manual_reason: 'Falta el precio de la variante (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.amount, '1234.56');
  const oa = await uno('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.deepEqual(oa, {amount: '1234.56', amount_source: 'manual'});
  const cargo = await uno("SELECT amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, o.orderId]);
  assert.equal(cargo.amount, '1234.56');
  const bitacora = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='orden_aprobada'", [lab, r.key]);
  assert.deepEqual([bitacora.data.amount, bitacora.data.amount_source, bitacora.data.manual_reason], ['1234.56', 'manual', 'Falta el precio de la variante (prueba)']);
  assert.equal(bitacora.data.sin_precio, 'Corona de zirconio · EJEMPLO (trabajo 1)');
}));

test('AUD-27: si falta un precio, un importe manual de 0 (o 0.00) con motivo aprueba la orden sin cargo; acuse, orden y bitácora con importe y motivo', () => sinPrecio(async o => {
  const otra = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', patient: `Paciente sin precio ${sufijo}-${++seq} · SINTÉTICO`});
  for (const [orderId, monto] of [[o.orderId, '0'], [otra.orderId, '0.00']]) {
    const {q, aprobar} = await paraAprobar(orderId);
    assert.equal(q.manual_amount_allowed, true);
    const motivo = `Trabajo sin cargo mientras falta el precio (prueba ${monto})`;
    const r = await aprobar({manual_amount: monto, manual_reason: motivo});
    assert.equal(r.status, 200, `${monto}: ${JSON.stringify(r.body)}`);
    assert.deepEqual([r.body.amount, r.body.charge_folio, r.body.due_date, r.body.anticipos_aplicados], [monto, null, null, '0'], 'acuse sin cargo');
    const oa = await uno('SELECT review_status,amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
    assert.deepEqual(oa, {review_status: 'revisada_conforme', amount: '0.00', amount_source: 'manual'});
    assert.equal((await uno('SELECT count(*)::int AS n FROM charges WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).n, 0, 'sin cargo');
    const lineas = await uno('SELECT count(*)::int AS n,count(*) FILTER (WHERE unit_price IS NULL AND line_amount IS NULL)::int AS sin_precio FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2',
      [lab, orderId]);
    assert.deepEqual(lineas, {n: 1, sin_precio: 1}, 'el importe manual no se reparte entre las líneas');
    const bitacora = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='orden_aprobada'", [lab, r.key]);
    assert.deepEqual([bitacora.data.amount, bitacora.data.amount_source, bitacora.data.manual_reason, bitacora.data.charge], [monto, 'manual', motivo, null]);
    // El motivo también queda en la revisión de la orden.
    assert.equal((await uno("SELECT observations FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'", [lab, orderId])).observations, motivo);
  }
}));

// ── H-75 · Nombre visible propio ───────────────────────────────────────────────────────────────────────────────────
test('H-75: nadie se pone el nombre visible de otro usuario activo (sin distinguir mayúsculas ni espacios); el suyo y uno libre sí', async () => {
  const a = await usuarioCon('Nombre A', ['ordenes.leer']), b = await usuarioCon('Nombre B', ['ordenes.leer']);
  const nombreA = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, a.user])).display_name;
  const perfil = (who, display_name, expected_revision = '0') => http.post(who, '/api/v1/cuenta/perfil', {expected_revision, display_name});
  for (const intento of [nombreA, `  ${nombreA.toUpperCase()} `, nombreA.replace(/ /g, '   ')]) {
    const r = await perfil(b, intento);
    assert.deepEqual([r.status, r.body.code], [409, 'NOMBRE_EN_USO'], `${intento}: ${JSON.stringify(r.body)}`);
  }
  assert.notEqual((await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, b.user])).display_name, nombreA);
  // El nombre de una cuenta seeded (Recepción) tampoco.
  const recepcion = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, USERS.recepcion])).display_name;
  assert.equal((await perfil(b, recepcion)).body.code, 'NOMBRE_EN_USO');
  // Volver a guardar el nombre propio, o uno libre, sí.
  let r = await perfil(a, nombreA);
  assert.deepEqual([r.status, r.body.changed], [200, false], JSON.stringify(r.body));
  r = await perfil(b, `Nombre libre ${sufijo} · SINTÉTICO`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // El de una cuenta desactivada queda libre.
  await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, a.user]);
  r = await perfil(b, nombreA, r.body.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

// ── H-23 · Catálogo dental de prueba ───────────────────────────────────────────────────────────────────────────────
test('H-23: fuera de desarrollo una orden no se captura ni corrige con el catálogo dental de prueba; en desarrollo sí', () => {
  const dental = {details_schema_version: 'dental-v1/bridge'}, simple = {details_schema_version: 'sin-detalles-v1'};
  assert.throws(() => exigirCatalogoDentalPermitido({environment: 'produccion'}, [simple, dental]),
    e => e.status === 422 && e.code === 'CATALOGO_DENTAL_DE_PRUEBA' && /trabajo 2/.test(e.message));
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido({environment: 'produccion'}, [simple]));
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido({environment: 'desarrollo'}, [dental]));
});
