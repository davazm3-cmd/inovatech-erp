import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {owner, sesion, nuevaApp, config} from './helpers.js';
import {createApp} from '../src/app.js';
import {proveedorOidc} from '../src/oidc.js';
import {readMigrations, verificarVersionEsquema} from '../src/database-identity.js';
import {digest} from '../src/security.js';
import {poolRuntime} from '../src/conexiones.js';

// Etapa 4 de la auditoría (operación): proveedor OIDC diferido (H-17), registro de operación y de seguridad (H-18,
// OPE-08), salud (OPE-09), subida autenticada antes del cuerpo (H-32), cabeceras (H-33), salir cierra la sesión local
// (SEG-09) y versión del esquema (H-29).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const abiertas = [];
const abrir = async (cfg = config, opciones = {}) => {const a = await createApp(cfg, opciones); abiertas.push(a); return a;};
after(async () => {for (const a of abiertas) await a.close(); await owner.end();});
const con = s => ({cookie: `innovatech_session=${s.token}`});

test('H-17 · sin proveedor OIDC la API arranca: la sesión vigente funciona y /auth/login responde 503 con código', async () => {
  const lineas = [];
  // Emisor en un puerto local sin servicio (nadie escucha en el 9 de 127.0.0.1).
  const sinProveedor = {...config, issuer: 'http://127.0.0.1:9/realms/innovatech-local', oidcTimeoutSegundos: 2};
  const t0 = Date.now();
  const app = await abrir(sinProveedor, {registro: l => lineas.push(l)});
  assert.ok(Date.now() - t0 < 5000, 'createApp no espera al proveedor');
  const s = await sesion('tecnico');
  const ses = await app.inject({url: '/api/v1/session', headers: con(s)});
  assert.equal(ses.statusCode, 200, ses.body);
  const login = await app.inject({url: '/auth/login'});
  assert.deepEqual([login.statusCode, login.json().code], [503, 'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE']);
  assert.match(login.json().request_id, UUID);
  const nav = await app.inject({url: '/auth/login', headers: {accept: 'text/html', 'sec-fetch-mode': 'navigate'}});
  assert.equal(nav.statusCode, 503);
  assert.ok(nav.body.includes('El servicio de inicio de sesión no responde'));
  const salud = await app.inject({url: '/api/v1/salud'});
  assert.deepEqual([salud.statusCode, salud.json()], [200, {estado: 'ok', base: 'ok', proveedor_identidad: 'no_disponible'}]);
  assert.ok(lineas.some(l => l.evento === 'proveedor_identidad_no_disponible'), 'el fallo de descubrimiento queda en el registro');
  // Salir sin proveedor: la sesión local se cierra igual y se vuelve al inicio.
  const salir = await app.inject({method: 'POST', url: '/auth/salir', headers: {...con(s), origin: config.origin, 'x-csrf-token': s.csrf}});
  assert.deepEqual([salir.statusCode, salir.json()], [200, {url: '/'}]);
  assert.equal((await app.inject({url: '/api/v1/session', headers: con(s)})).statusCode, 401);
});

