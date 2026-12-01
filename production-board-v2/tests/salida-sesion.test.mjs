// Salir (DV-1130-02): cerrarSesionYProveedor distingue sesión cerrada, sesión ya vencida y fallo (que lanza), y reintenta
// una vez ante un 403 con el token vigente. También el mensaje de describeError ante un 429 del proxy en las subidas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let vite, m, api;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  m = await vite.ssrLoadModule('/src/lib/salidaSesion.js');
  api = await vite.ssrLoadModule('/src/lib/api.js');
});
after(async () => { await vite?.close(); delete globalThis.fetch; });

let llamadas;
const json = (estado, cuerpo) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } });
const simular = (...respuestas) => {
  llamadas = [];
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url, metodo: opciones.method ?? 'GET', csrf: opciones.headers?.['X-CSRF-Token'] });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return r;
  };
};

test('200 con url: devuelve la dirección del proveedor', async () => {
  simular(json(200, { url: 'http://proveedor.test/logout' }));
  assert.equal(await m.cerrarSesionYProveedor('tok'), 'http://proveedor.test/logout');
  assert.deepEqual(llamadas, [{ url: '/auth/salir', metodo: 'POST', csrf: 'tok' }]);
});
test('401: la sesión ya venció y va a GET /auth/salir', async () => {
  simular(json(401, { code: 'SESION_INVALIDA' }));
  assert.equal(await m.cerrarSesionYProveedor('tok'), '/auth/salir');
});
test('403: reintenta una vez con el token de /api/v1/session; si funciona, cierra', async () => {
  simular(json(403, { code: 'CSRF_INVALIDO' }), json(200, { csrf_token: 'nuevo' }), json(200, { url: '/' }));
  assert.equal(await m.cerrarSesionYProveedor('viejo'), '/');
  assert.deepEqual(llamadas.map(l => [l.url, l.csrf]), [['/auth/salir', 'viejo'], ['/api/v1/session', undefined], ['/auth/salir', 'nuevo']]);
});
test('403 y luego 401 en /api/v1/session: la sesión ya venció y va a GET /auth/salir', async () => {
  simular(json(403, {}), json(401, {}));
  assert.equal(await m.cerrarSesionYProveedor('viejo'), '/auth/salir');
  assert.equal(llamadas.length, 2);
});
test('403 persistente: lanza y no reintenta más de una vez', async () => {
  simular(json(403, {}), json(200, { csrf_token: 'nuevo' }), json(403, {}));
  await assert.rejects(m.cerrarSesionYProveedor('viejo'), { message: m.MENSAJE_SALIR_FALLO });
  assert.equal(llamadas.length, 3);
});
test('503, cuerpo no JSON y fallo de red: lanzan', async () => {
  simular(json(503, {}));
  await assert.rejects(m.cerrarSesionYProveedor('t'), { message: m.MENSAJE_SALIR_FALLO });
  simular(new Response('<html>', { status: 200 }));
  await assert.rejects(m.cerrarSesionYProveedor('t'), { message: m.MENSAJE_SALIR_FALLO });
  simular(new TypeError('Failed to fetch'));
  await assert.rejects(m.cerrarSesionYProveedor('t'), { message: m.MENSAJE_SALIR_FALLO });
});
test('429 del proxy en una subida: mensaje claro', () => {
  assert.equal(api.describeError(new api.ApiError(429, null)), 'Demasiadas subidas seguidas; espera un minuto e intenta de nuevo.');
});
