import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// R11 de la revisión de la etapa 3 (mismo criterio que EjemploNote, FUN-11/UX-17): una instalación real no tiene semilla, así
// que ninguna pantalla llama «de ejemplo» o «de la semilla» a la configuración del laboratorio. Esos textos solo se muestran
// en desarrollo; el entorno lo informa la API en la sesión. Sin base de datos: presentación con una sesión sintética.
let vite;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });

const sesion = (environment) => ({ status: 'ready', error: null, entorno: environment,
  session: { user_id: 'u', display_name: 'Usuario sintético', roles: [], csrf_token: 't', lab_capabilities: [], environment } });
async function pantalla(entorno, ruta, componente, props) {
  const { SessionProvider } = await vite.ssrLoadModule('/src/lib/session.jsx');
  const modulo = await vite.ssrLoadModule(ruta);
  const html = renderToStaticMarkup(React.createElement(SessionProvider, { initial: sesion(entorno) }, React.createElement(modulo[componente], props)));
  return html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
const DE_EJEMPLO = /ejemplo|semilla/i;

const DEPRECIACION = { configuracion: { metodo: 'linea_recta', valor_residual_pct: '5', fecha_base: 'compra', factor_saldos_decrecientes: '2' }, vidaUtilDefault: 10, onConfigurar() {} };
const CASOS = [
  {
    nombre: 'Finanzas › Activos y reposición, recuadro de depreciación', ruta: '/src/components/finanzas/ActivosReposicion.jsx', componente: 'NotaDepreciacion', props: DEPRECIACION,
    produccion: /fecha base de compra\. Método, residual y fecha base son decisión pendiente del laboratorio\. Vida útil del equipo o, si falta, la de Equipos \(10 años\)\. No es depreciación fiscal\./,
    desarrollo: /decisión pendiente del laboratorio: los valores de la semilla son de EJEMPLO\. Vida útil del equipo/,
  },
  {
    nombre: 'Logística › Flujo, nota de tránsito y riesgo', ruta: '/src/components/logistica/FlujoLogistico.jsx', componente: 'NotaFlujoLogistico', props: {},
    produccion: /El tránsito y el umbral de riesgo son configuración del laboratorio \(logistica\.transito, logistica\.alertas\)\./,
    desarrollo: /\(logistica\.transito, logistica\.alertas; valores de ejemplo en la semilla\)\./,
  },
  {
    nombre: 'Logística › Consolidador, pista de la franja', ruta: '/src/components/logistica/Consolidador.jsx', componente: 'VentanaCampos',
    props: { value: { date: '', start: '', end: '' }, onChange() {}, ventanas: [] },
    produccion: /Franjas de la configuración del laboratorio; el servidor valida inicio < fin\./,
    desarrollo: /Franjas de ejemplo de la configuración; el servidor valida inicio < fin\./,
  },
  {
    nombre: 'Logística › Despacho, pista de la capacidad', ruta: '/src/components/logistica/Despacho.jsx', componente: 'CampoCapacidad', props: { value: '4', onChange() {} },
    produccion: /Capacidad \(bultos\)Valor por defecto de la configuración logistica\.despacho\./,
    desarrollo: /Valor por defecto de la configuración logistica\.despacho \(ejemplo\)\./,
  },
];

for (const caso of CASOS) {
  test(`${caso.nombre}: en producción no dice «de ejemplo» ni «de la semilla»; en desarrollo, sí`, async () => {
    const produccion = await pantalla('produccion', caso.ruta, caso.componente, caso.props);
    assert.doesNotMatch(produccion, DE_EJEMPLO, produccion);
    assert.match(produccion, caso.produccion, produccion);
    // Mientras la sesión no informa el entorno tampoco se rotula: solo el entorno de desarrollo lo hace (EjemploNote).
    assert.doesNotMatch(await pantalla(null, caso.ruta, caso.componente, caso.props), DE_EJEMPLO);
    const desarrollo = await pantalla('desarrollo', caso.ruta, caso.componente, caso.props);
    assert.match(desarrollo, caso.desarrollo, desarrollo);
  });
}

test('Configuración: ninguna descripción ni ayuda llama «de ejemplo» o «de la semilla» a los valores (se ve en cualquier entorno)', async () => {
  const { CATEGORIAS } = await vite.ssrLoadModule('/src/components/configuracion/estructura.js');
  const textos = [];
  const recorrer = (x, ruta) => {
    if (typeof x === 'string') textos.push([ruta, x]);
    else if (Array.isArray(x)) x.forEach((v, i) => recorrer(v, `${ruta}[${i}]`));
    else if (x && typeof x === 'object' && !(x instanceof RegExp)) for (const [k, v] of Object.entries(x)) recorrer(v, `${ruta}.${k}`);
  };
  recorrer(CATEGORIAS, 'CATEGORIAS');
  assert.ok(textos.length > 100, 'recorre los textos de la configuración');
  // «Por ejemplo» y «Ejemplo:» explican un formato o un cálculo; lo que no vale en producción es rotular los valores.
  assert.deepEqual(textos.filter(([, t]) => /semilla|\bde ejemplo\b|\(ejemplo\)/i.test(t) || /\bEJEMPLO\b/.test(t)), []);
  const depreciacion = CATEGORIAS.flatMap((c) => c.sections ?? []).find((s) => s.id === 'depreciacion');
  assert.match(depreciacion.description, /decisión pendiente del laboratorio\.$/, 'FIN-09 sigue pendiente');
});