test('H-17 · el descubrimiento se reintenta y se recupera solo, con tiempo de espera', async () => {
  // Emisor local (puerto efímero) que primero falla y después publica sus metadatos.
  let disponible = false, consultas = 0;
  const srv = createServer((req, res) => {
    consultas++;
    if (!disponible) {res.writeHead(503).end(); return;}
    const base = `http://127.0.0.1:${srv.address().port}/realms/prueba`;
    res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify({issuer: base, authorization_endpoint: `${base}/auth`,
      token_endpoint: `${base}/token`, jwks_uri: `${base}/certs`, end_session_endpoint: `${base}/logout`, response_types_supported: ['code'],
      subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256']}));
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  try {
    const p = proveedorOidc({...config, issuer: `http://127.0.0.1:${srv.address().port}/realms/prueba`, oidcTimeoutSegundos: 2});
    await assert.rejects(p.obtener(), e => e.code === 'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE' && e.status === 503);
    p.calentar();
    disponible = true;
    const t0 = Date.now();
    while (!p.actual() && Date.now() - t0 < 8000) await new Promise(r => setTimeout(r, 100));
    assert.ok(p.actual(), 'el reintento de fondo descubre al proveedor cuando vuelve');
    assert.ok((await p.obtener()) === p.actual());
    assert.ok(consultas >= 2);
    p.cerrar();
  } finally {srv.close();}
});

test('H-18 · una línea JSON por petición y por cada rechazo de seguridad, sin cookies ni cuerpo; OPE-08 · request_id único', async () => {
  const lineas = [];
  const app = await abrir(config, {registro: l => lineas.push(l)});
  const s = await sesion('tecnico'), adm = await sesion('admin');
  await app.inject({url: '/api/v1/session?q=secreto'});
  await app.inject({url: '/api/v1/configuracion/usuarios', headers: con(s)});
  await app.inject({method: 'POST', url: '/api/v1/configuracion/sedes', payload: {code: 'x', display_name: 'x'},
    headers: {...con(adm), origin: 'http://evil.example', 'x-csrf-token': adm.csrf, 'idempotency-key': randomUUID()}});
  await app.inject({url: '/api/v1/entorno'});
  const evento = e => lineas.filter(l => l.evento === e);
  assert.equal(evento('sesion_rechazada').length, 1);
  assert.deepEqual([evento('permiso_rechazado')[0].codigo, evento('permiso_rechazado')[0].ruta], ['NO_AUTORIZADO', '/api/v1/configuracion/usuarios']);
  assert.equal(evento('csrf_rechazado').length, 1);
  const peticiones = evento('peticion');
  assert.equal(peticiones.length, 4);
  for (const l of peticiones) {
    assert.match(l.request_id, UUID);
    assert.ok(typeof l.duracion_ms === 'number' && l.estado >= 200 && l.metodo && l.momento);
  }
  assert.deepEqual(peticiones.map(l => [l.ruta, l.estado]), [['/api/v1/session', 401], ['/api/v1/configuracion/usuarios', 403], ['/api/v1/configuracion/sedes', 403], ['/api/v1/entorno', 200]]);
  const texto = JSON.stringify(lineas);
  for (const prohibido of [s.token, s.csrf, adm.token, adm.csrf, 'secreto', 'evil.example']) assert.ok(!texto.includes(prohibido), `sin «${prohibido}» en el registro`);
  // Dos arranques (o dos réplicas) no repiten identificadores.
  const otra = await abrir(config);
  const ids = new Set();
  for (const a of [app, otra]) for (let i = 0; i < 3; i++) ids.add((await a.inject({url: '/api/v1/session'})).json().request_id);
  assert.equal(ids.size, 6);
});

test('OPE-09 · salud: 200 con la base, 503 si no responde a tiempo, sin sesión ni datos', async () => {
  const app = await abrir({...config, db: {...config.db, max: 1}});
  assert.deepEqual((await app.inject({url: '/api/v1/salud'})).json().estado, 'ok');
  // La única conexión de esta app queda esperando un bloqueo: la salud no consigue conexión en 2 s y responde 503.
  const s = await sesion('tecnico');
  const bloqueo = await owner.connect();
  try {
    await bloqueo.query('BEGIN');
    await bloqueo.query('SELECT 1 FROM sessions WHERE token_hash=$1 FOR UPDATE', [digest(s.token)]);
    const colgada = app.inject({url: '/api/v1/session', headers: con(s)});
    await new Promise(r => setTimeout(r, 200));
    const salud = await app.inject({url: '/api/v1/salud'});
    assert.deepEqual([salud.statusCode, salud.json().code], [503, 'BASE_NO_DISPONIBLE']);
    assert.deepEqual(Object.keys(salud.json()).sort(), ['code', 'message', 'request_id']);
    await bloqueo.query('ROLLBACK');
    assert.equal((await colgada).statusCode, 200);
  } finally {bloqueo.release();}
});

test('H-32 · sin sesión, la subida de 50 MiB responde 401 sin leer el cuerpo', async () => {
  const app = await nuevaApp();
  abiertas.push(app);
  const MIB = 1024 * 1024;
  let entregados = 0;
  const cuerpo = () => new Readable({read() {
    if (entregados >= 50 * MIB) {this.push(null); return;}
    entregados += MIB;
    this.push(Buffer.alloc(MIB));
  }});
  const r = await app.inject({method: 'POST', url: '/api/v1/archivos?entidad=orden&id=00000000-0000-4000-8000-000000000000&nombre=a.png&visibilidad=interna',
    payload: cuerpo(), headers: {'content-type': 'application/octet-stream', 'content-length': String(50 * MIB)}});
  assert.deepEqual([r.statusCode, r.json().code], [401, 'SESION_REQUERIDA']);
  assert.ok(entregados <= 2 * MIB, `el analizador no leyó el cuerpo (entregados ${entregados} bytes)`);
  // Con sesión pero de otro origen: 403 CSRF, también antes del cuerpo.
  entregados = 0;
  const s = await sesion('admin');
  const csrf = await app.inject({method: 'POST', url: '/api/v1/archivos?entidad=orden&id=00000000-0000-4000-8000-000000000000&nombre=a.png&visibilidad=interna',
    payload: cuerpo(), headers: {...con(s), origin: 'http://evil.example', 'x-csrf-token': s.csrf, 'idempotency-key': randomUUID(), 'content-type': 'application/octet-stream', 'content-length': String(50 * MIB)}});
  assert.deepEqual([csrf.statusCode, csrf.json().code], [403, 'CSRF_INVALIDO']);
  assert.ok(entregados <= 2 * MIB, `sin leer el cuerpo (entregados ${entregados} bytes)`);
});

test('229 · la clase «operacional» ya no existe: subir con ella es dato inválido', async () => {
  // Entidad sin preautorización por orden: la petición llega a validar la clase.
  const app = await nuevaApp();
  const s = await sesion('admin');
  const r = await app.inject({method: 'POST', url: `/api/v1/archivos?entidad=envio&id=${randomUUID()}&nombre=a.png&visibilidad=operacional`,
    payload: Buffer.from('x'), headers: {...con(s), origin: config.origin, 'x-csrf-token': s.csrf, 'idempotency-key': randomUUID(), 'content-type': 'application/octet-stream'}});
  assert.deepEqual([r.statusCode, r.json().code], [400, 'DATOS_INVALIDOS']);
});

test('H-33 · cabeceras de seguridad en las respuestas de la API (HSTS solo en producción)', async () => {
  const app = await nuevaApp();
  abiertas.push(app);
  for (const url of ['/api/v1/entorno', '/api/v1/session', '/auth/callback']) {
    const r = await app.inject({url});
    assert.match(r.headers['content-security-policy'], /frame-ancestors 'none'/, url);
    assert.equal(r.headers['x-frame-options'], 'DENY', url);
    assert.equal(r.headers['referrer-policy'], 'no-referrer', url);
    assert.equal(r.headers['x-content-type-options'], 'nosniff', url);
    assert.equal(r.headers['cross-origin-resource-policy'], 'same-origin', url);
    assert.equal(r.headers['strict-transport-security'], undefined, `${url}: sin HSTS en desarrollo (http local)`);
  }
});

test('SEG-09 · POST /auth/salir exige CSRF y cierra la sesión local; el GET ya no la revoca', async () => {
  const app = await nuevaApp();
  abiertas.push(app);
  const s = await sesion('tecnico');
  assert.equal((await app.inject({url: '/api/v1/session', headers: con(s)})).statusCode, 200);
  // Sin Origin ni token, o desde otro origen: 403 y la sesión sigue viva.
  assert.equal((await app.inject({method: 'POST', url: '/auth/salir'})).statusCode, 401, 'sin cookie: 401');
  const sin = await app.inject({method: 'POST', url: '/auth/salir', headers: con(s)});
  assert.deepEqual([sin.statusCode, sin.json().code], [403, 'CSRF_INVALIDO']);
  const ajeno = await app.inject({method: 'POST', url: '/auth/salir', headers: {...con(s), origin: 'http://evil.example', 'x-csrf-token': s.csrf}});
  assert.deepEqual([ajeno.statusCode, ajeno.json().code], [403, 'CSRF_INVALIDO']);
  // El GET no cambia estado: redirige a la pantalla de cierre del proveedor y la cookie sigue sirviendo.
  const get = await app.inject({url: '/auth/salir', headers: con(s)});
  assert.equal(get.statusCode, 302);
  assert.doesNotMatch(String(get.headers['set-cookie'] ?? ''), /innovatech_session=;/);
  assert.equal((await app.inject({url: '/api/v1/session', headers: con(s)})).statusCode, 200, 'el GET no revoca');
  assert.equal((await owner.query('SELECT revoked FROM sessions WHERE token_hash=$1', [digest(s.token)])).rows[0].revoked, false);
  // Con CSRF cierra la sesión y entrega la dirección del proveedor.
  const salir = await app.inject({method: 'POST', url: '/auth/salir', headers: {...con(s), origin: config.origin, 'x-csrf-token': s.csrf}});
  assert.equal(salir.statusCode, 200);
  assert.equal(typeof salir.json().url, 'string');
  assert.match(String(salir.headers['set-cookie']), /innovatech_session=;/);
  assert.equal((await app.inject({url: '/api/v1/session', headers: con(s)})).statusCode, 401, 'la cookie anterior ya no sirve');
  assert.equal((await owner.query('SELECT revoked FROM sessions WHERE token_hash=$1', [digest(s.token)])).rows[0].revoked, true);
});

test('H-29 · la API exige exactamente las migraciones de su código y el runtime solo lee esa lista', async () => {
  const runtime = poolRuntime(config, {max: 1});
  try {
    const migraciones = await readMigrations();
    assert.deepEqual(await verificarVersionEsquema(runtime, migraciones), {aplicadas: migraciones.length, ultima: migraciones.at(-1).name});
    await assert.rejects(verificarVersionEsquema(runtime, [...migraciones, {name: '999_futura.sql', sha256: 'x'}]), /^Error: ESQUEMA_PENDIENTE: faltan 1 migración\(es\) en la base \(999_futura\.sql\)/);
    await assert.rejects(verificarVersionEsquema(runtime, migraciones.slice(0, -1)), /ESQUEMA_MAS_NUEVO/);
    const alterada = migraciones.map((m, i) => (i === 3 ? {...m, sha256: '0'.repeat(64)} : m));
    await assert.rejects(verificarVersionEsquema(runtime, alterada), /ESQUEMA_INCOMPATIBLE/);
    await assert.rejects(runtime.query('SELECT * FROM schema_migrations'), e => e.code === '42501');
  } finally {await runtime.end();}
});
