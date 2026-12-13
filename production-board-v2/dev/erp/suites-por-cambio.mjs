// Suites de navegador por módulo tocado (opción 3 del CI, David 2026-11-24). Recibe los archivos que cambió un pull
// request (rutas desde la raíz del repositorio, uno por renglón en la entrada estándar o como argumentos) y devuelve en JSON
// las suites de navegador de los módulos tocados, repartidas en partes de hasta 12 para correrlas en paralelo. Una suite es
// `tests/<n>.e2e.mjs` (node --test), `tests/<n>-browser.mjs` o `tests/<n>.browser.mjs` (node), o `configuracion-browser`
// (node tests/configuracion-browser/run.mjs). `logistica-acciones-browser` no es suite propia: continúa en la misma base el
// envío de `logistica-browser` (ERP-LOCAL-MAC §5) y corre dentro de esa suite:
//   {"suites":[…],"partes":[{"parte":1,"suites":"a b c"},…],"motivos":[…]}
// Reglas, de lo más preciso a lo más amplio:
//  · una suite cambiada en el PR se corre;
//  · un archivo de un módulo (web, API o `shared/`) suma las suites de ese módulo según MODULOS;
//  · un componente de Captura suma además las suites que usan sus `data-capture-id` (`captura.<componente>.`) y las de
//    Captura cuyo nombre lleva una palabra del archivo (`captura-revision.js` → `*revision*`); un componente de otro
//    módulo con «Captura» o «Portal» en el nombre (`ConceptosCapturaConfig.jsx`) cuenta también como de Captura;
//  · el núcleo (App, main, lib, layout, ui, auth, el arranque de la API, `shared/` sin módulo, dependencias) o una selección
//    de más de MAX_SUITES no se corre por partes: se corren las suites cambiadas más HUMO y `completo` recomienda el CI
//    completo a mano antes de fusionar en dev (sus minutos se pagan); antes del PR a main es obligatorio (AGENTS.md);
//  · documentación, migraciones y pruebas sin navegador no suman nada: el job barato ya las cubre.
// El CI completo con navegador sigue siendo obligatorio antes de cada PR de dev a main (AGENTS.md, Infraestructura).
// A mano: `--manual "a b c"` corre esas suites; `--manual no-erp` corre todas las que el CI completo no corre (las que no
// empiezan con `erp-`, salvo las cuatro de instalación que ya corren en los jobs `api` y `navegador`).
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';

const raiz = fileURLToPath(new URL('../../', import.meta.url));
export const TAMANO_PARTE = 12;
export const MAX_SUITES = 24;
// Humo cuando no se puede acotar: alta nativa de Captura, estados de órdenes, el recorrido general, la navegación y el barrido de
// fechas visibles en todas las pantallas (B1, David 2026-12-05).
export const HUMO = ['erp-browser', 'erp-captura-nativa', 'erp-ordenes-estados', 'erp-navegacion-etapa6', 'erp-fechas-visibles'];

// Módulo → expresión sobre el nombre de la suite (sin `tests/` ni `.e2e.mjs`).
export const MODULOS = {
  captura: /^(captura-|erp-captura-|erp-lectura-clinica$|ordenes-lista-portal$|erp-recarga-parte$)/,
  ordenes: /^(erp-(ordenes|orden-pagina|paginacion-ordenes|por-decidir-ordenes|cancelacion|correcciones|rutas-alternas|respuesta-perdida|precio-aprobacion)|ordenes-)/,
  produccion: /^(erp-(paginacion-produccion|tablero-barras|tiempos|bloques|bloque-a|seguimiento|cierre|up-pagina)|estacion|etiqueta-unidad|rutas-browser$)/,
  inventarios: /^(erp-(b8-vistas|recepcion|conteo|compras|material|inventario|surtido|reservas|recetas|pieza-entera|recall-pacientes|diferencias|devolucion-proveedor|paginacion-consumo|excedente|custodia)|ordenes-resumen-material$)/,
  cuarentena: /^erp-cuarentena/,
  finanzas: /^erp-(b8-vistas|finanzas|caja|cartera|ingreso|pagos|concesiones|vencidos|nomina|precio|avisos-cxp|equipos-costos)/,
  logistica: /^(erp-(b8-vistas|custodia|bloques|reservas|paneles-f6)|logistica-)/,
  configuracion: /^(configuracion-|cambios-sin-guardar|erp-(invitacion|nombre-visible|instalacion-datos|formularios|arranque)|dentistas-permisos)/,
  dentistas: /^(dentistas-|erp-(captura-s5|vencidos-dentistas|dentistas-pagina)|captura-(s4-precios-dentistas|usuarios-portal))/,
  equipos: /^erp-equipos/,
  inteligencia: /^(erp-(arranque|bloques|pantallas|paneles-f6)|inteligencia-browser$|estimaciones-browser$)/,
  instalacion: /^(instalacion|erp-instalacion)/,
};

