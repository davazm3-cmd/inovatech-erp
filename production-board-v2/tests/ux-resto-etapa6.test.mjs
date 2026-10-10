// Auditoría técnica del 2026-10-06, decisiones del 2026-10-08 y restos de la etapa 6, sin base de datos:
//  · AUD-123: la web no muestra el código técnico de un error; el 400 DATOS_INVALIDOS nombra el campo con su nombre visible
//    («Referencia del paciente») o «un dato del formulario»; el código queda en la respuesta (ApiError.code y body).
//  · H-109: sin letra de 8–9 px ni texto gris con opacidad; --muted-foreground cumple 4.5:1 (WCAG AA) sobre los fondos del tema.
//  · AUD-125: columnas de la tabla de Órdenes debajo de 1440 px (fijas, opcionales y la elección recordada por persona).
//  · H-104: sin ModulePlaceholder ni DefaultSummary; «Datos de contacto» (identidad.contacto), que nadie mostraba, se retiró.
//  · H-114: en el teléfono la barra ejecutiva plegable (fuera de Producción y Órdenes) no se muestra.
//  · H-51 y H-111: «Para continuar falta …» en Nota de crédito, Nuevo doctor y Nuevo segmento; Configuración ya no pide «Cierra y
//    vuelve a abrir» tras un 409.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { parse } from '../apps/api/src/contracts.js';
import { mensajeVisible, nombreCampo, NOMBRES_CAMPO } from '../apps/web/src/lib/mensajesError.js';

let vite;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });
const cargar = (ruta) => vite.ssrLoadModule(ruta);
const fuente = (ruta) => readFile(`apps/web/src/${ruta}`, 'utf8');
const h = React.createElement;

async function archivosWeb(dir = 'apps/web/src') {
  const salida = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) salida.push(...await archivosWeb(ruta));
    else if (/\.(jsx?|css)$/.test(e.name)) salida.push(ruta);
  }
  return salida;
}

// ── AUD-123 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('AUD-123 · positivo: el texto visible no lleva el código; el detalle del servidor se conserva', () => {
  assert.equal(mensajeVisible(409, { code: 'PRECIOS_PENDIENTES', message: 'PRECIOS_PENDIENTES: sin precio de lista para: Corona · SINTÉTICO' }),
    'Sin precio de lista para: Corona · SINTÉTICO');
  assert.equal(mensajeVisible(409, { code: 'UNIDAD_EN_ENVIO_LOGISTICO', message: 'UNIDAD_EN_ENVIO_LOGISTICO: UP-0001 está en ENV-0002' }), 'UP-0001 está en ENV-0002');
  // Un rechazo sin texto propio (solo el código) se dice con palabras, nunca con el código.
  const sinTexto = mensajeVisible(404, { code: 'NO_ENCONTRADO', message: 'NO_ENCONTRADO' });
  assert.match(sinTexto, /No se encontró/);
  assert.doesNotMatch(sinTexto, /NO_ENCONTRADO/);
  const desconocido = mensajeVisible(409, { code: 'ALGO_RARO_ZZ', message: 'ALGO_RARO_ZZ' });
  assert.doesNotMatch(desconocido, /ALGO_RARO_ZZ/);
  assert.ok(desconocido.length > 10);
  // Mensajes de lotes (Surtido, Recepción) que traen otro código al inicio.
  assert.equal(mensajeVisible(422, { code: 'RECHAZADO', message: 'LOTE_NO_ELEGIBLE: lote L-1 retenido' }), 'Lote L-1 retenido');
});

test('AUD-123 · negativo: un mensaje sin código queda igual; un prefijo que no es código no se quita', () => {
  const texto = 'Falta el precio de Corona: lo aprueba quien ve la economía (importe manual) o se agrega a la lista';
  assert.equal(mensajeVisible(409, { code: 'PRECIOS_PENDIENTES', message: texto }), texto);
  assert.equal(mensajeVisible(422, { code: 'X_Y', message: 'NOTA: revise el lote' }), 'NOTA: revise el lote', 'sin guion bajo no es un código');
  assert.equal(mensajeVisible(400, { code: 'DATOS_INVALIDOS', message: 'Cursor inválido.' }), 'Cursor inválido.');
});

