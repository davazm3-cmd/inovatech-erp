import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Bloque E (docs/ERP-PENDIENTES.md, IMP-04): retirar un precio de una lista (POST /api/v1/configuracion/precios/retiro,
// `retirarPrecio`) sobre PostgreSQL real. Es un retiro lógico con motivo y auditoría. La cotización lo trata como
// faltante, y capturar de nuevo un importe lo reactiva.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['recepcion', 'coordinador', 'finanzas', 'admin', 'tecnico']) S[u] = await sesion(u);
  // Usuario de prueba que gestiona la configuración pero no ve importes.
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `Configurador ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `Configuración sin economía ${sufijo}`]);
  for (const p of ['configuracion.leer', 'configuracion.gestionar']) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  S.configurador = await sesion(uid);
});
after(async () => {await app.close(); await owner.end();});

const operaciones = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;

test('retirar precio: gestionar y ver importes; motivo; retiro lógico; la cotización lo trata como faltante; capturarlo de nuevo lo reactiva', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', patient: `Paciente ${sufijo} · SINTÉTICO`});
  let cot = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  assert.ok(cot.pricing.total, 'la variante tiene precio en la lista del cliente');
  const listId = cot.pricing.price_list_id;
  const [{id: itemId}] = (await owner.query(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`, [lab])).rows;
  const fila = async () => (await owner.query(`SELECT price::text AS price,revision::text AS revision,retired_at,retired_by,retire_reason,retire_operation_id
    FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3`, [lab, listId, itemId])).rows[0];
  const antes = await fila();
  const body = {reason: `Variante descontinuada en esta lista (prueba ${sufijo})`, retiros: [{price_list_id: listId, catalog_item_id: itemId, expected_revision: antes.revision}]};

  // Denegados: sin gestionar la configuración, o sin ver importes. 403 antes de reservar la operación y nada cambia.
  for (const quien of [S.tecnico, S.coordinador, S.finanzas, S.configurador]) {
    const r = await http.post(quien, '/api/v1/configuracion/precios/retiro', body);
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(await operaciones(r.key), 0);
  }
  let r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {...body, reason: ' '});
  assert.equal(r.status, 400, 'motivo obligatorio');
  r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {...body, retiros: [{...body.retiros[0], expected_revision: '999'}]});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  assert.deepEqual(await fila(), antes);

  // Permitido: la fila queda, con quién, cuándo, por qué y con qué operación; la revisión sube 1 y el importe no cambia.
  r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.retirados, '1');
  const retirada = await fila();
  assert.equal(retirada.price, antes.price);
  assert.equal(retirada.revision, String(Number(antes.revision) + 1));
  assert.ok(retirada.retired_at);
  assert.deepEqual([retirada.retired_by, retirada.retire_reason, retirada.retire_operation_id], [S.admin.user, body.reason, r.key]);
  const [aud] = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='precio_retirado'", [lab, r.key])).rows;
  assert.deepEqual([aud.data.antes, aud.data.motivo], [antes.price, body.reason]);
  r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {...body, retiros: [{...body.retiros[0], expected_revision: retirada.revision}]});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'PRECIO_RETIRADO');

  // La matriz lo muestra aparte (retirado, con su motivo) y la lista ya no lo cuenta.
  const matriz = (await http.get(S.admin, '/api/v1/configuracion/precios')).body;
  const variante = matriz.variantes.find(v => v.catalog_item_id === itemId);
  assert.equal(variante.precios[listId], undefined);
  assert.deepEqual([variante.retirados[listId].reason, variante.retirados[listId].revision], [body.reason, retirada.revision]);

  // Cotización: faltante. Sin importe manual la aprobación se rechaza; con importe manual y motivo, procede.
  cot = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  assert.equal(cot.pricing.total, null);
  assert.deepEqual(cot.pricing.missing_prices.map(m => m.display_name), ['Corona de zirconio · EJEMPLO']);
  const d = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).body;
  r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: cot.suggested_committed_due_date});
  assert.equal(r.body.code, 'PRECIOS_PENDIENTES');
  r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: cot.suggested_committed_due_date,
    manual_amount: '1500.00', manual_reason: 'Precio acordado mientras se actualiza la lista (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [oa] = (await owner.query('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows;
  assert.deepEqual(oa, {amount: '1500.00', amount_source: 'manual'});

  // Capturar de nuevo un importe (aunque sea el mismo) lo reactiva, con su auditoría.
  r = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Vuelve a la lista (prueba)', cambios: [{price_list_id: listId, catalog_item_id: itemId,
    expected_revision: retirada.revision, price: antes.price}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.aplicados, '1');
  const reactivada = await fila();
  assert.deepEqual([reactivada.price, reactivada.retired_at, reactivada.retire_reason], [antes.price, null, null]);
  const [aud2] = (await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2", [lab, r.key])).rows;
  assert.equal(aud2.action, 'precio_reactivado');
  const otra = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', patient: `Paciente ${sufijo} B · SINTÉTICO`});
  cot = (await http.get(S.admin, `/api/v1/tablero/ordenes/${otra.orderId}/cotizacion`)).body;
  assert.ok(cot.pricing.total, 'vuelve a cotizar');
});
