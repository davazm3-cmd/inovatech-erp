import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fecha, fechaHora, hora, mes, hoyLaboratorio, fijarZonaLaboratorio, zonaLaboratorio } from '../apps/web/src/lib/fechas.js';

// B1 (auditoría de UX, David, 2026-12-05): un solo formato, 24 h, zona del laboratorio.
fijarZonaLaboratorio('America/Mexico_City');
const ahora = new Date('2026-12-05T18:00:00Z');

test('B1: fecha «12 nov 2026», fecha y hora «12 nov 2026, 18:33» en 24 h y en la zona del laboratorio', () => {
  // 00:33 UTC del 13 es 18:33 del 12 en México.
  assert.equal(fecha('2026-11-13T00:33:00Z'), '12 nov 2026');
  assert.equal(fechaHora('2026-11-13T00:33:00Z'), '12 nov 2026, 18:33');
  assert.equal(hora('2026-11-13T00:33:00Z'), '18:33');
  assert.equal(fechaHora('2026-03-01T06:05:00Z'), '1 mar 2026, 00:05');
  assert.equal(fecha(new Date('2026-09-15T17:00:00Z')), '15 sep 2026');
});

test('B1: mes «nov 2026» desde AAAA-MM, fecha o instante', () => {
  assert.equal(mes('2026-11'), 'nov 2026');
  assert.equal(mes('2026-01-15'), 'ene 2026');
  assert.equal(mes('2026-11-13T00:33:00Z'), 'nov 2026');
  assert.equal(mes('2026-13'), '—');
  assert.equal(mes(null), '—');
});

test('B1: en tablas se omite el año en curso', () => {
  assert.equal(fecha('2026-11-13T00:33:00Z', { tabla: true, ahora }), '12 nov');
  assert.equal(fechaHora('2026-11-13T00:33:00Z', { tabla: true, ahora }), '12 nov, 18:33');
  assert.equal(fecha('2025-11-13T00:33:00Z', { tabla: true, ahora }), '12 nov 2025');
});

test('B1: una fecha de calendario no se corre por la zona y un dato faltante es «—»', () => {
  assert.equal(fecha('2026-01-01'), '1 ene 2026');
  assert.equal(fechaHora('2026-01-01'), '1 ene 2026');
  assert.equal(hora('2026-01-01'), '—');
  for (const faltante of [null, undefined, '', 'no-es-fecha']) {
    assert.equal(fecha(faltante), '—');
    assert.equal(fechaHora(faltante), '—');
  }
});

test('B1: «hoy» es el día del laboratorio, no el UTC', () => {
  // 01:00 UTC del 6 de diciembre son las 19:00 del 5 en México.
  assert.equal(hoyLaboratorio(new Date('2026-12-06T01:00:00Z')), '2026-12-05');
  fijarZonaLaboratorio('Europe/Madrid');
  assert.equal(hoyLaboratorio(new Date('2026-12-05T23:30:00Z')), '2026-12-06');
  fijarZonaLaboratorio('Zona/Inexistente');
  assert.equal(zonaLaboratorio(), 'Europe/Madrid');
  fijarZonaLaboratorio('America/Mexico_City');
});

// B1: barrido. Ningún archivo de apps/web/src formatea fechas por su cuenta (`toLocaleDateString`, `toLocaleTimeString`,
// `Intl.DateTimeFormat`): todo pasa por lib/fechas.js. Cada excepción lleva su motivo; si una deja de hacer falta, se quita.
const EXCEPCIONES = {
  'lib/fechas.js': 'es el formateador único',
  'components/inteligencia/Calidad.jsx': 'etiqueta de eje semanal de una gráfica («02 mar»); se queda (David, 2026-12-05)',
  'components/finanzas/ResumenFinanzas.jsx': 'nombre de mes abreviado en el eje de una gráfica; se queda (David, 2026-12-05)',
  'components/equipos/PorAtender.jsx': 'fecha larga con día de la semana («lunes 5 dic»); se queda (David, 2026-12-05)',
  'components/layout/summaries/shared.jsx': 'encabezado «martes, 5 de diciembre» (día de la semana); se queda (David, 2026-12-05)',
  'components/finanzas/EstadosCuenta.jsx': 'sv-SE solo arma el AAAA-MM-DD de los parámetros de consulta; no se muestra',
};
const DIR_WEB = fileURLToPath(new URL('../apps/web/src/', import.meta.url));
const PATRON_PROPIO = /toLocaleDateString|toLocaleTimeString|Intl\.DateTimeFormat/;
function archivosWeb(dir, base = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? archivosWeb(dir + e.name + '/', base + e.name + '/')
    : /\.(js|jsx|mjs)$/.test(e.name) ? [base + e.name] : []));
}

