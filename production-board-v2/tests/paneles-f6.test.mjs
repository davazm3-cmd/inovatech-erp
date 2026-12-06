// Fase 6 de paneles (David, 2026-12-06), sin base de datos ni navegador:
//  · «Ver en [módulo]» de Inteligencia: solo el indicador cuya lista de origen es exactamente su conjunto; el enlace respeta el
//    acceso (puedeAbrir) de la sesión al módulo y a la pestaña de destino.
//  · El panel de la tarjeta de Logística es un Cajon angosto con PiePanel y «Ver orden» escribe la dirección con escribirDireccion;
//    el detalle de un indicador de Inteligencia es un Cajon amplio.
import assert from 'node:assert/strict';
import {test, before, after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';

let vite, enlaces, nav;
before(async () => {
  vite = await createServer({root: 'apps/web', server: {middlewareMode: true, hmr: false, ws: false}, appType: 'custom'});
  enlaces = await vite.ssrLoadModule('/src/lib/inteligenciaEnlaces.js');
  nav = await vite.ssrLoadModule('/src/lib/orderConfig.js');
});
after(async () => { await vite?.close(); });
const web = (r) => readFile(`apps/web/src/${r}`, 'utf8');
const canDe = (permisos) => { const s = new Set(permisos); return (...p) => p.some((x) => s.has(x)); };

test('Inteligencia: solo «Bloqueos vigentes» lleva «Ver en…» y apunta a una pestaña real de Equipos', () => {
  assert.deepEqual(Object.keys(enlaces.ENLACES_ORIGEN), ['equipos.bloqueos_vigentes']);
  const e = enlaces.enlaceDeIndicador('equipos.bloqueos_vigentes');
  assert.deepEqual({modulo: e.modulo, pestana: e.pestana}, {modulo: 'equipos', pestana: 'bloqueos'});
  assert.equal(enlaces.enlaceDeIndicador('hoy.ot_en_produccion'), null);
  assert.equal(enlaces.enlaceDeIndicador('equipos.fuera_de_operacion'), null);
});

test('Inteligencia: el enlace solo se ofrece a quien puede abrir Equipos › Bloqueos', () => {
  assert.equal(nav.puedeAbrir('equipos', 'bloqueos', canDe(['inteligencia.leer', 'equipos.leer'])), true);
  assert.equal(nav.puedeAbrir('equipos', 'bloqueos', canDe(['inteligencia.leer'])), false);
});

test('Logística y Inteligencia: tamaños de panel y «Ver orden» por la escritura única de la dirección', async () => {
  const t = await web('components/logistica/Tablero.jsx');
  assert.match(t, /<Cajon [^>]*tamano="angosto"/);
  assert.match(t, /<PiePanel>/);
  assert.doesNotMatch(t, /SheetContent|BotonDetalleCompleto/);
  assert.match(t, /escribir\(\{ modulo: 'ordenes', pestana: null, registro: folio, vista: VISTA_PAGINA \}, \{ nueva: true \}\)/);
  assert.match(t, /puedeAbrir\('ordenes', null, can\)/);
  const s = await web('components/inteligencia/shared.jsx');
  assert.match(s, /<Cajon [^>]*tamano="amplio"/);
  assert.doesNotMatch(s, /max-w-2xl/);
  assert.match(await web('components/inteligencia/Hoy.jsx'), /<SheetContent side="right" tamano="amplio"/);
});
