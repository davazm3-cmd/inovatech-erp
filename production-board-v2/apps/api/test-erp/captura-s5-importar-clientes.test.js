import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';
import {maliciosos, libro, valido, filaOk, ENCABEZADO} from '../../../tests/soporte/xlsx-sinteticos.mjs';

// Respuesta 25 del cuestionario de Captura (David, 2026-10-22): importar clientes desde Excel con un filtro que rechace
// archivos con macros, modificados o con código malicioso. Todos los archivos y datos son SINTÉTICOS.
let app, http, S = {};
const lab = config.labId;
const U = '/api/v1/dentistas/clientes/importacion';
const sufijo = randomUUID().slice(0, 6);
const b64 = b => Buffer.from(b).toString('base64');
const cuerpo = (nombre, buf) => ({file_name: nombre, contenido_base64: b64(buf)});
// Fila válida con nombre y código únicos de esta corrida; estado inicial «prospecto» (el que usa el alta de las pruebas).
const fila = (n, extra = {}) => filaOk(`${sufijo}${n}`, {1: 'prospecto', 9: 'centro', ...extra});
const cuenta = async () => Number((await owner.query('SELECT count(*)::int AS n FROM customers WHERE laboratory_id=$1', [lab])).rows[0].n);
const bitacora = async accion => (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action=$2 ORDER BY occurred_at DESC LIMIT 1", [lab, accion])).rows[0]?.data;

before(async () => {
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  for (const u of ['admin', 'recepcion', 'lectura']) S[u] = await sesion(u);
});
after(async () => {await app?.close(); await owner.end();});

test('sin permiso da 403 en plantilla, validación y carga; sin sesión 401', async () => {
  const b = cuerpo('c.xlsx', valido(1));
  assert.equal((await http.get(S.lectura, `${U}/plantilla`)).status, 403);
  assert.equal((await http.post(S.lectura, `${U}/validacion`, b)).status, 403);
  assert.equal((await http.post(S.lectura, U, b)).status, 403);
  assert.equal((await app.inject({url: `${U}/plantilla`})).statusCode, 401);
});

test('la plantilla se descarga como .xlsx válido, con las obligatorias marcadas, y pasa su propio filtro', async () => {
  const r = await app.inject({url: `${U}/plantilla`, headers: {cookie: `innovatech_session=${S.recepcion.token}`}});
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /spreadsheetml\.sheet/);
  assert.match(r.headers['content-disposition'], /plantilla-clientes\.xlsx/);
  assert.equal(r.rawPayload.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('plantilla-clientes.xlsx', r.rawPayload));
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.match(v.body.general_errors.join(), /no tiene clientes/, 'la plantilla vacía se lee, pero no trae clientes');
  const c = await http.post(S.recepcion, U, cuerpo('plantilla-clientes.xlsx', r.rawPayload));
  assert.equal(c.status, 422);
  assert.equal(c.body.code, 'CARGA_INVALIDA');
});