// Directorio o archivo → módulo. Lo que no aparece aquí y vive en web, API o shared cuenta como núcleo.
const WEB_COMPONENTES = {captura: 'captura', dental: 'captura', ordenes: 'ordenes', produccion: 'produccion', kanban: 'produccion',
  flow: 'produccion', inventarios: 'inventarios', surtido: 'inventarios', cuarentena: 'cuarentena', finanzas: 'finanzas',
  destajo: 'finanzas', logistica: 'logistica', configuracion: 'configuracion', dentistas: 'dentistas', equipos: 'equipos',
  inteligencia: 'inteligencia'};
const WEB_PAGINAS = {CapturaOrdenPage: 'captura', OrdenesCapturaPage: 'captura', BandejaPorAceptarPage: 'captura',
  'captura-orden': 'captura', CuarentenaPage: 'cuarentena', EstacionPage: 'produccion',
  DashboardPage: 'produccion'};
const API_MODULOS = [[/^captura-|^clientes-importacion$|^correccion-ordenes$/, 'captura'], [/^tablero-ordenes$|^rutas$/, 'ordenes'],
  [/^(produccion|tablero-produccion|calidad|tiempos|escaneo)$/, 'produccion'], [/^(inventarios|recetas)$/, 'inventarios'],
  [/^finanzas|^destajo$/, 'finanzas'], [/^logistica$/, 'logistica'], [/^(configuracion|ajustes|catalogos|avisos|cuenta|archivos)$/, 'configuracion'],
  [/^dentistas/, 'dentistas'], [/^equipos$/, 'equipos'], [/^inteligencia$/, 'inteligencia']];
// apps/api/src/dominio: mismo criterio por nombre, más los que no llevan el nombre del módulo.
const API_DOMINIO = [[/^captura-|^procesarFotoCaptura$/, 'captura'],
  [/^(ordenes|ordenes-hechos|filtros-ordenes|corte-ordenes|version-lectura|version-tablero|rutas|ruta-automatica)$/, 'ordenes'],
  [/^(tablero-produccion|corte-produccion|tiempos|flujo|unidades-elegibles|consumo-unidades)$/, 'produccion'],
  [/^(inventarios|reservas|diferencias|custodia|consistencia-inventario|demanda-original|demanda-reemplazo|caducidad)$/, 'inventarios'],
  [/^(finanzas|finanzas-cxp|destajo|ingreso-neto|pago-anticipado|rentabilidad|crm)$/, 'finanzas'], [/^inteligencia/, 'inteligencia']];

const kebab = s => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const GENERICAS = new Set(['orden', 'ordene', 'trabajo', 'panel', 'page', 'captura', 'formulario', 'estado', 'lista', 'campo', 'vista']);
// Palabras del nombre, sin la «s» final (`CapturaCatalogosCampos` → catalogo, campo).
const palabrasDe = nombre => kebab(nombre).split(/[-_.]/).map(w => w.replace(/s$/, ''));
// Si ninguna suite de Captura coincide, además de las `erp-captura-*` y el humo, las que recorren alta, acciones y políticas.
const RESPALDO_CAPTURA = ['captura-ca161-acciones', 'captura-s2a-p1-p5', 'captura-s2a-p6-p9'];

