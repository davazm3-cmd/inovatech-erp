// AUD-76 (decisión de David del 2026-10-08), sin base de datos: coherente con AUD-65, si la persona puede abrir la pestaña Compras
// ve Inventarios con solo esa pestaña. Hoy no afecta a ningún rol de fábrica. Comprueba, con la regla central de lib/orderConfig.js:
//  · quien solo aprueba compras (o solo compra) ve el módulo Inventarios y abre únicamente su pestaña Compras; nada más se abre (ni
//    las demás pestañas de Inventarios ni otro módulo), y quien no tiene ningún permiso de Compras sigue sin ver el módulo;
//  · MODULES.read y puedeAbrir son coherentes con las reglas de pestañas (BASE_PESTANAS y PERMISO_PESTANA) en cada módulo con
//    pestañas fuera de su base: quien abre una pestaña ve el módulo, y quien ve el módulo abre al menos una pestaña;
//  · los roles de fábrica ven los mismos módulos que antes;
//  · InventariosPage arma la barra con esa regla (render con la sesión de cada perfil): solo Compras, y el encabezado dice
//    «cotizaciones y precios» solo a quien ve los precios de compra (AUD-03 y AUD-21).
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { ROLES, PAGOS_Y_COSTOS, permisosAdministracion } from '../apps/api/src/roles-propuestos.js';

let vite;
let nav; // lib/orderConfig.js
let todos; // códigos de permiso que crean las migraciones
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  nav = await vite.ssrLoadModule('/src/lib/orderConfig.js');
  todos = new Set();
  for (const f of (await readdir('apps/api/migrations')).filter((n) => n.endsWith('.sql'))) {
    const sql = await readFile(join('apps/api/migrations', f), 'utf8');
    for (const [, valores] of sql.matchAll(/INSERT INTO (?:public\.)?permissions\s*\(code\)\s*VALUES([^;]+);/g)) {
      for (const [, codigo] of valores.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) todos.add(codigo);
    }
  }
});
after(async () => { await vite?.close(); });

