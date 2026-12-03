// AUD-65 y AUD-66 (decisiones de David del 2026-10-07): la regla central de navegación de lib/orderConfig.js, sin base de datos, con
// los roles de fábrica de src/roles-propuestos.js (Administración: todos los permisos que crean las migraciones menos los que
// excluye permisosAdministracion). Comprueba:
//  · AUD-65: puedeAbrir(módulo, pestaña, can) exige el módulo y la pestaña con las reglas reales (casos positivos y negativos por
//    rol); cada página con reglas arma su barra de pestañas con esa misma regla (render en servidor con la sesión de cada perfil),
//    los destinos de los botones que navegan existen (módulo y pestaña) y el «Ir a …» de las alertas de Hoy lleva a todo el que lo
//    ve a la misma pantalla;
//  · AUD-66: botonVolver dice «Órdenes» a quien ve Órdenes, «Inicio» a quien no (con su pantalla de inicio, la de AUD-53) y no
//    aparece en esa pantalla; cada módulo dibuja ese botón con su pestaña actual.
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

// Administración: lo que devolvería permisosAdministracion con la tabla de permisos de las migraciones. El doble de la base aplica
// el filtro de esa consulta (code NOT IN (...) AND NOT code=ANY($1)).
async function permisosDeAdministracion() {
  const db = {
    query: async (sql, [excluidos]) => {
      assert.match(sql, /NOT code=ANY\(\$1::text\[\]\)/, 'la consulta de Administración conserva su forma');
      const fijos = [...sql.match(/code NOT IN \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
      return { rows: [...todos].filter((c) => !fijos.includes(c) && !excluidos.includes(c)).sort().map((code) => ({ code })) };
    },
  };
  return permisosAdministracion(db);
}

// Perfiles: cada rol de fábrica, la cuenta de Recepción tal como la siembra la semilla («Atención a clientes» y «Pagos y costos»)
// y perfiles armados con roles propios (como los de las pruebas de navegador).
async function perfiles() {
  const admin = await permisosDeAdministracion();
  const p = Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, r.permisos ?? admin]));
  return {
    ...p,
    recepcion_fabrica: [...ROLES.recepcion.permisos, ...PAGOS_Y_COSTOS],
    direccion_pagos: [...admin, ...PAGOS_Y_COSTOS],
    pagos_equipos: [...PAGOS_Y_COSTOS, 'equipos.leer'],
    // Ve la cartera vencida de Inteligencia › Hoy (economía de órdenes) y entra a Finanzas solo por «Pagos y costos».
    economia_pagos_bi: [...PAGOS_Y_COSTOS, 'ordenes.economia', 'inteligencia.leer'],
    solo_costos: ['inventario.costos'],
    solo_inteligencia: ['inteligencia.leer'],
    sin_modulos: [],
    todo: [...todos],
  };
}
const canDe = (permisos) => {
  const s = new Set(permisos);
  return (...p) => p.some((x) => s.has(x));
};

test('Administración (de fábrica) tiene todos los permisos menos accesos, diferencias, liberar material y «Pagos y costos»', async () => {
  const admin = new Set(await permisosDeAdministracion());
  assert.ok(todos.size >= 50, `las migraciones crean los permisos (${todos.size})`);
  for (const p of ['configuracion.usuarios', 'calidad.liberar_material', 'produccion.aceptar_diferencias', 'calidad.revisar_diferencias', ...PAGOS_Y_COSTOS]) {
    assert.equal(admin.has(p), false, p);
  }
  for (const p of ['finanzas.leer', 'inventario.leer', 'inventario.comprar', 'destajo.registrar', 'logistica.caja']) assert.equal(admin.has(p), true, p);
});