// Devuelve {modulos:Set, nucleo:boolean, suitesDirectas:Set, palabras:Set, componentes:Set, motivos:[]} para los archivos.
export function clasificar(archivos) {
  const r = {modulos: new Set(), nucleo: false, suitesDirectas: new Set(), palabras: new Set(), componentes: new Set(), motivos: []};
  const modulo = (m, a) => {r.modulos.add(m); r.motivos.push(`${a} → ${m}`);};
  const nucleo = a => {r.nucleo = true; r.motivos.push(`${a} → núcleo (todas las erp-*)`);};
  for (const a of archivos.map(x => x.trim()).filter(Boolean)) {
    // El propio CI y este selector: se prueban con el humo.
    if (a === '.github/workflows/ci.yml') {nucleo(a); continue;}
    if (!a.startsWith('production-board-v2/')) continue;
    const p = a.slice('production-board-v2/'.length);
    let m;
    if ((m = /^tests\/([^/]+)\.e2e\.mjs$/.exec(p)) || (m = /^tests\/([^/]+[-.]browser)\.mjs$/.exec(p)) || (m = /^tests\/(configuracion-browser)\//.exec(p))) {
      r.suitesDirectas.add(m[1] === PAREJA_LOGISTICA ? 'logistica-browser' : m[1]); r.motivos.push(`${a} → suite cambiada`); continue;
    }
    if ((m = /^tests\/soporte\//.exec(p))) {nucleo(a); continue;}
    if (/^(package(-lock)?\.json|\.nvmrc|vite\.config\.[a-z]+|dev\/erp\/(entorno-prueba|compose|base-prueba|preparar|suites-por-cambio)\.mjs)$/.test(p)) {nucleo(a); continue;}
    if ((m = /^apps\/web\/src\/components\/([^/]+)\/(?:.*\/)?([^/]+)\.(jsx?|mjs|css)$/.exec(p))) {
      const mod = WEB_COMPONENTES[m[1]];
      if (!mod) {nucleo(a); continue;}
      modulo(mod, a);
      if (mod !== 'captura' && /Captura|Portal/.test(m[2])) modulo('captura', a);
      if (mod === 'captura' || /Captura|Portal/.test(m[2])) {r.componentes.add(kebab(m[2])); for (const w of palabrasDe(m[2])) r.palabras.add(w);}
      continue;
    }
    if ((m = /^apps\/web\/src\/pages\/([^/.]+)\.[a-z]+$/.exec(p))) {
      const mod = WEB_PAGINAS[m[1]];
      if (mod) {modulo(mod, a); if (mod === 'captura') r.componentes.add(kebab(m[1]));} else nucleo(a);
      continue;
    }
    if (/^apps\/web\//.test(p)) {nucleo(a); continue;}
    if ((m = /^apps\/api\/src\/(modulos|dominio)\/([^/.]+)(?:\/|\.m?js$)/.exec(p))) {
      const hallado = (m[1] === 'modulos' ? API_MODULOS : API_DOMINIO).find(([re]) => re.test(m[2]));
      if (!hallado) {nucleo(a); continue;}
      modulo(hallado[1], a);
      if (hallado[1] === 'captura') for (const w of palabrasDe(m[2].replace(/^captura-/, ''))) r.palabras.add(w);
      continue;
    }
    if (/^apps\/api\/src\//.test(p)) {nucleo(a); continue;}
    if ((m = /^shared\/captura-([^/.]+)\.mjs$/.exec(p))) {modulo('captura', a); for (const w of palabrasDe(m[1])) r.palabras.add(w); continue;}
    if (/^shared\//.test(p)) {nucleo(a); continue;}
    // apps/api/migrations, apps/api/test-erp, tests/*.test.mjs, docs y lo demás: sin navegador.
  }
  for (const w of [...r.palabras]) if (w.length < 5 || GENERICAS.has(w)) r.palabras.delete(w);
  return r;
}

export function seleccionar(archivos, {suites = listarSuites(), leer = nombre => leerSuite(nombre)} = {}) {
  const c = clasificar(archivos), elegidas = new Set();
  for (const s of c.suitesDirectas) if (suites.includes(s)) elegidas.add(s);
  for (const s of suites) {
    if (c.nucleo && s.startsWith('erp-')) elegidas.add(s);
    for (const m of c.modulos) if (MODULOS[m].test(s)) {
      // Captura tiene ~60 suites: de su módulo entran las que usan el componente o llevan la palabra del archivo; si
      // ninguna coincide, las `erp-captura-*`, RESPALDO_CAPTURA y el humo de Captura (más abajo).
      if (m !== 'captura') elegidas.add(s);
    }
  }
  if (c.modulos.has('captura')) {
    const deCaptura = suites.filter(s => MODULOS.captura.test(s));
    const finas = deCaptura.filter(s => [...c.palabras].some(w => s.includes(w))
      || (c.componentes.size && [...c.componentes].some(k => leer(s).includes(`captura.${k}.`))));
    for (const s of (finas.length ? finas : [...deCaptura.filter(x => x.startsWith('erp-')), ...RESPALDO_CAPTURA.filter(x => suites.includes(x))])) elegidas.add(s);
    // Siempre, como humo de Captura: alta nativa con envío, estados y acuse.
    for (const s of ['erp-captura-nativa', 'captura-s19-estados', 'captura-acuse-envio']) if (suites.includes(s)) elegidas.add(s);
  }
  let lista = [...elegidas].sort(), completo = null;
  if (c.nucleo || lista.length > MAX_SUITES) {
    completo = c.nucleo ? 'el cambio toca el núcleo' : `el cambio pide ${lista.length} suites (más de ${MAX_SUITES})`;
    lista = [...new Set([...[...c.suitesDirectas].filter(s => suites.includes(s)), ...HUMO.filter(s => suites.includes(s))])].sort();
  }
  const n = Math.ceil(lista.length / TAMANO_PARTE);
  const partes = Array.from({length: n}, (_, i) => ({parte: i + 1, suites: lista.filter((_, j) => j % n === i).join(' ')}));
  return {suites: lista, partes, completo, motivos: c.motivos};
}

export const PAREJA_LOGISTICA = 'logistica-acciones-browser';
export const listarSuites = () => {
  const f = readdirSync(`${raiz}tests`);
  return [...f.filter(x => x.endsWith('.e2e.mjs')).map(x => x.slice(0, -'.e2e.mjs'.length)),
    ...f.filter(x => /[-.]browser\.mjs$/.test(x)).map(x => x.slice(0, -'.mjs'.length)).filter(x => x !== PAREJA_LOGISTICA),
    ...(f.includes('configuracion-browser') ? ['configuracion-browser'] : [])].sort();
};
const archivoSuite = n => n === 'configuracion-browser' ? 'configuracion-browser/run.mjs' : /[-.]browser$/.test(n) ? `${n}.mjs` : `${n}.e2e.mjs`;
const cacheSuites = new Map();
const leerSuite = nombre => {
  if (!cacheSuites.has(nombre)) cacheSuites.set(nombre, readFileSync(`${raiz}tests/${archivoSuite(nombre)}`, 'utf8'));
  return cacheSuites.get(nombre);
};

// Las que ya corren en el CI completo: todas las erp-* y estas cuatro de instalación.
export const EN_CI_COMPLETO = ['instalacion', 'instalacion-navegacion', 'instalacion-aprobacion', 'instalacion-avisos'];
export function manual(pedido, {suites = listarSuites()} = {}) {
  const nombres = pedido.trim() === 'no-erp'
    ? suites.filter(s => !s.startsWith('erp-') && !EN_CI_COMPLETO.includes(s))
    : pedido.split(/[\s,]+/).filter(Boolean);
  const desconocidas = nombres.filter(n => !suites.includes(n));
  if (desconocidas.length) throw new Error(`Suites que no existen: ${desconocidas.join(', ')}`);
  const lista = [...new Set(nombres)].sort(), n = Math.ceil(lista.length / TAMANO_PARTE);
  return {suites: lista, partes: Array.from({length: n}, (_, i) => ({parte: i + 1, suites: lista.filter((_, j) => j % n === i).join(' ')})),
    completo: null, motivos: [`a mano: ${pedido.trim()}`]};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--manual') process.stdout.write(`${JSON.stringify(manual(process.argv[3] ?? ''))}\n`);
  else {
    const entrada = process.argv.length > 2 ? process.argv.slice(2) : readFileSync(0, 'utf8').split('\n');
    process.stdout.write(`${JSON.stringify(seleccionar(entrada))}\n`);
  }
}
