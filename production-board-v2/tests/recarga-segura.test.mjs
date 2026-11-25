// Regla de recarga al faltar una parte del portal (apps/web/src/lib/recargaSegura.js; David, 2026-11-19): marcas propias,
// marca general, escrituras en curso contadas por el cliente central (lib/api.js) y recarga única. El recorrido en el
// navegador está en tests/erp-recarga-parte.e2e.mjs.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let vite, r, api, g;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  // El mismo grafo de módulos: api.js y la prueba comparten el estado de recargaSegura.js.
  r = await vite.ssrLoadModule('/src/lib/recargaSegura.js');
  api = await vite.ssrLoadModule('/src/lib/api.js');
  g = await vite.ssrLoadModule('/src/lib/guardaSalida.js');
});
after(async () => { await vite?.close(); delete globalThis.window; delete globalThis.fetch; });

let recargas, almacen;
beforeEach(() => {
  r._reiniciarParaPruebas();
  recargas = 0;
  almacen = new Map();
  globalThis.window = {
    location: { reload: () => { recargas++; } },
    sessionStorage: { getItem: (k) => almacen.get(k) ?? null, setItem: (k, v) => { almacen.set(k, String(v)); } },
  };
});

const respuesta = () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
function fetchControlado() {
  let soltar;
  globalThis.fetch = () => new Promise((res) => { soltar = () => res(respuesta()); });
  return () => soltar();
}
const esperar = () => new Promise((res) => setTimeout(res, 0));
// Renderiza la parte fuera de React: lanza su promesa mientras no hay módulo.
const pedirParte = (Parte) => { try { Parte({}); } catch (p) { return p; } return null; };

test('las marcas propias mandan sobre la general y el cambio de módulo solo apaga la general', () => {
  assert.equal(r.motivoParaNoRecargar(), null);
  const quitar = r.registrarCambios('configuracion');
  assert.equal(r.motivoParaNoRecargar(), 'cambios');
  r.marcarModuloListo();
  assert.equal(r.motivoParaNoRecargar(), 'cambios', 'terminar un cambio de módulo no borra una marca propia');
  quitar();
  assert.equal(r.motivoParaNoRecargar(), null);
});

test('el cliente central cuenta las escrituras en curso (api con método, command, upload), no las lecturas', async () => {
  const casos = [
    ['GET', () => api.api('/x'), null],
    ['POST', () => api.api('/x', { method: 'POST' }), 'escritura'],
    ['PATCH', () => api.api('/x', { method: 'patch' }), 'escritura'],
    ['command', () => api.command('/x', {}), 'escritura'],
    ['upload', () => api.upload({ entidad: 'orden', id: '1', file: { name: 'a.txt' } }), 'escritura'],
  ];
  for (const [nombre, llamar, durante] of casos) {
    const soltar = fetchControlado();
    const p = llamar();
    await esperar();
    assert.equal(r.motivoParaNoRecargar(), durante, `${nombre} en curso`);
    soltar();
    await p;
    assert.equal(r.motivoParaNoRecargar(), null, `${nombre} terminado`);
  }
  // Una escritura que falla también deja de contar.
  globalThis.fetch = () => Promise.reject(new TypeError('sin red'));
  await assert.rejects(api.command('/x', {}));
  assert.equal(r.motivoParaNoRecargar(), null);
});

test('sin nada que perder se recarga una sola vez; si vuelve a fallar enseguida, aviso sin recargar', async () => {
  const falla = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
  pedirParte(r.lazySegura(falla));
  await esperar();
  assert.equal(recargas, 1);
  // Tras la recarga (mismo sessionStorage), la parte sigue faltando: no hay segunda recarga.
  r._reiniciarParaPruebas();
  pedirParte(r.lazySegura(falla));
  await esperar();
  assert.equal(recargas, 1, 'sin ciclo');
  assert.equal(r.avisoParteActual()?.motivo, 'repetido');
});

test('con algo que perder no se recarga: aviso con el motivo; al cerrarlo se vuelve a intentar la descarga', async () => {
  const quitar = r.registrarCambios('captura');
  let intentos = 0;
  const Parte = r.lazySegura(() => { intentos++; return Promise.reject(new TypeError('Failed to fetch')); });
  const p1 = pedirParte(Parte);
  await esperar();
  assert.equal(recargas, 0);
  assert.ok(p1 instanceof Promise, 'la parte queda pendiente (la pantalla anterior sigue montada)');
  assert.equal(r.avisoParteActual()?.motivo, 'cambios');
  assert.equal(pedirParte(Parte), p1, 'mientras el aviso está abierto no se vuelve a pedir');
  r.cerrarAvisoParte();
  pedirParte(Parte);
  await esperar();
  assert.equal(intentos, 2);
  quitar();
});