// [perfil, módulo, pestaña (null = el módulo), ¿la abre?, por qué]. Cada punto con su caso positivo y su caso negativo.
const CASOS = [
  // Inteligencia › Inventario/Compras y Finanzas › Compras y CxP llevan a Inventarios › Compras y › Valor.
  ['direccion', 'inventarios', 'compras', true, 'respuesta 42: Dirección tiene los permisos de Administración (compra), sin costos'],
  ['direccion', 'inventarios', 'valor', false, 'sin «Pagos y costos» no abre Valor'],
  ['direccion', 'inventarios', 'reorden', true, 'consulta el inventario'],
  ['direccion', 'inventarios', 'proveedores', true, 'consulta el inventario'],
  ['direccion_pagos', 'inventarios', 'compras', true, 'con «Pagos y costos» abre Compras'],
  ['direccion_pagos', 'inventarios', 'valor', true, 'consulta el inventario y ve sus costos'],
  ['almacen', 'inventarios', 'compras', true, 'Almacén compra'],
  ['almacen', 'inventarios', 'valor', false, 'AUD-03: Almacén no ve costos de compra'],
  ['coordinacion', 'inventarios', 'compras', false, 'Coordinación no compra ni ve costos'],
  ['coordinacion', 'inventarios', 'valor', false, 'sin costos'],
  ['coordinacion', 'inventarios', 'consumo-pu', true, 'consulta el inventario'],
  ['pagos_costos', 'inventarios', 'compras', true, 'AUD-21: «Pagos y costos» entra a Inventarios por Compras'],
  ['pagos_costos', 'inventarios', 'valor', true, 'SPEC-FINANZAS D-F5: sin inventario.leer abre Valor (salió de Finanzas), no el resto del inventario'],
  ['pagos_costos', 'inventarios', 'existencias', false, 'AUD-21: sin inventario.leer no abre el resto de Inventarios'],
  ['pagos_costos', 'inventarios', 'consumo-pu', false, 'AUD-54: sin inventario.leer'],
  ['finanzas', 'inventarios', 'compras', false, 'Finanzas consulta el inventario, pero no compra'],
  ['finanzas', 'inventarios', 'reorden', true, 'consulta el inventario'],
  ['logistica', 'inventarios', null, false, 'Logística no ve Inventarios'],
  ['calidad', 'inventarios', 'recepcion', true, 'consulta el inventario'],
  ['tecnico', 'inventarios', 'equipos', true, 'lee Equipos'],
  ['administracion', 'inventarios', 'compras', true, 'compra'],
  ['administracion', 'inventarios', 'valor', false, 'DEC-5: Administración no tiene «Pagos y costos»'],
  // Finanzas: Nómina productiva, valuación, Activos y reposición y las pestañas de finanzas.leer.
  ['pagos_costos', 'finanzas', 'nomina', true, 'DEC-5'],
  ['pagos_costos', 'finanzas', 'resumen', false, 'sin finanzas.leer'],
  ['pagos_costos', 'finanzas', 'activos', false, 'sin finanzas.leer ni Equipos'],
  ['pagos_equipos', 'finanzas', 'activos', false, 'lee Equipos, pero Activos exige además finanzas.leer'],
  ['finanzas', 'finanzas', 'activos', true, 'finanzas.leer y lee Equipos'],
  ['finanzas', 'finanzas', 'nomina', false, 'Nómina es de «Pagos y costos»'],
  ['direccion', 'finanzas', 'compras', true, 'finanzas.leer'],
  ['direccion', 'finanzas', 'nomina', false, 'sin «Pagos y costos»'],
  ['direccion_pagos', 'finanzas', 'nomina', true, 'con «Pagos y costos»'],
  ['recepcion_fabrica', 'finanzas', 'estados', false, 'sin finanzas.leer: no abre el estado de cuenta'],
  ['recepcion_fabrica', 'finanzas', 'nomina', true, 'tiene «Pagos y costos»'],
  ['economia_pagos_bi', 'finanzas', null, true, 've Finanzas por «Pagos y costos» (Nómina productiva y valuación)'],
  ['economia_pagos_bi', 'finanzas', 'resumen', false, 'la economía de órdenes no abre el Resumen de Finanzas: exige finanzas.leer'],
  ['direccion', 'finanzas', 'resumen', true, 'finanzas.leer'],
  ['coordinacion', 'finanzas', null, false, 'Coordinación no ve Finanzas'],
  ['administracion', 'finanzas', 'activos', true, 'finanzas.leer y Equipos'],
  ['administracion', 'finanzas', 'nomina', false, 'DEC-5'],
  // Producción › Destajo y el módulo.
  ['coordinacion', 'produccion', 'destajo', true, 'DEC-5: registra el destajo'],
  ['tecnico', 'produccion', 'destajo', false, 'el técnico no lee destajo'],
  ['calidad', 'produccion', 'destajo', false, 'Calidad no lee destajo'],
  ['administracion', 'produccion', 'destajo', true, 'registra el destajo'],
  ['pagos_costos', 'produccion', 'destajo', false, 'lee destajo, pero no ve Producción'],
  ['direccion_pagos', 'produccion', 'destajo', true, 've Producción y lee destajo'],
  ['logistica', 'produccion', 'rutas', true, 'lee Producción'],
  ['recepcion_fabrica', 'produccion', null, false, 'Atención a clientes no ve Producción'],
  // Logística › Caja.
  ['logistica', 'logistica', 'caja', true, 'custodia el efectivo'],
  ['finanzas', 'logistica', 'caja', true, 'recibe el efectivo en Finanzas'],
  ['direccion', 'logistica', 'caja', true, 'finanzas.leer'],
  ['coordinacion', 'logistica', 'caja', false, 'lee Logística sin caja ni finanzas.leer'],
  ['recepcion_fabrica', 'logistica', 'caja', false, 'lee Logística sin caja ni finanzas.leer'],
  ['recepcion_fabrica', 'logistica', 'rutas', true, 'lee Logística'],
  // LOG-03: el rol «Mensajero» (solo logistica.mensajero) abre Logística sin barra de pestañas y ningún otro módulo.
  ['mensajero', 'logistica', null, true, 'el mensajero abre Logística (su ruta)'],
  ['mensajero', 'logistica', 'rutas', false, 'sin logistica.leer no abre pestañas'],
  ['mensajero', 'logistica', 'caja', false, 'el mensajero no custodia la caja'],
  ['mensajero', 'produccion', null, false, 'el mensajero no ve Producción'],
  ['mensajero', 'inventarios', null, false, 'el mensajero no ve Inventarios'],
  // Módulos sin reglas de pestañas: basta el módulo.
  ['finanzas', 'equipos', 'financiero', true, 'lee Equipos'],
  ['pagos_costos', 'equipos', 'vidautil', false, 'no lee Equipos'],
  ['almacen', 'inteligencia-negocios', 'inventario', false, 'Almacén no lee Inteligencia'],
  ['solo_inteligencia', 'inteligencia-negocios', 'hoy', true, 'lee Inteligencia'],
  ['recepcion_fabrica', 'dentistas', 'historial', true, 'lee Dentistas'],
  ['solo_inteligencia', 'ordenes', null, false, 'no ve Órdenes'],
  ['pagos_costos', 'ordenes', null, false, 'no ve Órdenes'],
  // Configuración: el módulo y Mi cuenta; sus categorías dependen de las listas del servidor (visibilidad.js).
  ['administracion', 'configuracion', 'mi-cuenta', true, 'Mi cuenta siempre'],
  ['administracion', 'configuracion', 'usuarios', false, 'puedeAbrir no decide las categorías de Configuración'],
  ['tecnico', 'configuracion', null, false, 'el técnico no ve Configuración'],
];

