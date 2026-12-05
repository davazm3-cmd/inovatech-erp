// Etapa 6 de la auditoría técnica del 2026-10-06 · navegación, inicio y barra ejecutiva, sin base de datos (lógica de presentación
// y render en servidor con la sesión de cada perfil). Cada punto con su caso positivo y su caso negativo:
//  · H-45: la dirección (`?modulo=…&pestana=…`) se valida con los permisos (leerDireccion, pantallaPedida, direccionDe) y con las
//    pestañas reales de cada página; anotarPestana reemplaza la entrada actual del historial sin pisar otra pantalla;
//  · H-47: una sesión sin módulos con contexto de captura va a /ordenes y sin contexto a «Mi cuenta»; la barra superior no pide
//    avisos sin permisos del laboratorio y no rotula a un dentista como «Usuario del laboratorio»;
//  · H-49: el aviso de configuración pendiente usa los nombres de Configuración, agrupa por categoría solo lo que la sesión puede
//    guardar (los permisos de escritura coinciden con los del servidor) y a los demás les da la línea corta;
//  · H-108: el módulo activo lleva aria-current="page";
//  · H-113: el estado vacío de Órdenes distingue «sin órdenes», «sin coincidencias» y «estado general vacío»;
//  · D-P14 (SPEC-PRODUCCION, retira AUD-101): la barra solo va en Producción, sin botón Desplegar / Compactar ni preferencia;
//    compacta al hacer scroll y en el teléfono (AUD-128);
//  · H-44: la barra desplazable cuenta lo que queda fuera de vista y convierte la rueda de Firefox (líneas) a píxeles.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { ROLES, PAGOS_Y_COSTOS } from '../apps/api/src/roles-propuestos.js';
import { AMBITOS } from '../apps/api/src/ajustes/base.js';

let vite, nav, operacion, vacios, barraEj, desplazable, topbar, estructura, session;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  nav = await vite.ssrLoadModule('/src/lib/navegacion.js');
  operacion = await vite.ssrLoadModule('/src/lib/operacion.js');
  vacios = await vite.ssrLoadModule('/src/lib/estadosVacios.js');
  barraEj = await vite.ssrLoadModule('/src/components/layout/ExecutiveBar.jsx');
  desplazable = await vite.ssrLoadModule('/src/components/ui/barra-desplazable.jsx');
  topbar = await vite.ssrLoadModule('/src/components/layout/TopBar.jsx');
  estructura = await vite.ssrLoadModule('/src/components/configuracion/estructura.js');
  session = await vite.ssrLoadModule('/src/lib/session.jsx');
});
after(async () => { await vite?.close(); });

const canDe = (permisos) => { const s = new Set(permisos); return (...p) => p.some((x) => s.has(x)); };
const NADA = canDe([]);
const COORD = canDe(ROLES.coordinacion.permisos);
const ALMACEN = canDe(ROLES.almacen.permisos);
const PAGOS = canDe(PAGOS_Y_COSTOS);

// ── H-45 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