test('AUD-123 · DATOS_INVALIDOS: el campo con su nombre visible o «un dato del formulario», nunca el nombre técnico', () => {
  const esquema = z.strictObject({
    header: z.strictObject({ patient_reference: z.string().trim().min(1).max(300) }),
    lines: z.array(z.strictObject({ quantity: z.string().regex(/^[0-9]+$/) })).min(1),
    zz_campo_raro: z.string().optional(),
  });
  const base = { header: { patient_reference: 'P · SINTÉTICO' }, lines: [{ quantity: '1' }] };
  const visible = (v) => { try { parse(esquema, v); return null; } catch (e) { return mensajeVisible(e.status, { code: e.code, message: e.message }); } };
  assert.equal(visible({ ...base, header: {} }), 'Revise el formulario: «Referencia del paciente» es obligatorio.');
  assert.equal(visible({ ...base, lines: [{ quantity: '1' }, { quantity: 'x' }] }), 'Revise el formulario: «Cantidad» (renglón 2) no tiene el formato esperado.');
  const raro = visible({ ...base, zz_campo_raro: 5 });
  assert.equal(raro, 'Revise el formulario: un dato del formulario tiene un tipo de dato inválido.');
  for (const m of [visible({ ...base, header: {} }), raro]) assert.doesNotMatch(m, /patient_reference|zz_campo_raro|header\.|DATOS_INVALIDOS/);
  assert.equal(visible({ ...base, extra: 1 }), 'Revise el formulario: trae campos que no se admiten.');
  assert.equal(nombreCampo('details.…'), 'un dato del formulario');
  assert.equal(nombreCampo(''), 'un dato del formulario');
  assert.ok(Object.values(NOMBRES_CAMPO).every((n) => !/_/.test(n)), 'el diccionario no tiene nombres técnicos');
});

