// Etapa 6 de la auditoría (2026-10-06): formularios, diálogos, mensajes y accesibilidad, sin base de datos.
//  · H-50: las envolturas «Campo» de Inventarios, Logística y Equipos conectan la etiqueta con su control (htmlFor = id),
//    también el SelectTrigger de un <Select> de Radix; un id propio del control se respeta.
//  · H-51: obligatorios con aria-required, motivo del error debajo del control (aria-invalid y aria-describedby), «Para
//    continuar falta …» junto al botón apagado, importes de Logística con separador de miles rechazados con mensaje claro, y
//    el 400 DATOS_INVALIDOS del servidor con el campo y el motivo, sin copiar valores ni claves enviadas.
//  · H-107: el botón de cierre de Dialog y Sheet se anuncia «Cerrar» (ya no «Close»).
//  · H-104 y H-110: rótulo del evento «cancelada», restos del prototipo y textos en español sin códigos internos.
//  · H-112: un 401 a mitad del trabajo avisa a la sesión (salvo la consulta de la propia sesión) y el siguiente comando lee
//    antes la sesión nueva (su token CSRF).
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { mensajeDatosInvalidos, parse } from '../apps/api/src/contracts.js';

let vite;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });
const cargar = (ruta) => vite.ssrLoadModule(ruta);
const fuente = (ruta) => readFile(`apps/web/src/${ruta}`, 'utf8');
const h = React.createElement;
// Atributos de la etiqueta y del control renderizados.
const atributo = (html, etiqueta, nombre) => new RegExp(`<${etiqueta}[^>]*\\s${nombre}="([^"]*)"`).exec(html)?.[1] ?? null;

test('H-50: Campo de Inventarios conecta la etiqueta con un Input, con un SelectTrigger y respeta un id propio', async () => {
  const ui = await cargar('/src/components/inventarios/ui.jsx');
  const texto = renderToStaticMarkup(h(ui.CampoTexto, { label: 'Nombre', value: 'x', onChange: () => {} }));
  const para = atributo(texto, 'label', 'for');
  assert.ok(para, 'la etiqueta lleva htmlFor');
  assert.equal(atributo(texto, 'input', 'id'), para, 'el input tiene el id de la etiqueta');
  const select = renderToStaticMarkup(h(ui.CampoSelect, { label: 'Almacén', value: '', onChange: () => {}, options: [{ value: 'a', label: 'A' }] }));
  const paraSel = atributo(select, 'label', 'for');
  assert.ok(paraSel);
  assert.equal(atributo(select, 'button', 'id'), paraSel, 'el SelectTrigger tiene el id de la etiqueta');
  const propio = renderToStaticMarkup(h(ui.CampoTexto, { label: 'Código', value: '', onChange: () => {}, id: 'mi-id' }));
  assert.equal(atributo(propio, 'label', 'for'), 'mi-id', 'un id propio del control se usa en la etiqueta');
  // Negativo: sin control (solo texto) la etiqueta no apunta a nada.
  const sinControl = renderToStaticMarkup(h(ui.Campo, { label: 'Solo texto' }, 'nada que enfocar'));
  assert.equal(atributo(sinControl, 'label', 'for'), null);
});

test('H-50: Campo de Logística conecta Select e Input; htmlFor explícito se respeta', async () => {
  const { Campo } = await cargar('/src/components/logistica/shared.jsx');
  const { Select, SelectTrigger, SelectValue, SelectContent } = await cargar('/src/components/ui/select.jsx');
  const { Input } = await cargar('/src/components/ui/input.jsx');
  const conSelect = renderToStaticMarkup(h(Campo, { label: 'Cliente' }, h(Select, { value: '' }, h(SelectTrigger, null, h(SelectValue)), h(SelectContent))));
  assert.equal(atributo(conSelect, 'button', 'id'), atributo(conSelect, 'label', 'for'));
  const explicito = renderToStaticMarkup(h(Campo, { label: 'Quién recibe', htmlFor: 'recibe' }, h(Input, { id: 'recibe' })));
  assert.equal(atributo(explicito, 'label', 'for'), 'recibe');
  assert.equal(atributo(explicito, 'input', 'id'), 'recibe');
  // Un Input dentro de un contenedor con icono también queda conectado.
  const anidado = renderToStaticMarkup(h(Campo, { label: 'Buscar' }, h('div', { className: 'relative' }, h('span', null, '🔍'), h(Input))));
  assert.equal(atributo(anidado, 'input', 'id'), atributo(anidado, 'label', 'for'));
});

