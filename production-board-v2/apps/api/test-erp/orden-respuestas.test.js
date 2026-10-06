import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';

// Orden de comprobación de los comandos (ERP-DISENO §3): 401 → 403 → 400. Quien no tiene sesión, permiso o un CSRF
// válido no llega a la validación del cuerpo y no conoce su contrato.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['tecnico', 'direccion', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

test('comandos: sin sesión 401, sin permiso o sin CSRF 403 y solo después 400, aunque el cuerpo no cumpla el contrato', async () => {
  const url = '/api/v1/inventario/consumos', malo = {campo_desconocido: true};
  const anonimo = await app.inject({method: 'POST', url, payload: malo, headers: {origin: config.origin, 'idempotency-key': randomUUID()}});
  assert.equal(anonimo.statusCode, 401, anonimo.body);
  const sinPermiso = await http.post(S.direccion, url, malo);
  assert.deepEqual([sinPermiso.status, sinPermiso.body.code], [403, 'NO_AUTORIZADO']);
  const sinCsrf = await http.post(S.tecnico, url, malo, {extraHeaders: {'x-csrf-token': 'no-es-el-token'}});
  assert.deepEqual([sinCsrf.status, sinCsrf.body.code], [403, 'CSRF_INVALIDO']);
  const conPermiso = await http.post(S.tecnico, url, malo);
  assert.deepEqual([conPermiso.status, conPermiso.body.code], [400, 'DATOS_INVALIDOS']);
});

test('rutas propias: la subida de archivos y la corrección de órdenes también responden 401 antes de validar', async () => {
  const subida = await app.inject({method: 'POST', url: '/api/v1/archivos?entidad=NO-VALIDA', payload: Buffer.from('x'),
    headers: {origin: config.origin, 'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal(subida.statusCode, 401, subida.body);
  const correccion = await app.inject({method: 'PATCH', url: `/api/v1/orders/${randomUUID()}`, payload: {cualquier: 'cosa'},
    headers: {origin: config.origin, 'x-order-context': randomUUID(), 'idempotency-key': randomUUID()}});
  assert.equal(correccion.statusCode, 401, correccion.body);
});

test('archivos: sin permiso sobre la entidad dueña, el archivo responde como inexistente (404), sin revelar que existe', async () => {
  const cliente = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0].customer_id;
  const subir = await http.raw(S.recepcion, {method: 'POST', payload: Buffer.from('%PDF-1.4 prueba de permisos\n'),
    url: `/api/v1/archivos?${new URLSearchParams({entidad: 'cliente', id: cliente, nombre: 'permisos.pdf', visibilidad: 'interna'})}`,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal(subir.status, 201, JSON.stringify(subir.body));
  const url = `/api/v1/archivos/${subir.body.attachment_id}/contenido`;
  assert.equal((await http.get(S.recepcion, url)).status, 200);
  const tecnico = await http.get(S.tecnico, url);
  assert.equal(tecnico.status, 404, 'el técnico no lee clientes: igual que si no existiera');
  assert.equal((await http.get(S.tecnico, `/api/v1/archivos/${randomUUID()}/contenido`)).status, 404);
});