async function pestanasDe(ruta) {
  const fuente = await readFile(`apps/web/src/${ruta}`, 'utf8');
  const bloque = fuente.match(/const TABS = \[([\s\S]*?)\n\];/);
  assert.ok(bloque, `TABS en ${ruta}`);
  return [...bloque[1].matchAll(/\{ id: '([^']+)'/g)].map((m) => m[1]);
}

test('H-45 · las pestañas que acepta la dirección son las de cada página (Producción: las 11)', async () => {
  // Restos de la etapa 6 (H-45): Producción restaura sus 11 pestañas (SPEC-PRODUCCION RP-03 retiró Restricciones y Detalle de orden); la que llega por la dirección se abre sin el filtro de la
  // navegación rápida (ProduccionPage, `desdeDireccion`).
  const paginas = {
    equipos: 'components/equipos/EquiposPage.jsx', logistica: 'components/logistica/LogisticaPage.jsx',
    inventarios: 'components/inventarios/InventariosPage.jsx', finanzas: 'components/finanzas/FinanzasPage.jsx',
    'inteligencia-negocios': 'components/inteligencia/InteligenciaPage.jsx', dentistas: 'components/dentistas/DentistasPage.jsx',
    produccion: 'components/produccion/ProduccionPage.jsx',
  };
  for (const [modulo, ruta] of Object.entries(paginas)) assert.deepEqual(nav.PESTANAS[modulo], await pestanasDe(ruta), `${modulo}: misma lista que TABS`);
  assert.equal(nav.PESTANAS.produccion.length, 11);
  const pagina = await readFile('apps/web/src/components/produccion/ProduccionPage.jsx', 'utf8');
  assert.match(pagina, /quickNav\.desdeDireccion && TABS\.some/, 'la pestaña de la dirección se abre tal cual');
  const tablero = await readFile('apps/web/src/pages/DashboardPage.jsx', 'utf8');
  assert.equal((tablero.match(/desdeDireccion: true/g) ?? []).length, 2, 'primera carga y «Atrás»/«Adelante» marcan la pestaña de la dirección');
  assert.deepEqual(nav.PESTANAS.configuracion, estructura.CATEGORIAS.map((c) => c.id));
  assert.equal(nav.PESTANAS.ordenes, undefined, 'Órdenes no lleva pestaña en la dirección');
});

test('CA-B02 (SPEC-INTELIGENCIA RB-02) · las claves anteriores abren la vista nueva y conservan la subvista', async () => {
  const { vistaInteligencia } = await vite.ssrLoadModule('/src/components/inteligencia/InteligenciaPage.jsx');
  const TODO = () => true;
  const casos = [
    ['operacional', 'produccion', 'flujo'], ['productividad', 'calidad', 'estacion'], ['rentabilidad', 'ventas', 'rentabilidad'],
    ['clientes', 'ventas', 'clientes'], ['finanzas', 'areas', undefined], ['inventario', 'areas', undefined], ['logistica', 'areas', undefined],
    ['estrategias', 'metas', undefined], ['salud', 'confianza', undefined],
    ['hoy', 'hoy', undefined], ['produccion', 'produccion', undefined], ['calidad', 'calidad', undefined], ['ventas', 'ventas', undefined],
    ['metas', 'metas', undefined], ['areas', 'areas', undefined], ['confianza', 'confianza', undefined],
  ];
  for (const [clave, vista, subvista] of casos) {
    const dir = nav.leerDireccion(`?modulo=inteligencia-negocios&pestana=${clave}`, TODO);
    assert.equal(dir?.module, 'inteligencia-negocios', `${clave}: abre Inteligencia`);
    assert.deepEqual(vistaInteligencia(dir.tab), { tab: vista, sub: subvista }, `${clave} → ${vista}${subvista ? ` › ${subvista}` : ''}`);
  }
  assert.equal(nav.leerDireccion('?modulo=inteligencia-negocios&pestana=inexistente', TODO).tab, null, 'una clave desconocida no abre nada');
});

test('CA-D02 (SPEC-DENTISTAS RD-02) · las claves anteriores de Dentistas abren la vista nueva y Preferencias su subvista (Estadísticas sigue, DD-1)', async () => {
  const { vistaDentistas } = await vite.ssrLoadModule('/src/components/dentistas/DentistasPage.jsx');
  const TODO = () => true;
  const casos = [
    ['resumen', 'clinicas', undefined], ['estadisticas', 'estadisticas', undefined], ['cuenta', 'clinicas', undefined], ['preferencias', 'doctores', 'preferencias'],
    ['clinicas', 'clinicas', undefined], ['doctores', 'doctores', undefined], ['historial', 'historial', undefined], ['notas', 'notas', undefined],
    ['archivos', 'archivos', undefined],
  ];
  for (const [clave, vista, subvista] of casos) {
    const dir = nav.leerDireccion(`?modulo=dentistas&pestana=${clave}`, TODO);
    assert.equal(dir?.module, 'dentistas', `${clave}: abre Dentistas`);
    assert.deepEqual(vistaDentistas(dir.tab), { tab: vista, sub: subvista }, `${clave} → ${vista}${subvista ? ` › ${subvista}` : ''}`);
  }
  assert.equal(nav.leerDireccion('?modulo=dentistas&pestana=inexistente', TODO).tab, null, 'una clave desconocida no abre nada');
});

test('H-45 · positivo: la dirección abre el módulo y la pestaña que la sesión puede abrir', () => {
  assert.deepEqual(nav.leerDireccion('?modulo=produccion&pestana=capacidad', COORD), { module: 'produccion', tab: 'capacidad' });
  for (const t of ['inspeccion', 'no-conformidades', 'historial']) {
    assert.deepEqual(nav.leerDireccion(`?modulo=produccion&pestana=${t}`, COORD), { module: 'produccion', tab: t }, `restos de H-45: ${t} se restaura`);
  }
  for (const t of ['restricciones', 'orden']) {
    assert.deepEqual(nav.leerDireccion(`?modulo=produccion&pestana=${t}`, COORD), { module: 'produccion', tab: null }, `SPEC-PRODUCCION RP-03: ${t} ya no es pestaña`);
  }
  for (const [vieja, nueva] of [['alertas', 'atender'], ['catalogo', 'equipos'], ['ficha', 'equipos'], ['financiero', 'vidautil']]) {
    assert.deepEqual(nav.leerDireccion(`?modulo=equipos&pestana=${vieja}`, COORD), { module: 'equipos', tab: nueva }, `SPEC-EQUIPOS RE-02: ${vieja} abre ${nueva}`);
  }
  assert.deepEqual(nav.leerDireccion('?modulo=inventarios&pestana=existencias', ALMACEN), { module: 'inventarios', tab: 'existencias' });
  assert.deepEqual(nav.leerDireccion('?modulo=finanzas&pestana=nomina', PAGOS), { module: 'finanzas', tab: 'nomina' });
  assert.deepEqual(nav.leerDireccion('?modulo=ordenes', COORD), { module: 'ordenes', tab: null });
  assert.deepEqual(nav.leerDireccion('?modulo=cuenta', NADA), { module: 'cuenta', tab: null }, 'Mi cuenta la abre cualquier sesión');
  assert.deepEqual(nav.leerDireccion('?modulo=configuracion&pestana=estaciones', canDe(['produccion.configurar'])), { module: 'configuracion', tab: 'estaciones' },
    'en Configuración la categoría la resuelve la página');
});

test('H-45 · negativo: módulo o pestaña que la sesión no puede abrir, inexistente o con texto extraño', async () => {
  const { puedeAbrir } = await vite.ssrLoadModule('/src/lib/orderConfig.js');
  assert.equal(nav.leerDireccion('?modulo=finanzas&pestana=cxc', ALMACEN), null, 'Almacén no ve Finanzas');
  assert.equal(nav.leerDireccion('?modulo=inexistente', COORD), null);
  assert.equal(nav.leerDireccion('', COORD), null, 'sin módulo, nada que pedir');
  assert.equal(puedeAbrir('inventarios', 'valor', ALMACEN), false, 'AUD-03: Almacén no abre Valor');
  // La clave anterior «valor» es hoy la vista «Valor y reportes»; sin el permiso de costos la página no le muestra Valor, solo Reportes.
  assert.deepEqual(nav.leerDireccion('?modulo=inventarios&pestana=valor', ALMACEN), { module: 'inventarios', tab: 'reportes' }, 'AUD-03: Almacén cae en Reportes, sin Valor');
  assert.deepEqual(nav.leerDireccion('?modulo=finanzas&pestana=cxc', PAGOS), { module: 'finanzas', tab: null }, 'DEC-5: «Pagos y costos» no abre CxC');
  assert.deepEqual(nav.leerDireccion('?modulo=produccion&pestana=nc', COORD), { module: 'produccion', tab: null }, 'clave rápida que no es pestaña');
  assert.deepEqual(nav.leerDireccion('?modulo=inventarios&pestana=%3Cscript%3E', ALMACEN), { module: 'inventarios', tab: null });
  assert.deepEqual(nav.leerDireccion('?modulo=ordenes&pestana=historial', COORD), { module: 'ordenes', tab: null });
});

test('H-45 · pantallaPedida cae en la pantalla de inicio (AUD-53) y direccionDe escribe solo pestañas válidas', () => {
  assert.deepEqual(nav.pantallaPedida('?modulo=finanzas', ALMACEN), { module: 'ordenes', tab: null }, 'Almacén: su primer módulo');
  assert.deepEqual(nav.pantallaPedida('', PAGOS), { module: 'finanzas', tab: 'nomina' }, '«Pagos y costos»: Finanzas › Nómina productiva');
  assert.deepEqual(nav.pantallaPedida('', NADA), { module: 'cuenta', tab: null });
  assert.equal(nav.direccionDe('produccion', 'capacidad', COORD), '?modulo=produccion&pestana=capacidad');
  assert.equal(nav.direccionDe('produccion', 'nc', COORD), '?modulo=produccion', 'clave rápida que no es pestaña: sin pestaña');
  assert.equal(nav.direccionDe('inventarios', 'valor', ALMACEN), '?modulo=inventarios', 'pestaña sin permiso: sin pestaña');
});

test('H-45 · anotarPestana reemplaza la entrada actual, conserva el estado del enrutador y no pisa otra pantalla', () => {
  const llamadas = [];
  const previo = globalThis.window;
  const ventana = (href) => ({ location: { href }, history: { state: { idx: 3, key: 'k' }, replaceState: (...a) => llamadas.push(a) } });
  try {
    globalThis.window = ventana('http://x/?modulo=inventarios&pestana=resumen');
    nav.anotarPestana('inventarios', 'existencias', ALMACEN, 'ordenes');
    assert.deepEqual(llamadas.pop(), [{ idx: 3, key: 'k' }, '', '/?modulo=inventarios&pestana=existencias']);
    // Sin módulo en la dirección: se anota si es el de inicio…
    globalThis.window = ventana('http://x/');
    nav.anotarPestana('finanzas', 'nomina', PAGOS, 'finanzas');
    assert.deepEqual(llamadas.pop()[2], '/?modulo=finanzas&pestana=nomina');
    // …y no si es otro módulo, ni cuando la dirección ya cambió de módulo, ni si ya dice lo mismo.
    nav.anotarPestana('inventarios', 'existencias', ALMACEN, 'ordenes');
    globalThis.window = ventana('http://x/?modulo=ordenes');
    nav.anotarPestana('inventarios', 'existencias', ALMACEN, 'ordenes');
    globalThis.window = ventana('http://x/?modulo=inventarios&pestana=existencias');
    nav.anotarPestana('inventarios', 'existencias', ALMACEN, 'ordenes');
    assert.equal(llamadas.length, 0);
    // Una clave que no es pestaña se quita de la dirección; Inspección ya se anota (restos de H-45).
    globalThis.window = ventana('http://x/?modulo=produccion&pestana=tablero');
    nav.anotarPestana('produccion', 'nc', COORD, 'ordenes');
    assert.deepEqual(llamadas.pop()[2], '/?modulo=produccion');
    nav.anotarPestana('produccion', 'inspeccion', COORD, 'ordenes');
    assert.deepEqual(llamadas.pop()[2], '/?modulo=produccion&pestana=inspeccion');
  } finally {
    globalThis.window = previo;
  }
});

// ── H-47 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-47 · sin módulos: con contexto de captura a /ordenes; sin contexto a «Mi cuenta»; mientras carga, nada', () => {
  assert.equal(nav.destinoSinModulos({ cargado: true, puedeCapturar: true }), '/ordenes');
  assert.equal(nav.destinoSinModulos({ cargado: true, puedeCapturar: false }), 'cuenta');
  assert.equal(nav.destinoSinModulos({ cargado: false, puedeCapturar: false }), null);
  assert.equal(nav.destinoSinModulos(null), null);
  // «Mi cuenta» pedida por la dirección se respeta también con contexto de captura (perfil y sesiones del dentista); otro módulo no.
  assert.equal(nav.destinoSinModulos({ cargado: true, puedeCapturar: true }, 'cuenta'), 'cuenta');
  assert.equal(nav.destinoSinModulos({ cargado: true, puedeCapturar: true }, 'produccion'), '/ordenes');
  assert.equal(nav.destinoSinModulos({ cargado: false, puedeCapturar: true }, 'cuenta'), null);
});

