import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { fechaDiaTexto, fechaDiaTextoSql } from '../shared/fechas-texto.js';

// B1 (David, 2026-12-05): ningún texto que llegue a la pantalla lleva una fecha AAAA-MM-DD. En el servidor y en shared/
// los mensajes pasan la fecha por fechaDiaTexto (shared/fechas-texto.js). Esta prueba barata recorre apps/api/src y
// shared/ y marca las plantillas de un mensaje (fail, throw, message, detail, title, body, text…) que interpolan un
// identificador de fecha sin pasar por el formateador. No entiende SQL ni plantillas de varias líneas: es una red, no una prueba.
const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const CARPETAS = ['apps/api/src', 'shared'];
const MENSAJE = /\b(fail\(|throw\b|message\s*:|text\s*:|detail\s*:|detalle\s*:|title\s*:|titulo\s*:|body\s*:|mensaje\w*\s*=)/;
// Un identificador «de fecha»: date, fecha, vence, hasta, desde, hoy, expires, *_on, *_at, *_until… (por palabra completa).
const IDENT_FECHA = /(^|_)(date|fecha|until|hasta|desde|hoy|ayer|expires|vence|vencimiento|caducidad|inicio|phasta|primero|antiguo)(_|$)|_(on|at)$|date$|^fecha/i;
const FORMATEADO = /fechaDiaTexto|fechaLargaCaptura|fechaCortaB1|textoFechaCaptura|\blocal\(/;
const SQL = /\b(SELECT|FROM|WHERE|INSERT|UPDATE|JOIN|CASE WHEN)\b|\$\d|::/;
// Carpeta o archivo completo → motivo por el que no se revisa.
const EXCEPCIONES = [
  ['shared/flujo/', 'plantillas de la pantalla de flujo (cálculos de fechas internas y etiquetas ya formateadas con fechaCortaB1)'],
  ['apps/api/src/semillas/', 'datos de ejemplo del laboratorio sintético, no llegan a ningún mensaje'],
  ['apps/api/src/dominio/captura-duplicados.js', 'date_label ya llega como texto «DD/MM/YYYY HH:MM» de la consulta'],
];

// Una expresión concreta de un archivo que no imprime la fecha (revisor F4 R6, M-2: excepciones por expresión, no por archivo).
const EXPRESIONES_PERMITIDAS = [
  ['apps/api/src/modulos/tablero-ordenes.js', "row.cancelled_at ? 'cancelada' : 'entregada'", 'solo decide «cancelada» o «entregada»; no imprime la fecha'],
];

function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : archivos(p);
    return /\.(m?js)$/.test(n) ? [p] : [];
  });
}

test('B1: los mensajes del servidor y de shared/ no interpolan fechas sin fechaDiaTexto', () => {
  const hallazgos = [];
  for (const carpeta of CARPETAS) {
    for (const abs of archivos(join(RAIZ, carpeta))) {
      const rel = relative(RAIZ, abs);
      if (EXCEPCIONES.some(([p]) => rel.startsWith(p))) continue;
      readFileSync(abs, 'utf8').split('\n').forEach((linea, i) => {
        if (/^\s*(\/\/|\*)/.test(linea)) return;
        if (!MENSAJE.test(linea) || !linea.includes('`') || SQL.test(linea)) return;
        for (const plantilla of linea.match(/`[^`]*\$\{[^`]*`/g) ?? []) {
          for (const [, expr] of plantilla.matchAll(/\$\{([^{}]*)\}/g)) {
            if (FORMATEADO.test(expr) || EXPRESIONES_PERMITIDAS.some(([f, e]) => f === rel && e === expr.trim())) continue;
            const ids = expr.replace(/'[^']*'|"[^"]*"/g, '').match(/[A-Za-z_]\w*/g) ?? [];
            if (ids.some((id) => IDENT_FECHA.test(id))) hallazgos.push(`${rel}:${i + 1}: \${${expr}} en ${plantilla.slice(0, 100)}`);
          }
        }
      });
    }
  }
  assert.deepEqual(hallazgos, [], `plantillas con fecha cruda (usa fechaDiaTexto):\n${hallazgos.join('\n')}`);
});

test('B1: fechaDiaTextoSql arma el mismo texto que fechaDiaTexto', () => {
  assert.equal(fechaDiaTexto('2020-01-01'), '1 ene 2020');
  const sql = fechaDiaTextoSql('l.expires_at');
  assert.match(sql, /extract\(day FROM \(l\.expires_at\)::date\)/);
  assert.match(sql, /'ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'/);
});

test('fechaDiaTexto acepta el Date que node-pg entrega para una columna date, nunca el texto en inglés', () => {
  assert.equal(fechaDiaTexto(new Date(2026, 11, 5)), '5 dic 2026');
  assert.equal(fechaDiaTexto(new Date('x')), '');
});