test('una escritura en curso impide la recarga automática', async () => {
  const soltar = fetchControlado();
  const p = api.command('/x', {});
  await esperar();
  pedirParte(r.lazySegura(() => Promise.reject(new TypeError('Failed to fetch'))));
  await esperar();
  assert.equal(recargas, 0);
  assert.equal(r.avisoParteActual()?.motivo, 'escritura');
  soltar();
  await p;
});

test('sin sessionStorage no se recarga sola (no se podría evitar el ciclo)', async () => {
  globalThis.window.sessionStorage = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };
  pedirParte(r.lazySegura(() => Promise.reject(new TypeError('Failed to fetch'))));
  await esperar();
  assert.equal(recargas, 0);
});

// --- Regla única de cambios sin guardar (David, 2026-11-22): lib/guardaSalida.js sobre las marcas propias ---

test('regla única: sin marcas se sale directo; con marca se pregunta y «Cancelar» se queda', () => {
  let salidas = 0;
  g.salirConGuarda(() => { salidas++; });
  assert.equal(salidas, 1, 'sin marcas no pregunta');
  const quitar = r.registrarCambios('tiempos', { current: { etiqueta: 'los tiempos de producción' } });
  g.salirConGuarda(() => { salidas++; });
  assert.equal(salidas, 1, 'con marca espera la confirmación');
  assert.ok(g.useSalidaPendiente, 'el diálogo lee la salida pendiente');
  assert.deepEqual(r.etiquetasCambios(), ['los tiempos de producción']);
  g.cancelarSalida();
  assert.equal(salidas, 1);
  assert.equal(r.hayCambiosSinGuardar(), true, 'cancelar conserva la marca');
  quitar();
});

test('regla única: «Descartar y salir» descarta cada pantalla, borra sus marcas y no vuelve a preguntar dentro de la salida', () => {
  let descartes = 0, salidas = 0;
  r.registrarCambios('configuracion', { current: { etiqueta: '2 secciones', descartar: () => { descartes++; } } });
  r.registrarCambios('mi-cuenta-perfil');
  // La acción vuelve a pasar por la guarda (un atajo que además cambia de pestaña): no se pregunta dos veces.
  g.salirConGuarda(() => { salidas++; g.salirConGuarda(() => { salidas++; }); });
  assert.equal(salidas, 0);
  g.confirmarSalida();
  assert.equal(descartes, 1, 'Configuración descarta sus borradores');
  assert.equal(salidas, 2, 'sale una vez y la salida anidada pasa directo');
  assert.equal(r.hayCambiosSinGuardar(), false);
  assert.equal(r.motivoParaNoRecargar(), null, 'tras descartar ya no hay nada que proteger');
});

test('regla única: la marca de una pantalla que se desmonta sin guardar ni descartar se borra sola', () => {
  // useCambiosSinGuardar registra la marca en un efecto y la quita en su limpieza (al desmontar): es la función devuelta.
  const limpiezaAlDesmontar = r.registrarCambios('editor-ruta', { current: { etiqueta: 'el editor de rutas' } });
  assert.equal(r.hayCambiosSinGuardar(), true);
  limpiezaAlDesmontar();
  assert.equal(r.hayCambiosSinGuardar(), false);
  assert.equal(r.motivoParaNoRecargar(), null);
  let salidas = 0;
  g.salirConGuarda(() => { salidas++; });
  assert.equal(salidas, 1, 'después ya no pregunta');
});

test('regla única: Captura es la única excepción; su marca solo impide la recarga', () => {
  const quitar = r.registrarCambios('captura');
  assert.equal(r.hayCambiosSinGuardar(), false, 'no abre el diálogo genérico ni el aviso genérico al cerrar');
  assert.equal(r.motivoParaNoRecargar(), 'cambios', 'pero sí impide la recarga automática (c)');
  let salidas = 0;
  g.salirConGuarda(() => { salidas++; });
  assert.equal(salidas, 1);
  quitar();
});

test('regla única: el texto en buscadores o filtros no hace preguntar (solo cuenta para no recargar)', () => {
  globalThis.document = { addEventListener: (tipo, f) => { oyentesDoc[tipo] = f; } };
  const oyentesDoc = {}, oyentesVentana = {};
  globalThis.window.addEventListener = (tipo, f) => { oyentesVentana[tipo] = f; };
  try {
    r.instalarDetectorCambios();
    oyentesDoc.input({ isTrusted: true });
    assert.equal(r.motivoParaNoRecargar(), 'texto');
    let prevenido = false;
    const evento = { preventDefault: () => { prevenido = true; }, returnValue: undefined };
    oyentesVentana.beforeunload(evento);
    assert.equal(prevenido, false, 'cerrar la pestaña con texto en un buscador no pregunta');
    const quitar = r.registrarCambios('precios');
    oyentesVentana.beforeunload(evento);
    assert.equal(prevenido, true, 'con una marca propia sí pregunta');
    quitar();
  } finally { delete globalThis.document; }
});