const sesionDe = (s) => ({ status: 'ready', error: null, entorno: 'desarrollo',
  session: { user_id: 'u', display_name: 'Persona · SINTÉTICA', roles: [], csrf_token: 't', lab_capabilities: [], linked_dentist_ids: [], environment: 'desarrollo', ...s } });
const barraSuperior = (s, activo = 'ordenes', modulos = []) => renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' },
  React.createElement(session.SessionProvider, { initial: sesionDe(s) },
    React.createElement(topbar.default, { modules: modulos, activeModule: activo, onModuleChange: () => {}, onOpenMobileNav: () => {}, onOpenCuenta: () => {} }))));

test('H-47 · rótulo de la cuenta: personal del laboratorio con su puesto; dentista y cuenta sin permisos, sin «Usuario del laboratorio»', () => {
  assert.equal(topbar.rotuloCuenta({ lab_capabilities: ['ordenes.leer'], position: 'Coordinación', roles: ['Coordinación'] }), 'Coordinación');
  assert.equal(topbar.rotuloCuenta({ lab_capabilities: ['ordenes.leer'], roles: [] }), 'Usuario del laboratorio');
  assert.equal(topbar.rotuloCuenta({ lab_capabilities: [], linked_dentist_ids: ['d'] }), 'Dentista');
  assert.equal(topbar.rotuloCuenta({ lab_capabilities: [], linked_dentist_ids: [] }), 'Sin permisos del laboratorio');
});