test('H-51: obligatorio y error junto al campo; sin ellos no se marca nada', async () => {
  const ui = await cargar('/src/components/inventarios/ui.jsx');
  const conError = renderToStaticMarkup(h(ui.CampoTexto, { label: 'Cantidad', value: '1,5', onChange: () => {}, required: true, error: 'Escribe una cantidad válida.' }));
  assert.match(conError, /aria-required="true"/);
  assert.match(conError, /aria-invalid="true"/);
  const describe = atributo(conError, 'input', 'aria-describedby');
  assert.ok(describe);
  assert.match(conError, new RegExp(`<p id="${describe.split(' ')[0]}"[^>]*>Escribe una cantidad válida\\.</p>`), 'el motivo está debajo y lo describe');
  assert.match(atributo(conError, 'label', 'class'), /after:content-\[/, 'asterisco visual en la etiqueta');
  const normal = renderToStaticMarkup(h(ui.CampoTexto, { label: 'Nota', value: '', onChange: () => {} }));
  assert.doesNotMatch(normal, /aria-required|aria-invalid/);
  assert.doesNotMatch(atributo(normal, 'label', 'class'), /after:content/);
  // Equipos: el error también se conecta al Selector (SelectTrigger) y al Input.
  const eq = await cargar('/src/components/equipos/dialogos.jsx');
  const selector = renderToStaticMarkup(h(eq.Campo, { label: 'Tipo', required: true, error: 'Elige el tipo de equipo.' },
    h(eq.Selector, { value: null, onChange: () => {}, options: [], ariaLabel: 'Tipo de equipo' })));
  assert.match(selector, /<button[^>]*aria-invalid="true"/);
  assert.match(selector, /<button[^>]*aria-required="true"/);
  assert.match(selector, /Elige el tipo de equipo\./);
});

test('H-51: «Para continuar falta …» enumera lo que falta e ignora lo cumplido', async () => {
  const { Faltan } = await cargar('/src/components/ui/campo.jsx');
  const tres = renderToStaticMarkup(h(Faltan, { lista: ['el cliente', false, 'el mensajero', null, 'el monto'] }));
  assert.match(tres, />Para continuar faltan el cliente, el mensajero y el monto\.</);
  assert.match(renderToStaticMarkup(h(Faltan, { lista: ['el motivo'] })), />Para continuar falta el motivo\.</);
  assert.equal(renderToStaticMarkup(h(Faltan, { lista: [false, ''] })), '', 'nada que decir si no falta nada');
});

test('H-51: importes de Logística — separador de miles con mensaje claro, formato y positivo', async () => {
  const { motivoImporte } = await cargar('/src/components/logistica/shared.jsx');
  assert.match(motivoImporte('1,500.00'), /sin comas ni separadores de miles/);
  assert.match(motivoImporte('15.999'), /hasta 12 enteros y 2 decimales/);
  assert.match(motivoImporte('-5'), /solo números/);
  assert.match(motivoImporte(''), /Escribe el importe/);
  assert.match(motivoImporte('0'), /mayor que cero/);
  assert.equal(motivoImporte('1500.00'), null);
  assert.equal(motivoImporte('0', { positivo: false }), null, 'el monto contado admite cero');
  assert.equal(motivoImporte(' 80.5 '), null);
});

test('H-51: el 400 DATOS_INVALIDOS dice el campo y el motivo sin copiar valores ni claves enviadas', () => {
  const esquema = z.strictObject({
    header: z.strictObject({ patient_reference: z.string().trim().min(1).max(300) }),
    amount: z.string().regex(/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/),
    kind: z.enum(['a', 'b']),
    lines: z.array(z.strictObject({ q: z.string().max(3) })).min(1),
    details: z.record(z.string(), z.number()).optional(),
  });
  const base = { header: { patient_reference: 'P · SINTÉTICO' }, amount: '10.00', kind: 'a', lines: [{ q: 'x' }] };
  const msg = (v) => { try { parse(esquema, v); return null; } catch (e) { assert.equal(e.status, 400); assert.equal(e.code, 'DATOS_INVALIDOS'); return e.message; } };
  assert.equal(msg(base), null, 'un cuerpo válido no falla');
  assert.equal(msg({ ...base, header: {} }), 'Formato de solicitud inválido: el campo «header.patient_reference» es obligatorio.');
  assert.equal(msg({ ...base, header: { patient_reference: '  ' } }), 'Formato de solicitud inválido: el campo «header.patient_reference» no puede ir vacío.');
  const coma = msg({ ...base, amount: '1,500.00' });
  assert.equal(coma, 'Formato de solicitud inválido: el campo «amount» no tiene el formato esperado.');
  assert.ok(!coma.includes('1,500.00'), 'no copia el valor recibido');
  assert.equal(msg({ ...base, kind: 'secreto-zz' }), 'Formato de solicitud inválido: el campo «kind» no es una opción válida.');
  assert.equal(msg({ ...base, lines: [{ q: 'abcd' }] }), 'Formato de solicitud inválido: el campo «lines[0].q» es demasiado largo.');
  assert.equal(msg({ ...base, lines: [] }), 'Formato de solicitud inválido: el campo «lines» tiene muy pocos elementos.');
  const extra = msg({ ...base, 'clave intrusa': 1 });
  assert.equal(extra, 'Formato de solicitud inválido: la solicitud trae campos que no se admiten.');
  assert.ok(!extra.includes('intrusa'), 'no nombra las claves enviadas');
  const registro = msg({ ...base, details: { 'dato privado del paciente': 'x' } });
  assert.equal(registro, 'Formato de solicitud inválido: el campo «details.…» tiene un tipo de dato inválido.');
  assert.equal(msg({ ...base, amount: 15 }), 'Formato de solicitud inválido: el campo «amount» tiene un tipo de dato inválido.');
  assert.ok(!registro.includes('privado'), 'una clave libre de un registro no se copia');
  assert.equal(mensajeDatosInvalidos(null), 'Formato de solicitud inválido.');
});

test('H-107: Dialog y Sheet anuncian «Cerrar» y devuelven el foco (sin «Close»)', async () => {
  for (const archivo of ['components/ui/dialog.jsx', 'components/ui/sheet.jsx']) {
    const src = await fuente(archivo);
    assert.match(src, /<span className="sr-only">Cerrar<\/span>/, archivo);
    assert.doesNotMatch(src, />Close</, archivo);
    assert.match(src, /useRetornoFoco/, `${archivo} devuelve el foco al cerrar`);
  }
  assert.match(await fuente('components/ui/alert-dialog.jsx'), /useRetornoFoco/);
  // Ninguna prueba busca ya el botón «Close».
  for (const prueba of ['erp-compras-costos.e2e.mjs', 'logistica-acciones-browser.mjs', 'erp-cabeceras.e2e.mjs']) {
    assert.doesNotMatch(await readFile(`tests/${prueba}`, 'utf8'), /Close/, prueba);
  }
});

test('H-52: los cajones propios usan el cajón de Radix y el detalle de Inteligencia se desmonta al cerrarse', async () => {
  // dentistas/EstadoCuenta.jsx salió del módulo (SPEC-DENTISTAS D-D2): el estado de cuenta vive en Finanzas.
  for (const archivo of ['dentistas/FichaDoctor.jsx', 'dentistas/FichaClinica.jsx', 'dentistas/PortalClinica.jsx', 'inteligencia/shared.jsx']) {
    const src = await fuente(`components/${archivo}`);
    assert.match(src, /<Cajon /, archivo);
    assert.doesNotMatch(src, /role="dialog"/, `${archivo}: ya no es un <div role="dialog"> propio`);
  }
  assert.doesNotMatch(await fuente('components/inteligencia/shared.jsx'), /opacity-0/, 'el detalle cerrado no queda montado transparente');
});

test('H-104: la línea de tiempo rotula la cancelación con su orden; un evento desconocido conserva su nombre', async () => {
  const flow = await cargar('/src/lib/flow.js');
  assert.equal(flow.eventoDeUnidad({ type: 'cancelada', at: '2026-10-08T12:00:00Z', actor: 'Coordinación · EJEMPLO' }, 'UP-1').label, 'Cancelada con su orden');
  assert.equal(flow.eventoDeUnidad({ type: 'otro_evento', at: '2026-10-08T12:00:00Z' }, 'UP-1').label, 'otro_evento');
});

test('H-104: data/nomina.js solo conserva lo importado y FinanzasPage ya no pasa sim ni onRetry', async () => {
  const nomina = await cargar('/src/data/nomina.js');
  assert.deepEqual(Object.keys(nomina).sort(), ['COMPLETITUD_LABEL', 'ESTADO_CORTE', 'TONE_BADGE', 'TONE_DOT']);
  assert.doesNotMatch(await fuente('components/finanzas/FinanzasPage.jsx'), /sim="normal"|onRetry=\{\(\) => \{\}\}/);
});

test('H-103: «Solicitar» refacción usa la solicitud real y no dice que Compras no está integrado', async () => {
  const src = await fuente('components/inventarios/RefaccionesEquipos.jsx');
  assert.doesNotMatch(src, /no integrado/);
  assert.match(src, /SolicitarRepuestoDialog/);
  assert.match(src, /inventario\.comprar/);
  assert.doesNotMatch(await fuente('components/inventarios/InventariosPage.jsx'), /aún no está integrada/);
});

test('H-110: sin jerga en inglés, sin códigos internos en avisos y con el nombre correcto', async () => {
  const sinTexto = [
    ['components/logistica/Caja.jsx', />Handoff</], ['components/inteligencia/shared.jsx', /Drill-down/],
    ['components/finanzas/FinanzasPage.jsx', /label: 'Aging/], ['components/inteligencia/Areas.jsx', /Aging/], ['components/finanzas/ResumenFinanzas.jsx', />Aging/],
    ['components/finanzas/Pagos.jsx', /409 SALDO_CAMBIO/], ['components/finanzas/ComprasCxP.jsx', /409 SALDO_CAMBIO/],
    ['lib/api.js', /servidor local/], ['pages/OrdenesCapturaPage.jsx', /Innovatech/], ['components/ordenes/OrdenesAutorizadas.jsx', /Innovatech/], ['pages/CuarentenaPage.jsx', /Innovatech/], ['pages/RecepcionLocalPage.jsx', /Innovatech/],
  ];
  for (const [archivo, re] of sinTexto) assert.doesNotMatch(await fuente(archivo), re, archivo);
  for (const archivo of ['lib/useApi.js', 'components/equipos/datos.jsx', 'components/equipos/dialogos.jsx', 'components/logistica/shared.jsx', 'components/logistica/Entregas.jsx',
    'components/inventarios/useInventario.js', 'components/finanzas/Pagos.jsx', 'components/finanzas/ComprasCxP.jsx', 'components/finanzas/useComando.js', 'components/destajo/EvidenciaDialog.jsx']) {
    assert.doesNotMatch(await fuente(archivo), /description: (e|error)\.code/, `${archivo}: el aviso no muestra el código`);
  }
  const { describeError, ApiError } = await cargar('/src/lib/api.js');
  assert.equal(describeError(new Error('red')), 'No se pudo conectar con el servidor.');
  const vencida = describeError(new ApiError(401, { code: 'SESION_REQUERIDA' }));
  assert.match(vencida, /La sesión expiró/);
  assert.match(vencida, /se conserva/);
  assert.doesNotMatch(vencida, /SESION_REQUERIDA/);
});

test('H-112: un 401 avisa a la sesión (no el de /session) y el siguiente comando lee antes la sesión nueva', async () => {
  const api = await cargar('/src/lib/api.js');
  const llamadas = [];
  const respuestas = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url: String(url), csrf: opciones.headers?.['X-CSRF-Token'] ?? null });
    const [status, body] = respuestas.shift();
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  let avisos = 0;
  const quitar = api.alVencerSesion(() => { avisos += 1; });
  try {
    api.setCsrfToken('token-viejo');
    // Negativo: el 401 de la propia sesión (sin sesión) no es «sesión vencida».
    respuestas.push([401, { code: 'SESION_REQUERIDA', message: 'x' }]);
    await assert.rejects(api.api('/session'));
    assert.equal(avisos, 0);
    // Positivo: un 401 de una consulta avisa.
    respuestas.push([401, { code: 'SESION_REQUERIDA', message: 'x' }]);
    await assert.rejects(api.api('/logistica/caja'));
    assert.equal(avisos, 1);
    // El comando siguiente lee primero /session y usa su token nuevo.
    llamadas.length = 0;
    respuestas.push([200, { csrf_token: 'token-nuevo' }], [200, { ok: true }]);
    await api.command('/logistica/caja', { amount: '1.00' });
    assert.deepEqual(llamadas.map((l) => l.url), ['/api/v1/session', '/api/v1/logistica/caja']);
    assert.equal(llamadas[1].csrf, 'token-nuevo');
    // Ya renovada: el siguiente comando va directo.
    llamadas.length = 0;
    respuestas.push([200, { ok: true }]);
    await api.command('/logistica/caja', { amount: '2.00' });
    assert.deepEqual(llamadas.map((l) => l.url), ['/api/v1/logistica/caja']);
  } finally {
    quitar();
    globalThis.fetch = original;
  }
});