test('B1: ningún archivo de apps/web/src formatea fechas por su cuenta, salvo las excepciones con motivo', () => {
  const con = archivosWeb(DIR_WEB).filter((a) => PATRON_PROPIO.test(readFileSync(DIR_WEB + a, 'utf8')));
  assert.deepEqual(con.sort(), Object.keys(EXCEPCIONES).sort());
});

// B1 (revisor, rondas 1 a 3): tampoco se pinta una fecha del servidor tal cual llega («2026-11-12»). Busca cada expresión
// `{…}`, `${…}` o `esc(…)` cuyo último nombre sea un campo de fecha (`*_date`, `*_on`, `*_at`, `*_el`, `*_until`,
// `*_desde`, `*_hasta`, `*_base`, `fecha*`, `desde`, `hasta`, `hoy`, `vence`, `caduca`) sin pasar por fecha()/fechaHora().
// Solo se omite la expresión que es valor de un atributo (`key={…}`). Las excepciones van por archivo y expresión, no por
// línea, y cada una dice por qué no es una fecha mostrada.
const CRUDAS_PERMITIDAS = {
  'components/captura/AvisoCeldaInactiva.jsx ${desde}': 'desde/hasta son números de un rango, no fechas',
  'components/captura/AvisoCeldaInactiva.jsx ${hasta}': 'desde/hasta son números de un rango, no fechas',
  'components/destajo/NominaDialogs.jsx ${hoy}': 'cálculo de la fecha siguiente',
  'components/equipos/PorAtender.jsx ${hoy}': 'cálculo de días',
  'components/finanzas/ActivosReposicion.jsx ${a.hoy}': 'cálculo del límite de meses',
  'components/finanzas/ActivosReposicion.jsx {i.fecha_base_origen}': 'origen de la fecha base (texto), no una fecha',
  'components/finanzas/ComprasCxP.jsx ${fecha}': 'cálculo del vencimiento',
  'components/finanzas/Configuracion.jsx {ETIQUETAS.fecha_base}': 'etiqueta del campo, no una fecha',
  'components/finanzas/EstadosCuenta.jsx ${hoy}': 'cálculo de los periodos rápidos',
  'components/finanzas/Rentabilidad.jsx ${hoy}': 'cálculo de los periodos rápidos',
  'components/inventarios/SaldosFecha.jsx ${fecha}': 'nombre del archivo CSV',
};
const CAMPO_FECHA = String.raw`[A-Za-z_?.]*?\.?(?:[a-z_]+_(?:date|on|at|el|until|desde|hasta|base)|fecha(?:_[a-z_]+)?|desde|hasta|hoy|vence|caduca)`;
const PATRON_CRUDO = new RegExp(String.raw`(\w+=)?(?:\$?\{|esc\()(${CAMPO_FECHA})(?:\}|\))`, 'g');
test('B1: ninguna pantalla pinta una fecha del servidor sin formato', () => {
  const crudas = new Set();
  for (const a of archivosWeb(DIR_WEB)) {
    if (a === 'lib/fechas.js') continue;
    for (const m of readFileSync(DIR_WEB + a, 'utf8').matchAll(PATRON_CRUDO)) if (!m[1]) crudas.add(`${a} ${m[0]}`);
  }
  assert.deepEqual([...crudas].sort(), Object.keys(CRUDAS_PERMITIDAS).sort());
});