test('H-47 y H-108 · la barra superior pide avisos solo con permisos del laboratorio y anuncia el módulo activo', async () => {
  const { MODULES } = await vite.ssrLoadModule('/src/lib/orderConfig.js');
  const modulos = MODULES.filter((m) => ['ordenes', 'produccion'].includes(m.id));
  const lab = barraSuperior({ lab_capabilities: ['ordenes.leer', 'produccion.leer'] }, 'produccion', modulos);
  assert.match(lab, /aria-label="Notificaciones"/, 'el personal del laboratorio ve el panel de avisos');
  const actual = [...lab.matchAll(/<button[^>]*aria-current="page"[^>]*>/g)];
  assert.equal(actual.length, 1, 'un solo módulo marcado como actual');
  assert.match(lab, /aria-current="page"[^>]*>[\s\S]*?Producción/, 'Producción es el módulo actual');
  const dentista = barraSuperior({ linked_dentist_ids: ['d'] }, 'cuenta');
  assert.doesNotMatch(dentista, /aria-label="Notificaciones"/, 'sin permisos de laboratorio no se monta (el servidor respondería 403)');
  assert.doesNotMatch(dentista, /Usuario del laboratorio/);
  assert.doesNotMatch(dentista, /aria-current="page"/, 'sin módulos, ninguno actual');
});

