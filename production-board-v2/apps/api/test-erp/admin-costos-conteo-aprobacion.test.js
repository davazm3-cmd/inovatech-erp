import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';

// David, 2026-12-18. Dos reglas, sobre PostgreSQL real con los comandos reales:
//  1. Administración ve todas las funciones del ERP: valor y rotación de Inteligencia y el valor en pesos de Inventarios, sin
//     asignarle el rol «Pagos y costos»; ve la nómina, pero no la aprueba ni la paga (AUD-23). Dirección ve los costos. Almacén
//     sigue sin costos ni Inteligencia.
//  2. Quien cuenta no decide su propio conteo: con cualquier diferencia el conteo queda por aprobar y el servidor rechaza que
//     lo apruebe o lo rechace quien contó o envió, sin interruptor; sin diferencias lo concilia el sistema, no quien contó.
let app, http;
const S = {};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'direccion', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = async (r, msg = '') => {const x = await r; assert.ok([200, 201].includes(x.status), `${msg} ${x.status} ${JSON.stringify(x.body)}`); return x.body;};

test('Administración y Dirección ven valor y rotación sin el rol «Pagos y costos»; Almacén sigue sin costos ni Inteligencia', async () => {
  const rolPagos = (await owner.query("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos'", [config.labId])).rows[0].id;
  const conRol = (await owner.query('SELECT 1 FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=$3', [config.labId, S.admin.user, rolPagos])).rowCount;
  assert.equal(conRol, 0, 'la cuenta de Administración no tiene asignado el rol «Pagos y costos»');
  for (const quien of ['admin', 'direccion']) {
    const intel = await ok(http.get(S[quien], '/api/v1/inteligencia/inventario'), `${quien} inteligencia`);
    const costos = intel.kpis.filter(k => k.economico === 'costos');
    assert.ok(costos.length >= 2, `${quien}: hay indicadores de costos de inventario (${costos.map(k => k.id)})`);
    assert.deepEqual(costos.filter(k => k.estado === 'restringido').map(k => k.id), [], `${quien}: ninguno restringido`);
    const valor = await ok(http.get(S[quien], '/api/v1/inventario/valor'), `${quien} valor`);
    assert.ok(valor.method, `${quien}: el valor en pesos trae su método de costeo`);
  }
  // Administración ve la nómina con montos, pero no la aprueba ni la paga (David, 2026-12-18; AUD-23).
  const caps = new Set((await ok(http.get(S.admin, '/api/v1/session'))).lab_capabilities);
  assert.deepEqual(['nomina.leer', 'nomina.aprobar', 'nomina.pagar'].map(p => caps.has(p)), [true, false, false]);
  assert.equal((await http.get(S.admin, '/api/v1/nomina/periodos')).status, 200);
  assert.equal((await http.get(S.almacen, '/api/v1/inventario/valor')).status, 403, 'Almacén no ve el valor en pesos');
  assert.equal((await http.get(S.almacen, '/api/v1/inteligencia/inventario')).status, 403, 'Almacén no entra a Inteligencia');
});

// Un lote con existencia en un solo almacén, sin conteo en curso.
async function lote() {
  const [p] = (await owner.query(`SELECT b.lot_id,b.warehouse_id,b.on_hand::text AS saldo FROM stock_balances b
    JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id) JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
    JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
    WHERE b.laboratory_id=$1 AND b.on_hand>=2 AND b.on_hand=trunc(b.on_hand) AND w.active AND s.active
      AND NOT EXISTS(SELECT 1 FROM inventory_count_lines x JOIN inventory_counts k ON (k.laboratory_id,k.id)=(x.laboratory_id,x.count_id)
        WHERE x.laboratory_id=b.laboratory_id AND x.lot_id=b.lot_id AND k.status IN ('abierto','en_revision'))
      AND NOT EXISTS(SELECT 1 FROM inventory_open_units u WHERE u.laboratory_id=b.laboratory_id AND u.lot_id=b.lot_id AND u.status='abierta')
    ORDER BY l.code LIMIT 1`, [config.labId])).rows;
  assert.ok(p, 'la semilla tiene un lote con existencia y sin conteo en curso');
  return p;
}
// Almacén abre, cuenta y envía un conteo por lote con la cantidad dada; devuelve el recibo del envío.
async function contarYEnviar(p, contado) {
  const k = await ok(http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: p.warehouse_id, scope: 'lote', lot_id: p.lot_id, notes: 'Prueba automatizada (sintético)'}), 'abrir');
  let det = await ok(http.get(S.almacen, `/api/v1/inventario/conteos/${k.count_id}`));
  await ok(http.post(S.almacen, `/api/v1/inventario/conteos/${k.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: contado}]}), 'contar');
  det = await ok(http.get(S.almacen, `/api/v1/inventario/conteos/${k.count_id}`));
  return ok(http.post(S.almacen, `/api/v1/inventario/conteos/${k.count_id}/envio`, {expected_revision: det.revision}), 'enviar');
}
const decidir = async (s, id, decision) => {
  const det = await ok(http.get(s, `/api/v1/inventario/conteos/${id}`));
  return http.post(s, `/api/v1/inventario/conteos/${id}/decision`, {expected_revision: det.revision, decision, note: `Prueba automatizada: ${decision} (sintético)`});
};
const saldo = async p => (await owner.query('SELECT on_hand::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3',
  [config.labId, p.lot_id, p.warehouse_id])).rows[0].q;

test('con diferencia, el conteo queda por aprobar y quien contó no lo decide; lo decide otra persona', async () => {
  // Aunque la política vieja tenga tolerancia o «aprueba otra persona» apagada, ya no aplican a conteos.
  const p = await lote();
  const menos = String(Number(p.saldo) - 1);
  const env = await contarYEnviar(p, menos);
  assert.equal(env.status, 'en_revision', 'cualquier diferencia queda por aprobar');
  assert.equal(env.adjustments, 0, 'nada se ajusta al enviar');
  assert.equal(await saldo(p), p.saldo, 'el saldo no cambia hasta que se aprueba');
  for (const decision of ['aprobar', 'rechazar']) {
    const r = await decidir(S.almacen, env.count_id, decision);
    assert.equal(r.status, 409, `quien contó no puede ${decision}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'APROBADOR_DISTINTO');
  }
  // Otra persona rechaza: sin ajuste.
  const rech = await decidir(S.admin, env.count_id, 'rechazar');
  assert.equal(rech.status, 200, JSON.stringify(rech.body));
  assert.equal(await saldo(p), p.saldo);
  // Otro conteo con la misma diferencia: otra persona lo aprueba y se aplica el ajuste; después se repone con un tercero.
  const env2 = await contarYEnviar(p, menos);
  const apr = await decidir(S.admin, env2.count_id, 'aprobar');
  assert.equal(apr.status, 200, JSON.stringify(apr.body));
  assert.equal(apr.body.adjustments, 1);
  assert.equal(Number(await saldo(p)), Number(p.saldo) - 1);
  const det = await ok(http.get(S.admin, `/api/v1/inventario/conteos/${env2.count_id}`));
  assert.equal(det.decided_auto, false, 'la decisión es de una persona');
  const env3 = await contarYEnviar(p, p.saldo);
  assert.equal((await decidir(S.admin, env3.count_id, 'aprobar')).status, 200);
  assert.equal(Number(await saldo(p)), Number(p.saldo), 'repuesto');
});

