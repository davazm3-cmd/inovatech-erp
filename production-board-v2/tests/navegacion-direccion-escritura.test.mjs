// Enmienda acotada de H-45 (David, 2026-12-05; unificación de fichas y paneles, Fase 1). La dirección lleva módulo, pestaña,
// registro abierto, subvista y algunos filtros; solo lib/navegacion.js la arma (consultaCon) y la escribe (escribirDireccion,
// anotarPestana). Nunca lleva texto libre (nombres de pacientes ni datos clínicos): cada valor pasa por VALOR_DIRECCION.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';

let vite, nav;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  nav = await vite.ssrLoadModule('/src/lib/navegacion.js');
});
after(async () => { await vite?.close(); });

test('consultaCon conserva el registro en la misma pantalla y lo descarta al cambiar de módulo o de pestaña', () => {
  const base = '?modulo=ordenes&registro=000049';
  assert.equal(nav.consultaCon(base, { estado: 'en-proceso' }), '?modulo=ordenes&registro=000049&estado=en-proceso');
  assert.equal(nav.consultaCon(base, { registro: null }), '?modulo=ordenes');
  assert.equal(nav.consultaCon(base, { modulo: 'produccion' }), '?modulo=produccion', 'otro módulo: sin registro');
  assert.equal(nav.consultaCon('?modulo=inventarios&pestana=existencias&registro=PRB-ADHE', { pestana: 'compras' }),
    '?modulo=inventarios&pestana=compras', 'otra pestaña: sin registro');
  assert.equal(nav.consultaCon('?modulo=inventarios&pestana=existencias&registro=PRB-ADHE', { pestana: 'existencias' }),
    '?modulo=inventarios&pestana=existencias&registro=PRB-ADHE', 'la misma pestaña lo conserva');
  assert.equal(nav.consultaCon('?modulo=equipos&registro=x', { modulo: 'equipos', registro: 'y' }), '?modulo=equipos&registro=y');
  assert.equal(nav.consultaCon('?modulo=finanzas&registro=x', {}, { reiniciar: true }), '');
});

test('la dirección no admite texto libre ni parámetros ajenos', () => {
  assert.equal(nav.consultaCon('?modulo=ordenes', { registro: 'Juan Pérez' }), '?modulo=ordenes', 'un nombre con espacio no entra');
  assert.equal(nav.consultaCon('?modulo=ordenes', { registro: 'María' }), '?modulo=ordenes', 'ni con acentos');
  assert.equal(nav.consultaCon('?modulo=ordenes&paciente=Juan&registro=000049', {}), '?modulo=ordenes&registro=000049', 'parámetros ajenos se quitan');
  assert.deepEqual(nav.leerParametros('?modulo=ordenes&registro=Juan%20P%C3%A9rez&vista=a'), { modulo: 'ordenes', vista: 'a' });
  assert.equal(nav.consultaCon('', { modulo: 'finanzas', pestana: 'estados', cliente: '7c9e6679-7425-40de-944b-e07fc1f90ae7', desde: '2026-11-01', hasta: '2026-11-30' }),
    '?modulo=finanzas&pestana=estados&cliente=7c9e6679-7425-40de-944b-e07fc1f90ae7&desde=2026-11-01&hasta=2026-11-30');
});

test('la búsqueda viaja solo si es una palabra (opción 2 de David, 2026-12-05)', () => {
  assert.equal(nav.consultaCon('?modulo=ordenes', { q: '000049' }), '?modulo=ordenes&q=000049');
  assert.equal(nav.consultaCon('?modulo=ordenes', { q: 'Pérez' }), '?modulo=ordenes&q=P%C3%A9rez', 'un apellido entero sí');
  assert.equal(nav.consultaCon('?modulo=ordenes&q=Perez', { q: 'Juan Pérez' }), '?modulo=ordenes', 'un nombre con espacio no, y quita la anterior');
  assert.deepEqual(nav.leerParametros('?modulo=ordenes&q=Juan%20P%C3%A9rez'), { modulo: 'ordenes' });
  assert.deepEqual(nav.leerParametros('?modulo=ordenes&q=P%C3%A9rez'), { modulo: 'ordenes', q: 'Pérez' });
  assert.equal(nav.consultaCon('?modulo=ordenes&q=UP-3', { modulo: 'produccion' }), '?modulo=produccion', 'otro módulo: sin búsqueda');
});

test('escribirDireccion: página completa agrega entrada y marca; panel reemplaza; sin cambios no escribe', () => {
  const llamadas = [];
  const navigate = (to, op) => llamadas.push({ to, op });
  const location = { pathname: '/', search: '?modulo=inventarios&pestana=existencias', hash: '' };
  nav.escribirDireccion(navigate, location, { registro: 'PRB-ADHE' }, { nueva: true, marcar: true });
  assert.deepEqual(llamadas.at(-1), { to: { pathname: '/', search: '?modulo=inventarios&pestana=existencias&registro=PRB-ADHE', hash: '' },
    op: { replace: false, state: { registroEmpujado: true } } });
  nav.escribirDireccion(navigate, location, { registro: 'UP-3' });
  assert.equal(llamadas.at(-1).op.replace, true);
  const n = llamadas.length;
  nav.escribirDireccion(navigate, location, {});
  assert.equal(llamadas.length, n, 'la misma consulta no escribe');
});

async function fuentes(dir) {
  const r = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) r.push(...await fuentes(ruta));
    else if (/\.(jsx?|mjs)$/.test(e.name)) r.push(ruta);
  }
  return r;
}

test('solo lib/navegacion.js escribe la dirección del tablero', async () => {
  // La captura de órdenes (/ordenes y sus rutas) es otra pantalla con su propia consulta (`orden`, `context`, CA-…): queda fuera.
  const CAPTURA = ['pages/OrdenesCapturaPage.jsx', 'pages/CapturaOrdenPage.jsx', 'components/ordenes/OrdenesAutorizadas.jsx'];
  const raiz = 'apps/web/src';
  const malas = [];
  for (const f of await fuentes(raiz)) {
    const rel = f.slice(raiz.length + 1);
    if (rel === 'lib/navegacion.js' || CAPTURA.includes(rel)) continue;
    const t = await readFile(f, 'utf8');
    if (/history\.(pushState|replaceState)\s*\(/.test(t)) malas.push(`${rel}: history`);
    if (/useSearchParams\s*\(/.test(t)) malas.push(`${rel}: useSearchParams`);
    if (/navigate\(\s*\{[^}]*search\s*:/.test(t)) malas.push(`${rel}: navigate con search`);
  }
  assert.deepEqual(malas, []);
});