// ── H-49 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const ESTRUCTURA_VACIA = { settings: { 'produccion.capacidad': null, 'produccion.plazos': null, 'produccion.restricciones': null, 'laboratorio.operacion': null } };

test('H-49 · los ajustes pendientes llevan el nombre de Configuración, su categoría y los permisos de escritura del servidor', () => {
  const p = operacion.configuracionPendiente(ESTRUCTURA_VACIA);
  assert.deepEqual(p.map((x) => [x.clave, x.nombre, x.categoria, x.categoriaNombre]), [
    ['produccion.capacidad', 'Capacidad y estándares por estación', 'estaciones', 'Estaciones y rutas'],
    ['produccion.plazos', 'Plazos sugeridos de compromiso', 'estaciones', 'Estaciones y rutas'],
    ['produccion.restricciones', 'Cuello de botella y saturación', 'estaciones', 'Estaciones y rutas'],
    ['laboratorio.operacion', 'Parámetros de operación: inicio de semana', 'laboratorio', 'Laboratorio'],
  ]);
  for (const x of p) {
    assert.deepEqual([...x.escribir].sort(), [...AMBITOS[x.clave].escribir].sort(), `${x.clave}: mismos permisos de escritura que el servidor`);
    assert.doesNotMatch(x.nombre, /\./, `${x.clave}: sin clave técnica en el nombre`);
  }
  // Negativo: con los ajustes (y el inicio de semana) no hay nada pendiente; sin estructura no se informa nada.
  assert.deepEqual(operacion.configuracionPendiente({ settings: { 'produccion.capacidad': {}, 'produccion.plazos': {}, 'produccion.restricciones': {},
    'laboratorio.operacion': { dia_inicio_semana: 'lunes' } } }), []);
  assert.deepEqual(operacion.configuracionPendiente({ settings: { 'produccion.capacidad': {}, 'produccion.plazos': {}, 'produccion.restricciones': {},
    'laboratorio.operacion': { moneda: 'MXN' } } }).map((x) => x.clave), ['laboratorio.operacion'], 'falta solo el inicio de semana');
  assert.deepEqual(operacion.configuracionPendiente(null), []);
});