test('AUD-65 · puedeAbrir exige el módulo y la pestaña con las reglas reales, rol por rol', async () => {
  const P = await perfiles();
  for (const [perfil, modulo, pestana, esperado, motivo] of CASOS) {
    assert.ok(P[perfil], `perfil ${perfil}`);
    assert.equal(nav.puedeAbrir(modulo, pestana, canDe(P[perfil])), esperado, `${perfil} · ${modulo}${pestana ? ` › ${pestana}` : ''}: ${motivo}`);
  }
  // Positivos y negativos de cada pestaña con regla.
  for (const [modulo, pestana] of [['inventarios', 'compras'], ['inventarios', 'valor'], ['finanzas', 'nomina'], ['finanzas', 'activos'], ['produccion', 'destajo'], ['logistica', 'caja']]) {
    const casos = CASOS.filter((c) => c[1] === modulo && c[2] === pestana);
    assert.ok(casos.some((c) => c[3]) && casos.some((c) => !c[3]), `${modulo} › ${pestana}: caso positivo y negativo`);
  }
});

test('AUD-65 · sin pestaña, puedeAbrir es ver el módulo (MODULES.read), para cada rol de fábrica', async () => {
  const P = await perfiles();
  for (const [perfil, permisos] of Object.entries(P)) {
    const can = canDe(permisos);
    for (const m of nav.MODULES) {
      const ve = m.read.some((p) => permisos.includes(p));
      assert.equal(nav.canSeeModule(m.id, can), ve, `${perfil} · ${m.id}`);
      assert.equal(nav.puedeAbrir(m.id, null, can), ve, `${perfil} · ${m.id}`);
      // Una pestaña de un módulo que no ve nunca se abre.
      if (!ve) assert.equal(nav.puedeAbrir(m.id, 'resumen', can), false, `${perfil} · ${m.id} › resumen`);
    }
  }
});