test('AUD-123 · ApiError: message sin código, el código y el texto original quedan para soporte; nadie lo vuelve a poner', async () => {
  const { ApiError, describeError } = await cargar('/src/lib/api.js');
  const e = new ApiError(409, { code: 'PRECIOS_PENDIENTES', message: 'PRECIOS_PENDIENTES: sin precio de lista para: Corona', request_id: 'r-1' });
  assert.equal(e.message, 'Sin precio de lista para: Corona');
  assert.equal(e.code, 'PRECIOS_PENDIENTES');
  assert.equal(e.body.message, 'PRECIOS_PENDIENTES: sin precio de lista para: Corona');
  assert.equal(describeError(e), 'Sin precio de lista para: Corona');
  const { mensajeServidor } = await cargar('/src/components/finanzas/shared.jsx');
  assert.equal(mensajeServidor(new ApiError(403, { code: 'FACULTAD_X', message: 'FACULTAD_X: requiere la facultad de pago' })), 'Requiere la facultad de pago',
    'un 403 con motivo conserva su detalle');
  const { mensajeError } = await cargar('/src/components/configuracion/shared.jsx');
  assert.equal(mensajeError(new ApiError(409, { code: 'REVISION_CAMBIO', message: 'REVISION_CAMBIO' })).includes('REVISION_CAMBIO'), false);
  const { ErrorEnvio } = await cargar('/src/components/dentistas/Dialogos.jsx');
  const html = renderToStaticMarkup(h(ErrorEnvio, { error: new ApiError(409, { code: 'CLINICA_REQUERIDA', message: 'CLINICA_REQUERIDA: elija una clínica' }) }));
  assert.match(html, /Elija una clínica/);
  assert.doesNotMatch(html, /CLINICA_REQUERIDA/, 'Dentistas ya no agrega «(CODIGO)»');
  for (const archivo of ['components/inventarios/RecepcionPanel.jsx', 'components/surtido/SurtidoPanel.jsx']) {
    const src = await fuente(archivo);
    assert.doesNotMatch(src, /notice\.code \? ` \(|readFailure\.code \? ` \(|con el código \$\{/, `${archivo}: sin código a la vista`);
    assert.match(src, /data-code=\{notice\.code/, `${archivo}: el código queda en data-code`);
  }
});

// ── H-109 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const hsl = (h, s, l) => {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
};
const luminancia = (c) => { const v = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const contraste = (a, b) => { const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('H-109 · --muted-foreground cumple 4.5:1 sobre fondo, tarjeta, muted, secondary y accent (claro y oscuro)', async () => {
  const css = await readFile('apps/web/src/index.css', 'utf8');
  const bloques = { claro: css.slice(css.indexOf(':root {'), css.indexOf('.dark {')), oscuro: css.slice(css.indexOf('.dark {'), css.indexOf('}', css.indexOf('.dark {'))) };
  for (const [tema, bloque] of Object.entries(bloques)) {
    const token = (n) => {
      const m = new RegExp(`--${n}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`).exec(bloque);
      assert.ok(m, `${tema}: --${n}`);
      return hsl(Number(m[1]), Number(m[2]), Number(m[3]));
    };
    const gris = token('muted-foreground');
    for (const fondo of ['background', 'card', 'muted', 'secondary', ...(tema === 'claro' ? ['accent'] : [])]) {
      const r = contraste(gris, token(fondo));
      assert.ok(r >= 4.5, `${tema}: muted-foreground sobre ${fondo} = ${r.toFixed(2)}`);
    }
  }
  // Negativo: el valor anterior (45 %) no cumplía sobre --muted.
  assert.ok(contraste(hsl(217, 13, 45), hsl(214, 24, 93)) < 4.5);
});

test('H-109 · sin letra de 8–9 px, sin texto gris con opacidad ni colores de texto que no llegan a 4.5:1', async () => {
  const problemas = [];
  for (const archivo of await archivosWeb()) {
    const src = await readFile(archivo, 'utf8');
    const reglas = [
      [/text-\[(8|9)(\.\d+)?px\]/g, 'letra de 8–9 px'],
      [/(?<!dark:)text-muted-foreground\/\d+/g, 'texto gris con opacidad'],
      [/(?<![:\w-])text-(amber|emerald|orange|teal|sky)-(500|600)\b/g, 'color de texto 500/600 claro'],
      [/(?<![:\w-])text-(red|slate)-(400|500)\b/g, 'rojo o gris 400/500'],
      [/fontSize: ?[89]\b/g, 'eje o leyenda de 8–9 px'],
    ];
    for (const [re, motivo] of reglas) for (const m of src.matchAll(re)) problemas.push(`${archivo}: ${m[0]} (${motivo})`);
  }
  assert.deepEqual(problemas, []);
  // El color de los ejes de Recharts es el mismo gris del tema; las leyendas usan el color del texto.
  const flujo = await fuente('components/flow/shared.jsx');
  assert.match(flujo, /muted: 'hsl\(217 13% 38%\)'/);
  assert.match(flujo, /export const LEYENDA = \{ wrapperStyle: \{ fontSize: 11 \}, formatter:/);
});

// ── AUD-125 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('AUD-125 · columnas fijas y opcionales debajo de 1440 px; las de dinero solo con economía (DEC-5)', async () => {
  const c = await cargar('/src/components/ordenes/columnas.js');
  assert.deepEqual(c.COLUMNAS_FIJAS, ['folio', 'trabajo', 'clinica', 'estado', 'compromiso', 'ingreso', 'cobranza']);
  assert.equal(c.claseColumna('folio'), '', 'fija: siempre visible');
  assert.equal(c.claseColumna('compromiso'), '');
  assert.equal(c.claseColumna('paciente'), 'hidden min-[1440px]:table-cell', 'opcional: oculta hasta 1440 px');
  assert.equal(c.claseColumna('paciente', ['paciente']), '', 'elegida: visible');
  assert.deepEqual(c.columnasOpcionales(true).map((x) => x.id), ['paciente', 'up', 'dentista', 'tipo', 'materiales', 'monto', 'saldo']);
  assert.deepEqual(c.columnasOpcionales(false).map((x) => x.id), ['paciente', 'up', 'dentista', 'tipo', 'materiales'], 'sin economía no se ofrecen Monto ni Saldo');
  assert.ok(!c.columnasDe(false).some((x) => x.id === 'cobranza'), 'sin economía no hay Cobranza');
  const pagina = await fuente('components/ordenes/OrdenesPage.jsx');
  for (const col of c.COLUMNAS_ORDENES) {
    assert.match(pagina, new RegExp(`<TableHead className=\\{col\\('${col.id}'`), `${col.id}: encabezado con su clase`);
    assert.match(pagina, new RegExp(`<TableCell className=\\{col\\('${col.id}'`), `${col.id}: celda con su clase`);
  }
  assert.match(pagina, /data-testid="ordenes-columnas"[\s\S]{0,120}md:inline-flex min-\[1440px\]:hidden/, '«Columnas» solo debajo de 1440 px');
});

test('AUD-125 · la elección se recuerda por persona; sin almacenamiento, la de fábrica (sin opcionales)', async () => {
  const c = await cargar('/src/components/ordenes/columnas.js');
  const previo = globalThis.window;
  const datos = new Map();
  try {
    globalThis.window = { localStorage: { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, String(v)) } };
    assert.deepEqual(c.leerColumnas('u-1'), []);
    c.guardarColumnas('u-1', ['paciente', 'folio', 'inexistente', 'monto']);
    assert.deepEqual(c.leerColumnas('u-1'), ['paciente', 'monto'], 'solo opcionales válidas');
    assert.deepEqual(c.leerColumnas('u-2'), [], 'cada persona la suya');
    datos.set('labden.ordenes.columnas.u-3', '{roto');
    assert.deepEqual(c.leerColumnas('u-3'), [], 'un valor dañado no rompe la tabla');
    globalThis.window = { get localStorage() { throw new Error('bloqueado'); } };
    assert.deepEqual(c.leerColumnas('u-1'), []);
    assert.doesNotThrow(() => c.guardarColumnas('u-1', ['paciente']));
  } finally { globalThis.window = previo; }
});

// ── H-104, H-114, H-51, H-111 ───────────────────────────────────────────────────────────────────────────────────────────────

test('H-104 · sin pantallas de relleno del prototipo; «Datos de contacto», que nadie mostraba, se retiró del servidor, las semillas y Configuración', async () => {
  assert.equal(existsSync('apps/web/src/components/ModulePlaceholder.jsx'), false);
  assert.equal(existsSync('apps/web/src/components/layout/summaries/DefaultSummary.jsx'), false);
  assert.doesNotMatch(await fuente('pages/DashboardPage.jsx'), /ModulePlaceholder/);
  assert.doesNotMatch(await fuente('components/layout/ContextualSidebar.jsx'), /DefaultSummary/);
  const { CATEGORIAS } = await cargar('/src/components/configuracion/estructura.js');
  const identidad = CATEGORIAS.find((c) => c.id === 'identidad');
  assert.equal(identidad.label, 'Identidad visual');
  assert.deepEqual(identidad.sections.map((x) => x.scope), ['identidad.marca']);
  assert.ok(!CATEGORIAS.some((c) => c.sections.some((x) => x.scope === 'identidad.contacto')), 'ninguna sección de Configuración lo pide');
  const { ambito } = await import('../apps/api/src/ajustes/index.js');
  assert.equal(ambito('identidad.contacto'), null, 'el servidor ya no tiene el ámbito');
  assert.ok(ambito('identidad.marca'), 'la identidad visual sigue');
  assert.doesNotMatch(await readFile('apps/api/src/semillas/010_base_erp.js', 'utf8'), /identidad\.contacto/, 'las semillas no lo cargan');
});

test('H-114 · teléfono: la barra plegable no se muestra; Producción y Órdenes la conservan', async () => {
  const { default: ExecutiveBar } = await cargar('/src/components/layout/ExecutiveBar.jsx');
  const kpis = [{ id: 'wip', label: 'Trabajo en Proceso', hint: 'x', display: '3', value: 3 }];
  const plegable = renderToStaticMarkup(h(ExecutiveBar, { kpis, plegable: true, compact: true, onAlternar: () => {} }));
  const clases = (html) => /^<div class="([^"]*)"/.exec(html)[1].split(' ');
  assert.match(plegable, /data-testid="barra-ejecutiva"/);
  assert.ok(clases(plegable).includes('hidden') && clases(plegable).includes('sm:flex'), 'plegable: oculta en el teléfono');
  const completa = renderToStaticMarkup(h(ExecutiveBar, { kpis, plegable: false }));
  assert.ok(clases(completa).includes('flex') && !clases(completa).includes('hidden'), 'completa: visible también en el teléfono');
});