test('H-49 · el aviso ofrece enlace solo a quien puede guardar; a los demás, la línea corta', () => {
  const p = operacion.configuracionPendiente(ESTRUCTURA_VACIA);
  const admin = operacion.avisoConfiguracion(p, canDe(['configuracion.gestionar']));
  assert.deepEqual(admin.grupos.map((g) => [g.categoria, g.nombres.length]), [['estaciones', 3], ['laboratorio', 1]]);
  assert.equal(admin.ajenos, 0);
  const prod = operacion.avisoConfiguracion(p, canDe(['produccion.configurar', 'produccion.leer']));
  assert.deepEqual(prod.grupos.map((g) => g.categoria), ['estaciones'], 'quien configura Producción no recibe el enlace del laboratorio');
  assert.equal(prod.ajenos, 1);
  const tecnico = operacion.avisoConfiguracion(p, canDe(ROLES.tecnico.permisos));
  assert.deepEqual([tecnico.grupos, tecnico.ajenos], [[], 4], 'quien no configura nada: sin enlaces');
});

test('H-49 · render del aviso: nombres para personas con enlace a Configuración, o la línea corta sin nombres técnicos', async () => {
  const { default: Aviso } = await vite.ssrLoadModule('/src/components/layout/AvisoConfiguracion.jsx');
  const p = operacion.configuracionPendiente(ESTRUCTURA_VACIA);
  const conPermiso = renderToStaticMarkup(React.createElement(Aviso, { pendientes: p, can: canDe(['configuracion.gestionar']), onAbrir: () => {} }));
  assert.match(conPermiso, /Capacidad y estándares por estación/);
  assert.match(conPermiso, /data-testid="aviso-configuracion-ir-estaciones"/);
  assert.match(conPermiso, /Configuración › Laboratorio/);
  assert.doesNotMatch(conPermiso, /produccion\.|laboratorio\.operacion/);
  const sinPermiso = renderToStaticMarkup(React.createElement(Aviso, { pendientes: p, can: NADA, onAbrir: () => {} }));
  assert.match(sinPermiso, /Faltan ajustes del laboratorio; pídalos a la administración/);
  assert.doesNotMatch(sinPermiso, /aviso-configuracion-ir-|Capacidad y estándares/);
  assert.equal(renderToStaticMarkup(React.createElement(Aviso, { pendientes: [], can: NADA })), '', 'sin pendientes, sin aviso');
});

// ── H-113 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-113 · estado vacío de Órdenes: sin órdenes, sin coincidencias o estado general vacío', () => {
  assert.equal(vacios.estadoVacioOrdenes({ total: 0, hayFiltros: false, pestana: 'all' }), 'sin-ordenes');
  assert.equal(vacios.estadoVacioOrdenes({ total: 0, hayFiltros: true, pestana: 'devuelta' }), 'sin-ordenes', 'sin órdenes manda aunque haya filtros');
  assert.equal(vacios.estadoVacioOrdenes({ total: 5, hayFiltros: true, pestana: 'all' }), 'sin-coincidencias');
  assert.equal(vacios.estadoVacioOrdenes({ total: 5, hayFiltros: true, pestana: 'devuelta' }), 'sin-coincidencias');
  assert.equal(vacios.estadoVacioOrdenes({ total: 5, hayFiltros: false, pestana: 'devuelta' }), 'estado-vacio');
  // Restos de la etapa 6: «Todavía no hay órdenes» solo si el servidor dice que no hay ninguna (hay_ordenes).
  assert.equal(vacios.estadoVacioOrdenes({ total: 0, hayFiltros: false, pestana: 'all', hayOrdenes: false }), 'sin-ordenes');
  assert.equal(vacios.estadoVacioOrdenes({ total: 0, hayFiltros: false, pestana: 'all', hayOrdenes: true }), 'sin-recientes');
  assert.equal(vacios.estadoVacioOrdenes({ total: 3, hayFiltros: true, pestana: 'all', hayOrdenes: true }), 'sin-coincidencias');
});

test('H-113 · estado vacío del Tablero de Flujo: filtros sin resultado, sin órdenes o sin unidades', () => {
  assert.equal(vacios.estadoVacioTablero({ total: 4, hayFiltros: true, hayOrdenes: true }), 'sin-coincidencias');
  assert.equal(vacios.estadoVacioTablero({ total: 4, hayFiltros: false, hayOrdenes: true }), null, 'con unidades y sin filtros no está vacío');
  assert.equal(vacios.estadoVacioTablero({ total: 0, hayFiltros: true, hayOrdenes: false }), 'sin-ordenes');
  assert.equal(vacios.estadoVacioTablero({ total: 0, hayFiltros: false, hayOrdenes: true }), 'sin-unidades');
  assert.equal(vacios.estadoVacioTablero({ total: 0, hayFiltros: false, hayOrdenes: null }), 'sin-unidades', 'sin saberlo no dice que no hay órdenes');
});