const canDe = (permisos) => {
  const s = new Set(permisos);
  return (...p) => p.some((x) => s.has(x));
};
// Ids de la lista TABS de una página (su fuente): las pestañas que existen.
async function pestanasDe(ruta) {
  const fuente = await readFile(join('apps/web/src', ruta), 'utf8');
  const bloque = fuente.match(/const TABS = \[([\s\S]*?)\n\];/);
  assert.ok(bloque, `TABS en ${ruta}`);
  return [...bloque[1].matchAll(/\{ id: '([^']+)'/g)].map((m) => m[1]);
}
const COMPRAS = ['inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras'];
const visibles = (permisos) => nav.MODULES.filter((m) => nav.canSeeModule(m.id, canDe(permisos))).map((m) => m.id);
// Administración de fábrica: lo que devolvería permisosAdministracion con la tabla de permisos de las migraciones (el mismo doble
// de la base que navegacion-pestanas.test.mjs).
async function permisosDeAdministracion() {
  const db = {
    query: async (sql, [excluidos]) => {
      const fijos = [...sql.match(/code NOT IN \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
      return { rows: [...todos].filter((c) => !fijos.includes(c) && !excluidos.includes(c)).sort().map((code) => ({ code })) };
    },
  };
  return permisosAdministracion(db);
}

test('AUD-76 · solo «aprobar compras»: ve Inventarios y abre solo Compras; nada más se abre', async () => {
  const inv = await pestanasDe('components/inventarios/InventariosPage.jsx');
  assert.ok(inv.includes('compras') && inv.length >= 10, `pestañas de Inventarios (${inv.length})`);
  const can = canDe(['inventario.aprobar_compras']);
  assert.equal(nav.canSeeModule('inventarios', can), true, 've el módulo');
  assert.equal(nav.puedeAbrir('inventarios', null, can), true);
  assert.deepEqual(inv.filter((t) => nav.puedeAbrir('inventarios', t, can)), ['compras'], 'solo la pestaña Compras');
  // Ni otro módulo: su barra solo tiene Inventarios, que es su pantalla de inicio (sin botón de volver en Compras).
  assert.deepEqual(visibles(['inventario.aprobar_compras']), ['inventarios']);
  assert.deepEqual(nav.pantallaInicio(can), { module: 'inventarios', tab: null });
  assert.equal(nav.botonVolver('inventarios', 'compras', can), null);
  for (const [modulo, pestana] of [['inventarios', 'valor'], ['inventarios', 'resumen'], ['inventarios', 'existencias'], ['inventarios', 'proveedores'],
    ['inventarios', 'reorden'], ['inventarios', 'recepcion'], ['inventarios', 'carga-inicial'], ['finanzas', 'compras'], ['finanzas', 'inventario'],
    ['inteligencia-negocios', 'inventario']]) {
    assert.equal(nav.puedeAbrir(modulo, pestana, can), false, `${modulo} › ${pestana}`);
  }
  // Con otro módulo (lee Órdenes), Inventarios sigue con solo Compras; su inicio sigue siendo Órdenes.
  const conOrdenes = canDe(['inventario.aprobar_compras', 'ordenes.leer']);
  assert.deepEqual(inv.filter((t) => nav.puedeAbrir('inventarios', t, conOrdenes)), ['compras']);
  assert.deepEqual(nav.pantallaInicio(conOrdenes), { module: 'ordenes', tab: null });
});

test('AUD-76 · cualquier permiso que abre Compras (comprar, costos o aprobar compras) muestra Inventarios con solo esa pestaña; sin ninguno, no', async () => {
  const inv = await pestanasDe('components/inventarios/InventariosPage.jsx');
  for (const p of COMPRAS) {
    const can = canDe([p]);
    assert.equal(nav.pestanaVisible('inventarios', 'compras', can), true, `${p}: la regla de la pestaña Compras lo admite`);
    assert.equal(nav.canSeeModule('inventarios', can), true, `${p}: ve Inventarios`);
    assert.deepEqual(inv.filter((t) => nav.puedeAbrir('inventarios', t, can)), ['compras'], `${p}: solo Compras`);
  }
  // Negativos: sin ningún permiso de Compras ni inventario.leer, ni la pestaña ni el módulo (aunque lea Equipos, que tiene su
  // pestaña en Inventarios, o reciba material).
  for (const permisos of [[], ['equipos.leer'], ['inventario.recibir'], ['inventario.ajustar'], ['finanzas.leer'], ['ordenes.leer', 'produccion.leer']]) {
    const can = canDe(permisos);
    assert.equal(nav.canSeeModule('inventarios', can), false, `${permisos.join(', ') || 'sin permisos'}: no ve Inventarios`);
    assert.equal(nav.puedeAbrir('inventarios', 'compras', can), false);
    assert.equal(nav.puedeAbrir('inventarios', 'equipos', can), false);
  }
});

test('AUD-76 · MODULES.read es coherente con las reglas de pestañas: quien abre una pestaña ve el módulo y quien ve el módulo abre alguna', async () => {
  const barras = {
    inventarios: await pestanasDe('components/inventarios/InventariosPage.jsx'),
    finanzas: await pestanasDe('components/finanzas/FinanzasPage.jsx'),
  };
  assert.ok(todos.size >= 50, `las migraciones crean los permisos (${todos.size})`);
  for (const [modulo, pestanas] of Object.entries(barras)) {
    const read = nav.MODULES.find((m) => m.id === modulo).read;
    for (const p of todos) {
      const can = canDe([p]);
      // Módulos con pestañas fuera de su base (`salvo`): pestanaVisible ya exige la base en las demás.
      const abre = pestanas.filter((t) => nav.pestanaVisible(modulo, t, can));
      if (abre.length) assert.ok(read.includes(p), `${modulo}: con solo ${p} se abre ${abre.join(', ')}, así que ${p} va en MODULES.read`);
      if (read.includes(p)) assert.ok(abre.length > 0, `${modulo}: ${p} muestra el módulo, pero con solo él no se abre ninguna pestaña`);
    }
  }
  // Inventarios: la lectura del inventario y los tres permisos de Compras (PERMISO_PESTANA), ni uno más.
  assert.deepEqual([...nav.MODULES.find((m) => m.id === 'inventarios').read].sort(), ['inventario.leer', ...COMPRAS].sort());
});

test('AUD-76 · hoy no afecta a ningún rol de fábrica: cada uno ve los mismos módulos que con la lista anterior de Inventarios', async () => {
  const antes = (permisos) => nav.MODULES.filter((m) => {
    const read = m.id === 'inventarios' ? ['inventario.leer', 'inventario.costos'] : m.read;
    return read.some((p) => permisos.includes(p));
  }).map((m) => m.id);
  const perfiles = {
    ...Object.fromEntries(Object.entries(ROLES).filter(([, r]) => r.permisos).map(([k, r]) => [k, r.permisos])),
    administracion: await permisosDeAdministracion(),
    recepcion_fabrica: [...ROLES.recepcion.permisos, ...PAGOS_Y_COSTOS],
  };
  assert.ok(Object.keys(perfiles).length >= 10, `roles de fábrica (${Object.keys(perfiles).length})`);
  for (const [perfil, permisos] of Object.entries(perfiles)) assert.deepEqual(visibles(permisos), antes(permisos), perfil);
  // Los roles de fábrica que compran o aprueban compras también leen el inventario: por eso no cambian.
  for (const [perfil, permisos] of Object.entries(perfiles)) {
    if (permisos.includes('inventario.comprar') || permisos.includes('inventario.aprobar_compras')) assert.ok(permisos.includes('inventario.leer'), perfil);
  }
});

// Barra de pestañas y encabezado de InventariosPage con la sesión indicada (render en servidor, como navegacion-pestanas.test.mjs).
const sesion = (permisos) => ({ status: 'ready', error: null, entorno: 'desarrollo',
  session: { user_id: 'u', display_name: 'Usuario · SINTÉTICO', roles: [], csrf_token: 't', lab_capabilities: permisos, environment: 'desarrollo', laboratory_timezone: 'America/Mexico_City' } });
async function inventarios(permisos) {
  const { SessionProvider } = await vite.ssrLoadModule('/src/lib/session.jsx');
  const { default: Pagina } = await vite.ssrLoadModule('/src/components/inventarios/InventariosPage.jsx');
  const html = renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(SessionProvider, { initial: sesion(permisos) },
    React.createElement(Pagina, { volver: () => null, quickNav: null }))));
  // Solo la barra de vistas: las subvistas llevan también un `inv-tab-*`.
  const barra = html.match(/data-testid="barra-pestanas-inventarios"[\s\S]*?<\/nav>/)?.[0] ?? '';
  return { pestanas: [...barra.matchAll(/data-testid="inv-tab-([^"]+)"/g)].map((m) => m[1]), encabezado: html };
}

test('AUD-76 · InventariosPage muestra solo Compras a quien solo aprueba o solo compra; «cotizaciones y precios» solo a quien ve los precios', async () => {
  // La insignia «Solo Compras…» (inv-perfil) se quitó con el rediseño (SPEC-INVENTARIOS RI-01): queda la barra con solo Compras.
  for (const permisos of [['inventario.aprobar_compras'], ['inventario.comprar'], PAGOS_Y_COSTOS]) {
    const r = await inventarios(permisos);
    // SPEC-FINANZAS D-F5: «Pagos y costos» (inventario.costos) abre además «Valor y reportes», con la subvista Valor.
    assert.deepEqual(r.pestanas, permisos === PAGOS_Y_COSTOS ? ['compras', 'reportes'] : ['compras'], permisos.join(', '));
    assert.doesNotMatch(r.encabezado, /inv-perfil/);
  }
  // Con inventario.leer, las pestañas de siempre (Almacén: sin Valor, AUD-03).
  const almacen = await inventarios(ROLES.almacen.permisos);
  assert.ok(almacen.pestanas.length > 10 && almacen.pestanas.includes('compras') && !almacen.pestanas.includes('valor'), almacen.pestanas.join(', '));
  assert.doesNotMatch(almacen.encabezado, /Solo Compras/);
});