test('H-51 · «Para continuar falta …» en Nota de crédito, Nuevo doctor y Nuevo segmento', async () => {
  for (const [archivo, re] of [
    ['components/finanzas/Notas.jsx', /<Faltan lista=\{\[!customerId && 'el cliente', customerId && !sel && 'el cargo'/],
    ['components/dentistas/Dialogos.jsx', /<Faltan lista=\{\[!f\.nombre\.trim\(\) && 'el nombre'/],
    ['components/configuracion/Precios.jsx', /<Faltan lista=\{\[!segmento && \(!form\.code\.trim\(\) \? 'la clave'/],
  ]) assert.match(await fuente(archivo), re, archivo);
  // El Campo de Configuración conecta etiqueta, obligatorio, ayuda y error con el control (useControlAsociado).
  const { Campo } = await cargar('/src/components/configuracion/shared.jsx');
  const html = renderToStaticMarkup(h(Campo, { label: 'Nombre', required: true, error: 'Escribe el nombre.' }, h('input', { value: '', readOnly: true })));
  const id = /<label for="([^"]+)"/.exec(html)?.[1];
  assert.ok(id);
  assert.match(html, new RegExp(`<input[^>]*id="${id}"[^>]*aria-required="true"[^>]*aria-invalid="true"`));
  const sin = renderToStaticMarkup(h(Campo, { label: 'Nombre' }, h('input', { value: '', readOnly: true })));
  assert.doesNotMatch(sin, /aria-required|aria-invalid/, 'sin obligatorio ni error no se marca nada');
});

test('H-111 · Configuración ya no pide «Cierra y vuelve a abrir» tras un 409; adopta la versión vigente', async () => {
  for (const archivo of ['components/configuracion/Almacenes.jsx', 'components/configuracion/Precios.jsx', 'components/configuracion/Estaciones.jsx']) {
    const src = await fuente(archivo);
    assert.doesNotMatch(src, /Cierra y vuelve a abrir/, archivo);
    assert.match(src, /AvisoVersionVigente cambiados=/, `${archivo}: avisa qué cambió`);
  }
});

test('H-109 · Identidad visual avisa si el color de la marca no llega a 4.5:1 (sin impedir guardar)', async () => {
  const { contrasteHex, contrasteMinimo, CONTRA, hexAHsl } = await cargar('/src/lib/marca.js');
  assert.ok(contrasteMinimo('#3b82f6', CONTRA.blanco) < 4.5, 'un azul claro no llega');
  assert.ok(contrasteHex('#1a73e8', '#ffffff') >= 4.5, 'el azul de las semillas llega con el texto blanco…');
  assert.ok(contrasteMinimo('#1a73e8', CONTRA.blanco) < 4.5, '…pero no como enlace sobre el gris de las filas: se avisa');
  assert.equal(hexAHsl('#1a73e8'), '214.08 81.75% 50.59%', 'el color aplicado no se aclara por redondeo');
  assert.ok(contrasteMinimo('#0f4c81', CONTRA.blanco) >= 4.5, 'un azul oscuro no lleva aviso');
  assert.ok(contrasteMinimo('#0f4c81', CONTRA.fondo) >= 4.5);
  assert.equal(contrasteMinimo('rojo', CONTRA.blanco), null);
  const { CATEGORIAS } = await cargar('/src/components/configuracion/estructura.js');
  const marca = CATEGORIAS.find((c) => c.id === 'identidad').sections.find((s) => s.scope === 'identidad.marca');
  assert.deepEqual(marca.fields.filter((f) => f.contraste).map((f) => [f.id, f.contraste]), [['color_primario', 'blanco'], ['color_secundario', 'fondo']]);
});