test('cada archivo malicioso da 422 ARCHIVO_RECHAZADO con su motivo, deja bitácora y no crea nada', async () => {
  const antes = await cuenta();
  for (const m of maliciosos()) {
    for (const url of [`${U}/validacion`, U]) {
      const r = await http.post(S.recepcion, url, cuerpo(m.nombre, m.contenido));
      // Los archivos que exceden el tope del cuerpo (5 MiB + base64) pueden cortarse antes por el límite HTTP: también 413.
      if (m.motivo === 'ARCHIVO_GRANDE' && r.status === 413) continue;
      assert.equal(r.status, 422, `${m.nombre} ${url}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'ARCHIVO_RECHAZADO', m.nombre);
      assert.match(r.body.message, new RegExp(`ARCHIVO_RECHAZADO: ${m.motivo}:`), `${m.nombre}: motivo ${m.motivo}, recibido ${r.body.message}`);
    }
    const d = await bitacora('importacion_rechazada');
    assert.ok(d, 'bitácora del rechazo');
    assert.ok(!JSON.stringify(d).includes('PK'), 'la bitácora no guarda el contenido');
  }
  assert.equal(await cuenta(), antes, 'ningún rechazo crea clientes');
});

test('el archivo rechazado no se guarda: la bitácora trae motivo, tamaño y nombre, nunca el contenido', async () => {
  const m = maliciosos().find(x => x.motivo === 'FORMULA');
  await http.post(S.recepcion, U, cuerpo(m.nombre, m.contenido));
  const d = await bitacora('importacion_rechazada');
  assert.equal(d.motivo, 'FORMULA');
  assert.equal(d.archivo, m.nombre);
  assert.equal(d.bytes, String(m.contenido.length));
});

test('vista previa con errores por fila: nombre y código duplicados, zona y estado inválidos; sin efectos', async () => {
  const antes = await cuenta();
  const ex = (await owner.query("SELECT cu.display_name,cp.code FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cp.code IS NOT NULL LIMIT 1", [lab])).rows[0];
  const buf = libro([ENCABEZADO,
    fila(1), fila(2, {2: ex.code}), fila(3, {0: ex.display_name}), fila(4, {9: 'zona-que-no-existe'}), fila(5, {1: 'inventado'}), fila(6, {0: `Clínica sintética ${sufijo}1`, 2: `OTRO-${sufijo}`}), fila(7)]);
  const r = await http.post(S.recepcion, `${U}/validacion`, cuerpo('previa.xlsx', buf));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.summary, {lines: 7, ok: 2, with_errors: 5});
  const porLinea = Object.fromEntries(r.body.lines.map(l => [l.line, l]));
  assert.ok(porLinea[2].ok && porLinea[8].ok);
  assert.match(porLinea[3].errors.join(), /ya existe/);
  assert.match(porLinea[4].errors.join(), /Ya existe un cliente/);
  assert.match(porLinea[5].errors.join(), /zona/);
  assert.ok(porLinea[6].errors.length, 'estado inválido');
  assert.match(porLinea[7].errors.join(), /se repite en el archivo/);
  assert.equal(await cuenta(), antes, 'la vista previa no tiene efectos');
});

test('carga todo o nada: con una fila mala no se crea ninguna; con todas buenas se crean con perfil, contacto, portal y bitácora', async () => {
  const antes = await cuenta();
  const mala = libro([ENCABEZADO, fila(11), fila(12, {1: 'inventado'}), fila(13)]);
  const r1 = await http.post(S.recepcion, U, cuerpo('mala.xlsx', mala));
  assert.equal(r1.status, 422, JSON.stringify(r1.body));
  assert.equal(r1.body.code, 'CARGA_INVALIDA');
  assert.equal(await cuenta(), antes, 'todo o nada');

  const buena = libro([ENCABEZADO, fila(21), fila(22, {2: '', 9: ''}), fila(23, {10: '', 11: '', 12: ''})]);
  const r2 = await http.post(S.recepcion, U, cuerpo('buena.xlsx', buena));
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal(r2.body.creados, '3');
  assert.equal(await cuenta(), antes + 3);
  const filas = (await owner.query(`SELECT cu.display_name,cu.kind,cp.code,cp.status,cp.zone_code,cp.preferred_channels,
      (SELECT count(*)::int FROM customer_contacts k WHERE (k.laboratory_id,k.customer_id)=(cu.laboratory_id,cu.id)) AS contactos,
      (SELECT count(*)::int FROM customer_portal_settings p WHERE (p.laboratory_id,p.customer_id)=(cu.laboratory_id,cu.id)) AS portal
    FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cu.display_name LIKE $2 ORDER BY cu.display_name`, [lab, `Clínica sintética ${sufijo}2%`])).rows;
  assert.equal(filas.length, 3);
  assert.ok(filas.every(f => f.kind === 'clinic' && f.status === 'prospecto' && f.portal === 1));
  assert.deepEqual(filas.map(f => f.contactos), [1, 1, 0]);
  assert.equal(filas[1].code, null);
  assert.equal(filas[1].zone_code, null);
  assert.deepEqual(filas[0].preferred_channels, ['email', 'whatsapp']);
  const n = (await owner.query("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2", [lab, r2.body.operation_id])).rows[0].n;
  assert.ok(n >= 4, 'una auditoría por cliente y una de la importación');
  assert.equal((await bitacora('importacion_clientes')).creados, '3');
});

test('repetir la misma carga ya aplicada no crea de nuevo (nombres existentes) y la misma clave devuelve el mismo recibo', async () => {
  const buf = libro([ENCABEZADO, fila(31)]);
  const key = randomUUID();
  const a = await http.post(S.recepcion, U, cuerpo('uno.xlsx', buf), {key});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const total = await cuenta();
  const b = await http.post(S.recepcion, U, cuerpo('uno.xlsx', buf), {key});
  assert.equal(b.status, 201);
  assert.equal(b.body.operation_id, a.body.operation_id);
  assert.equal(await cuenta(), total);
  const c = await http.post(S.recepcion, U, cuerpo('uno.xlsx', buf));
  assert.equal(c.status, 422, 'con otra clave el nombre ya existe');
});

test('cuerpo inválido: sin base64 o con campos extra da 400', async () => {
  assert.equal((await http.post(S.recepcion, `${U}/validacion`, {file_name: 'x.xlsx', contenido_base64: '***'})).status, 400);
  assert.equal((await http.post(S.recepcion, U, {...cuerpo('x.xlsx', valido(2)), extra: 1})).status, 400);
});
