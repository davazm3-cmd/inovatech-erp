// SPEC-INTELIGENCIA D-B5 y RB-32: los textos que ve el usuario en Inteligencia no llevan definiciones internas ni siglas.
// Prueba de fuente: lee los .jsx de components/inteligencia, quita los comentarios y falla si queda alguno de los términos.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdir, readFile } from 'node:fs/promises';

const DIR = 'apps/web/src/components/inteligencia';
const PROHIBIDOS = [
  [/Fórmula/, 'Fórmula'], [/Frescura/, 'Frescura'], [/Cobertura:/, 'Cobertura:'], [/hechos autorizados/i, 'hechos autorizados'],
  [/capa transversal/i, 'capa transversal'], [/Ley de Little/, 'Ley de Little'], [/\sTEP\b/, ' TEP'],
  [/\sUP\b/, ' UP'], [/\sOT\s/, ' OT '], [/\sNC\s/, ' NC '], [/\sOC\s/, ' OC '], [/\bDSO\b/, 'DSO'],
];
// Quita comentarios de bloque, los de JSX y los de línea (que no sigan a «:» de una URL ni a una comilla).
const sinComentarios = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

test('Inteligencia: ningún texto visible lleva siglas ni definiciones técnicas (D-B5, RB-32)', async () => {
  const archivos = (await readdir(DIR)).filter((f) => f.endsWith('.jsx'));
  assert.ok(archivos.length > 5, 'se leen los archivos de Inteligencia');
  const hallazgos = [];
  for (const f of archivos) {
    const lineas = sinComentarios(await readFile(`${DIR}/${f}`, 'utf8')).split('\n');
    lineas.forEach((l, i) => PROHIBIDOS.forEach(([re, nombre]) => { if (re.test(l)) hallazgos.push(`${f}:${i + 1} «${nombre}»: ${l.trim().slice(0, 100)}`); }));
  }
  assert.deepEqual(hallazgos, []);
});