// Ids de la lista TABS de una página (su fuente): las pestañas que existen.
async function pestanasDe(ruta) {
  const fuente = await readFile(join('apps/web/src', ruta), 'utf8');
  const bloque = fuente.match(/const TABS = \[([\s\S]*?)\n\];/);
  assert.ok(bloque, `TABS en ${ruta}`);
  return [...bloque[1].matchAll(/\{ id: '([^']+)'/g)].map((m) => m[1]);
}
const PAGINAS = {
  finanzas: { ruta: 'components/finanzas/FinanzasPage.jsx', ids: /data-tab="([^"]+)"/g },
  // Solo la barra: las subvistas (Por artículo, Por surtir, Valor…) llevan también un `inv-tab-*` y no son vistas de la barra.
  inventarios: { ruta: 'components/inventarios/InventariosPage.jsx', ids: /data-testid="inv-tab-([^"]+)"/g, zona: /data-testid="barra-pestanas-inventarios"[\s\S]*?<\/nav>/ },
  produccion: { ruta: 'components/produccion/ProduccionPage.jsx', ids: /data-tab="([^"]+)"/g, props: { flowModel: null, orders: [] } },
  logistica: { ruta: 'components/logistica/LogisticaPage.jsx', ids: /data-testid="tab-([^"]+)"/g },
};
const sesion = (permisos) => ({ status: 'ready', error: null, entorno: 'desarrollo',
  session: { user_id: 'u', display_name: 'Usuario · SINTÉTICO', roles: [], csrf_token: 't', lab_capabilities: permisos, environment: 'desarrollo', laboratory_timezone: 'America/Mexico_City' } });
async function barra(modulo, permisos) {
  const { SessionProvider } = await vite.ssrLoadModule('/src/lib/session.jsx');
  const { default: Pagina } = await vite.ssrLoadModule(`/src/${PAGINAS[modulo].ruta}`);
  const html = renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(SessionProvider, { initial: sesion(permisos) },
    React.createElement(Pagina, { volver: () => null, quickNav: null, onNavigateModule: () => {}, ...PAGINAS[modulo].props }))));
  const zona = PAGINAS[modulo].zona ? (html.match(PAGINAS[modulo].zona)?.[0] ?? '') : html;
  return [...zona.matchAll(PAGINAS[modulo].ids)].map((m) => m[1]);
}