test('sin diferencias, lo concilia el sistema: no queda «decidido por» quien contó', async () => {
  const p = await lote();
  const env = await contarYEnviar(p, p.saldo);
  assert.equal(env.status, 'aprobado');
  const det = await ok(http.get(S.almacen, `/api/v1/inventario/conteos/${env.count_id}`));
  assert.equal(det.decided_auto, true, 'conciliación automática');
  assert.notEqual(det.decided_by, det.submitted_by, 'no lo decide quien lo envió');
  assert.match(det.decision_note, /Conciliado automáticamente por el sistema/);
  const lista = await ok(http.get(S.almacen, '/api/v1/inventario/conteos'));
  assert.equal(lista.items.find(k => k.id === env.count_id)?.decided_auto, true, 'la lista también lo marca');
});

test('quien contó tampoco decide si otra persona volvió a registrar sus líneas y envió el conteo', async () => {
  const p = await lote();
  const menos = String(Number(p.saldo) - 1);
  // Almacén abre y cuenta; Administración vuelve a registrar la línea y envía.
  const k = await ok(http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: p.warehouse_id, scope: 'lote', lot_id: p.lot_id, notes: 'Prueba automatizada (sintético)'}));
  let det = await ok(http.get(S.almacen, `/api/v1/inventario/conteos/${k.count_id}`));
  await ok(http.post(S.almacen, `/api/v1/inventario/conteos/${k.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: menos}]}));
  det = await ok(http.get(S.admin, `/api/v1/inventario/conteos/${k.count_id}`));
  await ok(http.post(S.admin, `/api/v1/inventario/conteos/${k.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: menos}]}));
  det = await ok(http.get(S.admin, `/api/v1/inventario/conteos/${k.count_id}`));
  const env = await ok(http.post(S.admin, `/api/v1/inventario/conteos/${k.count_id}/envio`, {expected_revision: det.revision}));
  assert.equal(env.status, 'en_revision');
  for (const s of [S.almacen, S.admin]) {
    const r = await decidir(s, k.count_id, 'aprobar');
    assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO'], JSON.stringify(r.body));
  }
  // Una tercera persona lo rechaza: sin ajuste.
  const r = await decidir(S.direccion, k.count_id, 'rechazar');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await saldo(p), p.saldo);
});

test('la política de conteos guarda solo el conteo ciego: las claves viejas se descartan al guardar', async () => {
  const url = '/api/v1/configuracion/ajustes/inventario.conteos';
  const cur = await ok(http.get(S.admin, url));
  const r = await ok(http.post(S.admin, url, {expected_revision: cur.revision, payload: {...cur.payload, aprobador_distinto: false, tolerancia_pct: 100, requiere_aprobacion: false},
    reason: 'Prueba automatizada: claves viejas (sintético)'}));
  const guardada = (await owner.query('SELECT payload FROM settings_versions WHERE laboratory_id=$1 AND scope=$2 AND revision=$3', [config.labId, 'inventario.conteos', r.revision])).rows[0].payload;
  assert.deepEqual(guardada, {conteo_ciego: cur.payload.conteo_ciego});
});