// B1 (revisor, ronda 4): tampoco con respaldo (`{x.fecha_campo || 'Sin fecha'}`, `?? '…'`) ni como `value=`/`valor=` de un
// campo de solo lectura. Se omiten las líneas de formularios (`type="date"`, `<Input`, `onChange`) y `<Instante>`, que formatea.
const CAMPO_DATO = String.raw`[A-Za-z_?.]*?\.(?:[a-z_]+_(?:date|on|at|el|until|desde|hasta)|[a-z]+(?:Date|DueDate|At))`;
const PATRONES_RESPALDO = [
  new RegExp(String.raw`\$?\{\s*(${CAMPO_DATO})\s*(?:\?\?|\|\|)\s*['"\x60]`, 'g'),
  new RegExp(String.raw`(?:value|valor)=\{\s*(${CAMPO_DATO})\s*(?:(?:\?\?|\|\|)\s*['"\x60][^}]*)?\}`, 'g'),
];
test('B1: ni con respaldo ni como valor de un campo de solo lectura', () => {
  const crudas = [];
  for (const a of archivosWeb(DIR_WEB)) {
    if (a === 'lib/fechas.js') continue;
    readFileSync(DIR_WEB + a, 'utf8').split('\n').forEach((l, i) => {
      if (/type=["']date|<Input|<input|onChange|<Instante/.test(l)) return;
      for (const p of PATRONES_RESPALDO) for (const m of l.matchAll(p)) crudas.push(`${a}:${i + 1} ${m[0]}`);
    });
  }
  assert.deepEqual(crudas, []);
});

// El texto de ingreso de Órdenes se arma en shared/ (no puede importar apps/web): debe coincidir con lib/fechas.js.
test('B1: el ingreso de Órdenes usa el mismo formato que lib/fechas.js', async () => {
  const { ordenDesdeApi } = await import('../shared/flujo/operacion.js');
  fijarZonaLaboratorio('America/Mexico_City');
  const hoy = hoyLaboratorio();
  for (const iso of ['2026-03-10T22:22:00Z', '2025-07-04T15:05:00Z']) {
    const o = ordenDesdeApi({ submitted_at: iso, works: [], stations: [] }, hoy, [], 'America/Mexico_City');
    assert.equal(o.entered, `${fecha(iso, { tabla: true })}, ${hora(iso)}`);
  }
});

// Lo que arma el servidor (p. ej. «vencido desde …» en Equipos › Por atender) usa shared/fechas-texto.js: mismo formato.
test('B1: shared/fechas-texto.js coincide con lib/fechas.js', async () => {
  const { fechaDiaTexto } = await import('../shared/fechas-texto.js');
  for (const f of ['2026-10-24', '2025-01-05', '2099-12-31']) {
    assert.equal(fechaDiaTexto(f), fecha(f));
    assert.equal(fechaDiaTexto(f, { anioActual: hoyLaboratorio().slice(0, 4) }), fecha(f, { tabla: true }));
  }
});

test('B1: conFechas pasa al formato único las fechas sueltas de un texto ya guardado, sin tocar horas ni folios', async () => {
  const { conFechas } = await import('../apps/web/src/lib/fechas.js');
  assert.equal(conFechas('Mantenimiento «Mensual» reprogramado: 2026-10-24 → 2026-11-02'), `Mantenimiento «Mensual» reprogramado: ${fecha('2026-10-24')} → ${fecha('2026-11-02')}`);
  assert.equal(conFechas('Compromiso 2026-12-01'), `Compromiso ${fecha('2026-12-01')}`);
  assert.equal(conFechas('instante 2026-12-01T10:00:00Z y folio OT-2026-0001'), 'instante 2026-12-01T10:00:00Z y folio OT-2026-0001');
  assert.equal(conFechas('código 2026-13-45'), 'código 2026-13-45');
  assert.equal(conFechas(null), null);
});

