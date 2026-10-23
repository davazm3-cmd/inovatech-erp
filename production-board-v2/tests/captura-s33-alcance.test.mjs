import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// CA-001 (S33-T1): cada uno de los 21 temas de §1.2 de la SPEC tiene al menos una fila en la tabla de alcance de §12.4,
// y todo criterio que cita §12.4 existe en §11. Prueba pura sobre el texto de la SPEC: no usa servidor ni base.
const spec = readFileSync(fileURLToPath(new URL('../../docs/specs/SPEC-CAPTURA-ORDEN.md', import.meta.url)), 'utf8');
const lineas = spec.split('\n');

const seccion = (inicio, fin) => {
  const i = lineas.findIndex(l => l.startsWith(inicio));
  assert.ok(i >= 0, `no se encontró la sección «${inicio}»`);
  const j = lineas.findIndex((l, k) => k > i && fin.test(l));
  return lineas.slice(i + 1, j < 0 ? undefined : j);
};
const filasTabla = bloque => bloque.filter(l => /^\|/.test(l) && !/^\|[-| ]+\|$/.test(l))
  .map(l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));

const temas = filasTabla(seccion('### 1.2 ', /^### /)).slice(1);
const alcance = filasTabla(seccion('### 12.4 ', /^### /)).slice(1);
const criterios = new Set(lineas.map(l => /^\| (CA-\d+b?) \|/.exec(l)?.[1]).filter(Boolean));

// Un criterio «CA-160 a CA-163» cubre el intervalo; «CA-212b» es literal.
const expandir = celda => {
  const ids = [];
  const texto = celda.replace(/CA-(\d+) a CA-(\d+)/g, (_, a, b) => {
    for (let n = +a; n <= +b; n++) ids.push('CA-' + String(n).padStart(3, '0'));
    return '';
  });
  for (const m of texto.matchAll(/CA-\d+b?/g)) ids.push(m[0]);
  return ids;
};

// Tema de §1.2 -> etiquetas de las filas de §12.4 que lo cubren (la SPEC divide algunos temas en varias filas).
const COBERTURA = {
  1: ['Alta de orden en el laboratorio'],
  2: ['Pedido desde el portal'],
  3: ['Presupuesto que la clínica'],
  4: ['Aceptación explícita'],
  5: ['Clínica → dentista → sucursal', 'Paciente'],
  6: ['Tipos de trabajo', 'Apartado de Servicios'],
  7: ['Odontograma estilo exocad'],
  8: ['Conceptos y cálculo'],
  9: ['Elementos enviados'],
  10: ['Pruebas'],
  11: ['Fecha deseada', 'Urgencia'],
  12: ['Instrucciones y notas'],
  13: ['Archivos'],
  14: ['Exportación a exocad'],
  15: ['Caso agrupado'],
  16: ['Orden de repetición'],
  17: ['Edición con versiones', 'Cancelación', 'Duplicados'],
  18: ['Permisos y visibilidad', 'Bitácora y archivar'],
  19: ['Límites de texto'],
  20: ['Ayuda y asistente'],
  21: ['Chat de la orden'],
};

test('CA-001: §1.2 lista exactamente 21 temas numerados del 1 al 21', () => {
  assert.deepEqual(temas.map(t => +t[0]), Array.from({length: 21}, (_, i) => i + 1));
  assert.deepEqual(Object.keys(COBERTURA).map(Number), temas.map(t => +t[0]));
});

test('CA-001: cada tema de §1.2 tiene al menos una fila «Dentro» con criterios en §12.4', () => {
  for (const t of temas) {
    for (const etiqueta of COBERTURA[+t[0]]) {
      const fila = alcance.find(f => f[0].startsWith(etiqueta));
      assert.ok(fila, `tema ${t[0]} (${t[1]}): §12.4 no tiene fila «${etiqueta}»`);
      assert.equal(fila[1], 'Dentro', `tema ${t[0]}: la fila «${etiqueta}» no está dentro del alcance`);
      assert.ok(expandir(fila[3]).length > 0, `tema ${t[0]}: la fila «${etiqueta}» no cita criterios`);
    }
  }
});

test('CA-001: todo criterio citado en §12.4 existe en §11', () => {
  assert.ok(criterios.size >= 244, `§11 trae ${criterios.size} criterios, se esperaban al menos 244`);
  const faltan = [];
  for (const f of alcance) {
    for (const id of expandir(f[3])) if (!criterios.has(id)) faltan.push(`${id} (${f[0]})`);
  }
  assert.deepEqual(faltan, []);
});

test('CA-001: ninguna fila «Dentro» queda remitida a otro módulo y las filas «Fuera» son solo interfaz', () => {
  for (const f of alcance) {
    assert.match(f[1], /^(Dentro|Fuera: solo interfaz)$/, `fila «${f[0]}» con estado inesperado «${f[1]}»`);
    assert.ok(expandir(f[3]).length > 0, `fila «${f[0]}» sin criterios`);
  }
  assert.ok(alcance.filter(f => f[1] === 'Dentro').length >= 21);
});