test('H-112: Recepción y Surtido reintentan con el token de la sesión vigente, no con su copia de la sesión vencida', async () => {
  const api = await cargar('/src/lib/api.js');
  const llamadas = [];
  const respuestas = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    llamadas.push(String(url));
    const [status, body] = respuestas.shift();
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  try {
    // Sin token de la web (página de captura fuera del tablero) se usa el de la pantalla.
    api.setCsrfToken(null);
    assert.equal(await api.csrfVigente('token-propio'), 'token-propio');
    // Con token de la web y sin 401, se usa el de la web sin releer la sesión.
    api.setCsrfToken('token-web');
    assert.equal(await api.csrfVigente('token-propio'), 'token-web');
    assert.equal(llamadas.length, 0);
    // Tras un 401 (la sesión venció y se volvió a entrar en otra pestaña), se relee la sesión y se usa su token nuevo,
    // no la copia vencida que guarda la pantalla (antes el reintento daba 403 CSRF_INVALIDO).
    respuestas.push([401, { code: 'SESION_REQUERIDA', message: 'x' }]);
    await assert.rejects(api.api('/inventario/recepciones', { method: 'POST' }));
    respuestas.push([200, { csrf_token: 'token-nuevo' }]);
    assert.equal(await api.csrfVigente('token-vencido'), 'token-nuevo');
    assert.deepEqual(llamadas, ['/api/v1/inventario/recepciones', '/api/v1/session']);
  } finally {
    globalThis.fetch = original;
  }
  for (const archivo of ['components/inventarios/RecepcionPanel.jsx', 'components/surtido/SurtidoPanel.jsx']) {
    const src = await fuente(archivo);
    assert.doesNotMatch(src, /'X-CSRF-Token': session\.csrf_token/, `${archivo}: no envía la copia propia del token`);
    assert.match(src, /'X-CSRF-Token': await csrfVigente\(session\.csrf_token\)/, archivo);
  }
});

test('H-116: publicar y cerrar ruta, cerrar acuse, descartar bulto y cancelar o archivar nota piden confirmación', async () => {
  const despacho = await fuente('components/logistica/Rutas.jsx');
  assert.match(despacho, /titulo: `¿Publicar la ruta/);
  assert.match(despacho, /titulo: `¿Cerrar la ruta/);
  assert.doesNotMatch(despacho, /onClick=\{\(\) => ejecutar\(`\/logistica\/rutas\/\$\{rutaSel\.id\}\/(publicacion|cierre)`/, 'ya no se ejecutan al primer clic');
  assert.match(await fuente('components/logistica/Acuses.jsx'), /titulo: `¿Cerrar el acuse/);
  assert.match(await fuente('components/logistica/EnvioDetalle.jsx'), /titulo: `¿Descartar el bulto/);
  const notas = await fuente('components/produccion/orden/NotasInternas.jsx');
  assert.match(notas, /¿Cancelar esta nota\?/);
  assert.match(notas, /¿Archivar esta nota\?/);
});
