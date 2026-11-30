import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, USERS} from './helpers.js';
import {accesoDe, accesoValido} from '../src/comun.js';

// A3 (auditoría a6d120d): negar por defecto. Toda ruta /api y /auth declara config.acceso (permisos, sesión o pública);
// una ruta sin declarar responde 403 y la API deja la línea «ruta_sin_permiso_declarado». Cada petición se registra con
// el usuario (si hay sesión) y la IP de origen.
after(async () => {await owner.end();});

test('todas las rutas registradas de /api y /auth declaran su acceso', async () => {
  const app = await nuevaApp();
  try {
    await app.ready();
    const rutas = app.rutasAcceso;
    assert.ok(rutas.length > 200, `se registraron ${rutas.length} rutas`);
    const sinDeclarar = rutas.filter(r => r.acceso === null).map(r => `${r.metodo} ${r.ruta}`);
    assert.deepEqual(sinDeclarar, [], `rutas sin acceso declarado:\n${sinDeclarar.join('\n')}`);
    // Las públicas son pocas y explícitas: cualquier pública nueva tiene que agregarse aquí a propósito.
    const publicas = [...new Set(rutas.filter(r => r.acceso.publica).map(r => r.ruta))].sort();
    assert.deepEqual(publicas, ['/api/v1/entorno', '/api/v1/salud', '/api/v1/version',
      '/auth/callback', '/auth/invitacion', '/auth/login', '/auth/salir'].sort());
  } finally {
    await app.close();
  }
});

test('una ruta sin acceso declarado responde 403 y queda registrada; la declarada responde', async () => {
  const lineas = [];
  const app = await nuevaApp({registro: l => lineas.push(l)});
  try {
    app.get('/api/v1/prueba-a3-sin-declarar', async () => ({ok: true}));
    app.post('/api/v1/prueba-a3-sin-declarar', async () => ({ok: true}));
    app.get('/api/v1/prueba-a3-declarada', {config: {acceso: {publica: 'prueba'}}}, async () => ({ok: true}));
    // Una declaración vacía o con dos clases no cuenta como declarada.
    app.get('/api/v1/prueba-a3-vacia', {config: {acceso: {permisos: []}}}, async () => ({ok: true}));
    app.get('/api/v1/prueba-a3-doble', {config: {acceso: {publica: 'x', sesion: 'y'}}}, async () => ({ok: true}));
    await app.ready();
    const http = cliente(app), s = await sesion('coordinador');
    for (const url of ['/api/v1/prueba-a3-sin-declarar', '/api/v1/prueba-a3-vacia', '/api/v1/prueba-a3-doble']) {
      const r = await http.get(s, url);
      assert.equal(r.status, 403, url);
      assert.equal(r.body.code, 'RUTA_NO_DECLARADA', url);
    }
    const p = await http.post(s, '/api/v1/prueba-a3-sin-declarar', {});
    assert.equal(p.status, 403);
    assert.equal(p.body.code, 'RUTA_NO_DECLARADA');
    assert.equal((await http.get(s, '/api/v1/prueba-a3-declarada')).status, 200);
    const avisos = lineas.filter(l => l.evento === 'ruta_sin_permiso_declarado');
    assert.equal(avisos.length, 4, JSON.stringify(avisos));
    assert.equal(avisos[0].ruta, '/api/v1/prueba-a3-sin-declarar');
    assert.equal(avisos[0].estado, 403);
    assert.equal(avisos[0].user_id, USERS.coordinador);
  } finally {
    await app.close();
  }
});