// ── D-P14 y AUD-128 ──────────────────────────────────────────────────────────────────────────────────────────────────────────

// SPEC-PRODUCCION D-P14 (2026-11-28): la barra solo se muestra en Producción, donde nunca fue plegable; se borró el botón
// Desplegar / Compactar y la preferencia por persona (AUD-101). Producción la compacta al hacer scroll (`compact`).
test('D-P14 · la barra no tiene botón Desplegar / Compactar; `compact` elige el modo', () => {
  assert.equal(barraEj.modoBarra, undefined, 'sin modo plegable');
  assert.equal(barraEj.leerPreferenciaBarra, undefined, 'sin preferencia por persona');
  assert.equal(barraEj.guardarPreferenciaBarra, undefined);
  const kpis = [{ id: 'throughput', label: 'Producción diaria', hint: 'h', display: '3' }, { id: 'wip', label: 'Trabajo en proceso', hint: 'h', display: '9' }];
  const compacta = renderToStaticMarkup(React.createElement(barraEj.default, { kpis, compact: true, plegable: true, onAlternar: () => {} }));
  assert.match(compacta, /data-modo="compacta"/);
  assert.doesNotMatch(compacta, /barra-ejecutiva-alternar|Desplegar|Compactar/, 'sin botón aunque se pida plegable');
  const completa = renderToStaticMarkup(React.createElement(barraEj.default, { kpis, compact: false }));
  assert.match(completa, /data-modo="completa"/);
  assert.doesNotMatch(completa, /barra-ejecutiva-alternar/);
});

// AUD-128 (2026-10-08): en el teléfono (menos de 768 px) la barra va compacta.
test('AUD-128 · teléfono: la consulta de ancho no cambia y la barra compacta no lleva botón', () => {
  assert.equal(barraEj.CONSULTA_TELEFONO, '(max-width: 767.98px)');
  const previo = globalThis.window;
  try {
    globalThis.window = { matchMedia: (q) => ({ matches: q === barraEj.CONSULTA_TELEFONO, addEventListener() {}, removeEventListener() {} }) };
    const kpis = [{ id: 'wip', label: 'Trabajo en Proceso', hint: 'x', display: '3', value: 3 }];
    const tel = renderToStaticMarkup(React.createElement(barraEj.default, { kpis, compact: false }));
    assert.match(tel, /data-modo="compacta"/, 'en el teléfono va compacta aunque se pida completa');
    assert.doesNotMatch(tel, /barra-ejecutiva-alternar/);
  } finally {
    globalThis.window = previo;
  }
});

// ── H-44 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-44 · fuera de vista: cuenta los elementos recortados a cada lado (uno parcialmente visible cuenta)', () => {
  const caja = { left: 100, right: 500 };
  const r = (left, width) => ({ left, right: left + width, width });
  assert.deepEqual(desplazable.fueraDeVista(caja, [r(20, 70), r(95, 50), r(150, 100), r(480, 60), r(600, 80)]), { izquierda: 2, derecha: 2 });
  assert.deepEqual(desplazable.fueraDeVista(caja, [r(100, 100), r(200, 300)]), { izquierda: 0, derecha: 0 }, 'todo cabe: sin flechas');
  assert.deepEqual(desplazable.fueraDeVista(caja, [r(700, 0)]), { izquierda: 0, derecha: 0 }, 'elementos ocultos (ancho 0) no cuentan');
});

test('H-44 · rueda: Firefox entrega líneas o páginas y se convierten a píxeles; Chromium ya da píxeles', () => {
  assert.deepEqual(desplazable.pixelesRueda({ deltaMode: 0, deltaX: 0, deltaY: 100 }), { x: 0, y: 100 });
  assert.deepEqual(desplazable.pixelesRueda({ deltaMode: 1, deltaX: 0, deltaY: 3 }), { x: 0, y: 48 });
  assert.deepEqual(desplazable.pixelesRueda({ deltaMode: 2, deltaX: 0, deltaY: 1 }, 600), { x: 0, y: 600 });
});