test('AUD-65 · cada página arma su barra con la misma regla que puedeAbrir (render con la sesión de cada perfil)', async () => {
  const P = await perfiles();
  for (const modulo of Object.keys(PAGINAS)) {
    const todas = await pestanasDe(PAGINAS[modulo].ruta);
    // Producción (SPEC-PRODUCCION RP-02): Calidad es una sola entrada en la barra (lleva el data-tab de Inspección) y abre sus
    // pestañas internas No conformidades y Retrabajos (data-subtab).
    const existentes = modulo === 'produccion' ? todas.filter((t) => !['no-conformidades', 'retrabajos'].includes(t)) : todas;
    assert.deepEqual(await barra(modulo, P.todo), existentes, `${modulo}: con todos los permisos se ven todas sus pestañas`);
    let vistos = 0;
    for (const [perfil, permisos] of Object.entries(P)) {
      const can = canDe(permisos);
      if (!nav.canSeeModule(modulo, can)) continue;
      vistos += 1;
      // SPEC-INVENTARIOS RI-05: la vista Compras de Inventarios también se abre con la regla de Por reordenar (inventario.leer), que
      // vive dentro de ella; la regla de la pestaña `compras` (enlaces de otros módulos) no cambia.
      const abre = (t) => nav.puedeAbrir(modulo, t, can) || (modulo === 'inventarios' && t === 'compras' && nav.puedeAbrir(modulo, 'reorden', can))
        // SPEC-FINANZAS D-F5: «Valor y reportes» se abre también con la regla de Valor (inventario.costos).
        || (modulo === 'inventarios' && t === 'reportes' && nav.puedeAbrir(modulo, 'valor', can));
      assert.deepEqual(await barra(modulo, permisos), existentes.filter(abre), `${perfil} · barra de ${modulo}`);
    }
    assert.ok(vistos >= 3, `${modulo}: varios perfiles lo ven (${vistos})`);
  }
});

