import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'vite';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

let vite;
before(async () => {
  // SSR usa el transporte interno: hmr:false por sí solo deja el WebSocket
  // auxiliar de Vite escuchando en todas las interfaces, puerto 24678.
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });

test('la regresión SSR no inicia listeners HTTP ni WebSocket auxiliares', () => {
  assert.equal(vite.config.server.ws, false);
  assert.equal(vite.httpServer, null);
  assert.ok(!process.getActiveResourcesInfo().includes('TCPServerWrap'), 'SSR no necesita ningún servidor TCP');
});

// Con backend real el tablero exige sesión: se renderiza con una sesión sintética de presentación (los permisos los
// vuelve a evaluar el servidor en cada consulta) y, sin sesión, solo debe verse el acceso.
const sesionSintetica = { status: 'ready', error: null, session: { user_id: 'u', display_name: 'Usuario sintético', roles: [], csrf_token: 't', lab_capabilities: ['ordenes.leer'] } };

test('la pantalla inicial renderiza LAB INOVATECH y conserva órdenes', async () => {
  const { default: Dashboard } = await vite.ssrLoadModule('/src/pages/DashboardPage.jsx');
  const { SessionProvider } = await vite.ssrLoadModule('/src/lib/session.jsx');
  const html = renderToString(React.createElement(MemoryRouter, {}, React.createElement(SessionProvider, { initial: sesionSintetica }, React.createElement(Dashboard))));
  assert.match(html, /LAB INOVATECH/);
  assert.match(html, /Órdenes/);
  assert.doesNotMatch(html, /Meridian Dental/);
});

test('sin sesión el tablero no muestra datos: solo la verificación de acceso', async () => {
  const { default: Dashboard } = await vite.ssrLoadModule('/src/pages/DashboardPage.jsx');
  const { SessionProvider } = await vite.ssrLoadModule('/src/lib/session.jsx');
  const { default: LoginGate } = await vite.ssrLoadModule('/src/components/auth/LoginGate.jsx');
  const html = renderToString(React.createElement(MemoryRouter, {}, React.createElement(SessionProvider, {}, React.createElement(LoginGate, {}, React.createElement(Dashboard)))));
  assert.match(html, /LAB INOVATECH/);
  assert.match(html, /Verificando sesión/);
  assert.doesNotMatch(html, /Órdenes de trabajo/);
});

test('configuración única sin identidad fiscal inventada; usuarios y roles permanecen', async () => {
  const { CONFIG_INFO, CATEGORIAS, USUARIOS, ROLES } = await vite.ssrLoadModule('/src/data/configuracion.js');
  assert.equal(CONFIG_INFO.laboratorio, 'LAB INOVATECH');
  assert.ok(USUARIOS.length > 1);
  assert.ok(ROLES.length > 1);
  const fields = CATEGORIAS.flatMap(c => c.sections).flatMap(s => s.fields || []);
  for (const id of ['razon-social', 'rfc']) assert.equal(fields.find(f => f.id === id).value, '');
  assert.ok(USUARIOS.every(u => u.correo.endsWith('@example.invalid')));
});

// Estadísticas de Dentistas ya se calculan con datos reales del servidor: sin datos (render sin sesión) muestra la carga
// y no inventa cifras (ni importes ni porcentajes).
test('la vista de estadísticas sin datos no inventa resultados', async () => {
  const { default: View } = await vite.ssrLoadModule('/src/components/dentistas/Estadisticas.jsx');
  const html = renderToString(React.createElement(View));
  assert.match(html, /Cargando estadísticas/);
  assert.doesNotMatch(html, /\$\s?\d|\d+(\.\d+)?\s?%/);
});

test('el prototipo conserva la exclusión de pagos sin evidencia', async () => {
  const { esPagable } = await vite.ssrLoadModule('/src/lib/destajoCalc.js');
  assert.equal(esPagable({ evidencia: false, completitud: 'completa' }), false);
  assert.equal(esPagable({ evidencia: true, completitud: 'pendiente' }), false);
  assert.equal(esPagable({ evidencia: true, completitud: 'completa' }), true);
});

test('el build no incluye integraciones editoriales, dominio heredado ni fuentes remotas', async () => {
  const names = await readdir('dist/apps/web/assets');
  const outputs = await Promise.all(['dist/apps/web/index.html', ...names.map(n => `dist/apps/web/assets/${n}`)].map(n => readFile(n, 'utf8')));
  assert.match(outputs[0], /LAB INOVATECH/);
  for (const output of outputs) assert.doesNotMatch(output, /horizons\.hostinger|web1\.degree|fonts\.googleapis|__pb_superuser_auth__|labden\.(?:com|mx|app)/i);
});