test('cada petición se registra con el usuario de la sesión y la IP de origen, sin cookies', async () => {
  const lineas = [];
  const app = await nuevaApp({registro: l => lineas.push(l)});
  try {
    await app.ready();
    const http = cliente(app), s = await sesion('coordinador');
    const r = await http.raw(s, {url: '/api/v1/session', headers: {'x-real-ip': '203.0.113.7'}});
    assert.equal(r.status, 200);
    const linea = lineas.find(l => l.evento === 'peticion' && l.ruta === '/api/v1/session');
    assert.ok(linea, JSON.stringify(lineas));
    assert.equal(linea.user_id, USERS.coordinador);
    assert.equal(linea.ip, '203.0.113.7');
    assert.ok(!JSON.stringify(linea).includes(s.token), 'la línea no lleva la cookie');
    // Sin sesión: user_id nulo; una cabecera que no es IP no se copia al registro.
    lineas.length = 0;
    await app.inject({url: '/api/v1/salud', headers: {'x-real-ip': '<script>'}});
    const salud = lineas.find(l => l.evento === 'peticion' && l.ruta === '/api/v1/salud');
    assert.equal(salud.user_id, null);
    assert.notEqual(salud.ip, '<script>');
  } finally {
    await app.close();
  }
});

test('readRoute y commandRoute declaran bien el acceso con permisos en texto, en lista, en función o nulos', () => {
  for (const p of ['ordenes.ver', ['ordenes.ver', 'ordenes.crear'], () => ['ordenes.ver'], null]) {
    assert.ok(accesoValido(accesoDe(p, 'regla')), String(p));
  }
  assert.equal(typeof accesoDe(() => [], 'regla').permisos, 'function');
});

// Ronda de seguridad de A3 (David, 2026-11-28): declarar permisos o sesión exige una sesión vigente antes del manejador.
test('una ruta con permisos o sesión declarados exige sesión aunque su manejador olvide authFor', async () => {
  const app = await nuevaApp();
  try {
    app.get('/api/v1/prueba-a3-sesion-olvidada', {config: {acceso: {sesion: 'prueba'}}}, async () => ({ok: true}));
    app.get('/api/v1/prueba-a3-permisos-olvidados', {config: {acceso: {permisos: ['ordenes.leer']}}}, async () => ({ok: true}));
    await app.ready();
    const http = cliente(app), s = await sesion('coordinador');
    for (const url of ['/api/v1/prueba-a3-sesion-olvidada', '/api/v1/prueba-a3-permisos-olvidados']) {
      const sin = await app.inject({url});
      assert.equal(sin.statusCode, 401, url);
      assert.equal(sin.json().code, 'SESION_REQUERIDA', url);
      const vencida = await app.inject({url, cookies: {innovatech_session: 'no-existe'}});
      assert.equal(vencida.statusCode, 401, url);
      assert.equal((await http.get(s, url)).status, 200, url);
    }
    // /auth/logout no pasa por el gancho global de /api: la sesión la valida el de la ruta.
    const logout = await app.inject({method: 'POST', url: '/auth/logout', cookies: {innovatech_session: 'no-existe'}});
    assert.equal(logout.statusCode, 401);
    assert.equal(logout.json().code, 'SESION_REQUERIDA');
  } finally {
    await app.close();
  }
});

test('sin cookie, toda ruta registrada que no sea pública responde 401', async () => {
  const app = await nuevaApp();
  try {
    await app.ready();
    const abiertas = [];
    // Las HEAD que Fastify deriva de cada GET también pasan por el recorrido.
    assert.ok(app.rutasAcceso.some(r => r.metodo === 'HEAD' && !r.acceso?.publica), 'rutasAcceso no lista HEAD');
    for (const {metodo, ruta, acceso} of app.rutasAcceso) {
      if (acceso?.publica) continue;
      const url = ruta.replace(/:[A-Za-z_]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*$/, 'x');
      const r = await app.inject({method: metodo, url, payload: ['GET', 'HEAD'].includes(metodo) ? undefined : {}});
      if (r.statusCode !== 401) abiertas.push(`${metodo} ${ruta} → ${r.statusCode}`);
    }
    assert.deepEqual(abiertas, [], abiertas.join('\n'));
  } finally {
    await app.close();
  }
});