// Destinos de los botones que navegan, leídos de la fuente: cada uno debe ser un módulo y una pestaña que existen (si la pestaña no
// existiera, la página la ignoraría y la persona se quedaría en otra pantalla).
async function fuentes(dir) {
  const salida = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) salida.push(...await fuentes(ruta));
    else if (/\.jsx?$/.test(e.name)) salida.push([ruta, await readFile(ruta, 'utf8')]);
  }
  return salida;
}
test('AUD-65 · los botones hacia otro módulo o pestaña llevan a un módulo y una pestaña que existen', async () => {
  const pestanas = {
    finanzas: await pestanasDe('components/finanzas/FinanzasPage.jsx'),
    inventarios: await pestanasDe('components/inventarios/InventariosPage.jsx'),
    produccion: await pestanasDe('components/produccion/ProduccionPage.jsx'),
    logistica: await pestanasDe('components/logistica/LogisticaPage.jsx'),
    equipos: await pestanasDe('components/equipos/EquiposPage.jsx'),
    dentistas: await pestanasDe('components/dentistas/DentistasPage.jsx'),
    'inteligencia-negocios': await pestanasDe('components/inteligencia/InteligenciaPage.jsx'),
  };
  const { pestanaVigente } = await vite.ssrLoadModule('/src/lib/navegacion.js');
  const modulos = new Set(nav.MODULES.map((m) => m.id));
  const destinos = [];
  for (const [ruta, s] of await fuentes('apps/web/src')) {
    const add = (modulo, pestana, como) => destinos.push({ ruta, modulo, pestana, como });
    for (const [, m, t] of s.matchAll(/onNavigateModule(?:\?\.)?\(\s*'([a-z-]+)'(?:\s*,\s*'([a-z-]+)')?/g)) add(m, t ?? null, 'onNavigateModule');
    for (const [, m, t] of s.matchAll(/modulo="([a-z-]+)" clave="([a-z-]+)"/g)) add(m, t, 'IrA');
    for (const [, m, t] of s.matchAll(/modulo: '([a-z-]+)', (?:moduloKey: '([a-z-]+)', )?moduloLabel/g)) add(m, t ?? null, 'hoja de alerta');
    for (const [, m, t] of s.matchAll(/canNavigate\?\.\('([a-z-]+)', '([a-z-]+)'\)/g)) add(m, t, 'canNavigate');
    for (const [, m, t] of s.matchAll(/puedeAbrir\('([a-z-]+)', '([a-z-]+)'/g)) add(m, t, 'puedeAbrir');
    // Navegación dentro del módulo hacia una de sus pestañas.
    const propio = ruta.match(/components\/(inventarios|finanzas|logistica|dentistas)\//)?.[1];
    if (propio) {
      for (const [, t] of s.matchAll(/(?:onNavigate|navegar|onNavigateTab\?\.|setTab|irA)\('([a-z-]+)'/g)) add(propio, t, 'interna');
      for (const [, t] of s.matchAll(/ir: '([a-z-]+)'/g)) add(propio, t, 'interna');
    }
    const resumen = ruta.match(/summaries\/(Inventarios|Finanzas|Logistica|Equipos|Dentistas|Inteligencia)Summary\.jsx$/)?.[1];
    if (resumen) {
      const modulo = resumen === 'Inteligencia' ? 'inteligencia-negocios' : resumen.toLowerCase();
      for (const [, t] of s.matchAll(/click\('([a-z-]+)'\)/g)) add(modulo, t, 'barra lateral');
    }
  }
  assert.ok(destinos.filter((d) => d.como !== 'interna' && d.como !== 'barra lateral').length >= 30, `se encontraron los botones entre módulos (${destinos.length})`);
  for (const d of destinos) {
    assert.ok(modulos.has(d.modulo), `${d.ruta}: módulo ${d.modulo} (${d.como})`);
    // Las claves anteriores de una pestaña unida (p. ej. Inventarios › valor) las traduce la página con lib/navegacion.js.
    const vigente = d.pestana && pestanas[d.modulo] ? pestanaVigente(d.modulo, d.pestana) : d.pestana;
    if (vigente && pestanas[d.modulo]) assert.ok(pestanas[d.modulo].includes(vigente), `${d.ruta}: ${d.modulo} › ${d.pestana} no existe (${d.como})`);
  }
});

// «Ir a …» de las hojas de alerta de Inteligencia › Hoy: se muestra con puedeAbrir(módulo, pestaña) y abre esa pestaña o, si la
// hoja no la indica, la primera que la persona ve en el módulo (así arma su barra cada página). Todo el que ve el botón debe caer en
// la misma pantalla que quien lo ve todo: sin pestaña, quien entra a Finanzas solo por «Pagos y costos» caería en Nómina productiva
// en lugar de la cobranza (AUD-65: nadie cae en una pantalla distinta de la que pidió).
test('AUD-65 · el «Ir a …» de las alertas de Hoy lleva a todo el que lo ve a la misma pantalla', async () => {
  const P = await perfiles();
  const fuente = await readFile('apps/web/src/components/inteligencia/Hoy.jsx', 'utf8');
  const hojas = [...fuente.matchAll(/modulo: '([a-z-]+)', (?:moduloKey: '([a-z-]+)', )?moduloLabel/g)].map(([, m, t]) => [m, t ?? null]);
  assert.ok(hojas.length >= 8, `se leyeron las hojas de alerta (${hojas.length})`);
  const barras = {
    finanzas: await pestanasDe('components/finanzas/FinanzasPage.jsx'),
    inventarios: await pestanasDe('components/inventarios/InventariosPage.jsx'),
    equipos: await pestanasDe('components/equipos/EquiposPage.jsx'),
    dentistas: await pestanasDe('components/dentistas/DentistasPage.jsx'),
  };
  const llega = (modulo, pestana, can) => pestana ?? barras[modulo].find((t) => nav.pestanaVisible(modulo, t, can));
  for (const [modulo, pestana] of hojas) {
    if (!barras[modulo]) continue; // Órdenes no tiene barra de pestañas.
    const esperada = llega(modulo, pestana, canDe(P.todo));
    for (const [perfil, permisos] of Object.entries(P)) {
      const can = canDe(permisos);
      if (!nav.puedeAbrir(modulo, pestana, can)) continue;
      assert.equal(llega(modulo, pestana, can), esperada, `${perfil} · «Ir a ${modulo}${pestana ? ` › ${pestana}` : ''}» lo llevaría a otra pestaña`);
    }
  }
});

test('AUD-66 · botonVolver: «Órdenes» para quien ve Órdenes (sin cambios); «Inicio» para quien no, y nada en su pantalla de inicio', async () => {
  const P = await perfiles();
  const volver = (perfil, modulo, pestana) => nav.botonVolver(modulo, pestana, canDe(P[perfil]));
  const aOrdenes = { etiqueta: 'Órdenes', destino: { module: 'ordenes', tab: null } };
  // Quien ve Órdenes: en cada módulo, «← Órdenes» hacia Órdenes, como siempre; en Órdenes, nada.
  for (const [perfil, permisos] of Object.entries(P)) {
    if (!nav.canSeeModule('ordenes', canDe(permisos))) continue;
    for (const m of nav.MODULES.filter((x) => x.id !== 'ordenes')) assert.deepEqual(volver(perfil, m.id, 'cualquiera'), aOrdenes, `${perfil} · ${m.id}`);
    assert.equal(volver(perfil, 'ordenes', null), null, `${perfil} · Órdenes`);
  }
  assert.deepEqual(volver('recepcion_fabrica', 'finanzas', 'nomina'), aOrdenes, 'Recepción de fábrica ve Órdenes: en Nómina productiva, «← Órdenes»');
  // Solo «Pagos y costos»: su inicio es Finanzas › Nómina productiva (AUD-53).
  const nomina = { etiqueta: 'Inicio', destino: { module: 'finanzas', tab: 'nomina' } };
  assert.deepEqual(nav.pantallaInicio(canDe(P.pagos_costos)), { module: 'finanzas', tab: 'nomina' });
  assert.equal(volver('pagos_costos', 'finanzas', 'nomina'), null, 'en su pantalla de inicio el botón no aparece');
  assert.deepEqual(volver('pagos_costos', 'inventarios', 'valor'), nomina, 'desde la valuación vuelve a Nómina productiva');
  assert.deepEqual(volver('pagos_costos', 'inventarios', 'compras'), nomina, 'desde Inventarios › Compras vuelve a Nómina productiva');
  // Inicio sin pestaña (el primer módulo de su barra): en ese módulo no aparece; fuera, lleva a él.
  assert.equal(volver('solo_costos', 'inventarios', 'compras'), null);
  assert.equal(volver('solo_costos', 'inventarios', 'valor'), null, 'Inventarios es su inicio (Finanzas ya no lo ve sin finanzas.leer)');
  // Equipos + «Pagos y costos»: desde el orden de la barra del 2026-12-03 (David), Inventarios va antes que Equipos, así que su
  // primer módulo es Inventarios sin inventario.leer y su inicio es Finanzas › Nómina productiva (AUD-53).
  assert.deepEqual(nav.pantallaInicio(canDe(P.pagos_equipos)), { module: 'finanzas', tab: 'nomina' });
  assert.equal(volver('pagos_equipos', 'finanzas', 'nomina'), null);
  assert.deepEqual(volver('pagos_equipos', 'equipos', 'vidautil'), nomina);
  assert.deepEqual(volver('pagos_equipos', 'inventarios', 'compras'), nomina);
  assert.equal(volver('solo_inteligencia', 'inteligencia-negocios', 'hoy'), null);
  // Sin ningún módulo, el inicio es Mi cuenta.
  assert.deepEqual(nav.pantallaInicio(canDe(P.sin_modulos)), { module: 'cuenta', tab: null });
  assert.equal(volver('sin_modulos', 'cuenta', null), null);
});

// Cada módulo dibuja el botón de volver que le da `volver(pestaña)` con su pestaña actual (como DashboardPage: botonVolver con la
// sesión): «Órdenes» a quien ve Órdenes, «Inicio» a quien no y nada en su pantalla de inicio (AUD-66, en cada módulo).
const MODULOS_VOLVER = {
  produccion: ['components/produccion/ProduccionPage.jsx', { flowModel: null, orders: [] }],
  equipos: ['components/equipos/EquiposPage.jsx', {}],
  logistica: ['components/logistica/LogisticaPage.jsx', {}],
  inventarios: ['components/inventarios/InventariosPage.jsx', {}],
  finanzas: ['components/finanzas/FinanzasPage.jsx', {}],
  'inteligencia-negocios': ['components/inteligencia/InteligenciaPage.jsx', { flowModel: null }],
  dentistas: ['components/dentistas/DentistasPage.jsx', { orders: [] }],
  configuracion: ['components/configuracion/ConfiguracionPage.jsx', {}],
};
async function botonDe(modulo, permisos) {
  const { SessionProvider } = await vite.ssrLoadModule('/src/lib/session.jsx');
  const [ruta, props] = MODULOS_VOLVER[modulo];
  const { default: Pagina } = await vite.ssrLoadModule(`/src/${ruta}`);
  const can = canDe(permisos);
  const volver = (pestana) => {
    const b = nav.botonVolver(modulo, pestana, can);
    return b && { etiqueta: b.etiqueta, ir: () => {} };
  };
  const html = renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(SessionProvider, { initial: sesion(permisos) },
    React.createElement(Pagina, { volver, quickNav: null, onNavigateModule: () => {}, ...props }))));
  const m = html.match(/data-testid="modulo-volver"[^>]*>([\s\S]*?)<\/button>/);
  return m ? m[1].replace(/<[^>]+>/g, '').trim() : null;
}

test('AUD-66 · cada módulo dibuja «← Órdenes», «← Inicio» o ningún botón según la sesión y su pestaña actual', async () => {
  const P = await perfiles();
  const sinOrdenes = P.todo.filter((p) => !nav.MODULES.find((m) => m.id === 'ordenes').read.includes(p));
  assert.deepEqual(nav.pantallaInicio(canDe(sinOrdenes)), { module: 'produccion', tab: null }, 'sin Órdenes, su inicio es Producción');
  for (const modulo of Object.keys(MODULOS_VOLVER)) {
    // Quien ve Órdenes no nota cambios: «Órdenes» en cada módulo.
    assert.equal(await botonDe(modulo, P.todo), 'Órdenes', `con Órdenes · ${modulo}`);
    // Quien no la ve: «Inicio», salvo en su pantalla de inicio (Producción), donde no hay botón.
    assert.equal(await botonDe(modulo, sinOrdenes), modulo === 'produccion' ? null : 'Inicio', `sin Órdenes · ${modulo}`);
  }
  // Solo «Pagos y costos»: Finanzas abre en Nómina productiva, su pantalla de inicio (AUD-53), sin botón; Inventarios, «Inicio».
  assert.equal(await botonDe('finanzas', P.pagos_costos), null, 'Finanzas › Nómina productiva sin botón');
  assert.equal(await botonDe('inventarios', P.pagos_costos), 'Inicio');
  // Recepción en la semilla de desarrollo ve Órdenes: «Órdenes» también en Nómina productiva.
  assert.equal(await botonDe('finanzas', P.recepcion_fabrica), 'Órdenes');
});

// SPEC-LOGISTICA RL-02: las claves viejas de Logística (direcciones guardadas, notificaciones y alertas) llevan a la vista nueva
// que las sustituye; las que no existen no abren nada.
test('RL-02 · Logística traduce sus claves anteriores a las vistas vigentes', async () => {
  const { vistaLogistica } = await vite.ssrLoadModule('/src/components/logistica/LogisticaPage.jsx');
  const esperado = { centro: 'tablero', flujo: 'tablero', consolidador: 'envios', empaque: 'envios', despacho: 'rutas', mensajero: 'entregas',
    recepcion: 'recolecciones', caja: 'caja', almacen: 'almacen', custodia: 'custodia', alertas: 'alertas', acuses: 'acuses' };
  for (const [vieja, nueva] of Object.entries(esperado)) assert.equal(vistaLogistica(vieja), nueva, vieja);
  assert.equal(vistaLogistica('no-existe'), null);
  assert.equal(vistaLogistica(null), null);
});
