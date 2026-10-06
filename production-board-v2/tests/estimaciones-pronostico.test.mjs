// Precisión del pronóstico (barra ejecutiva / Producción › Analítica): promedio de las precisiones semanales que calcula
// el servidor. Prueba de unidad sin pilas (entra en `npm test`). Definición y límites: docs/ERP-ESTIMACIONES.md §1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promedioPrecision, kpiPrecisionPronostico } from '../apps/web/src/lib/precisionPronostico.js';

// Referencia exacta e independiente: aritmética racional con BigInt sobre décimas, redondeo a la mitad lejos de cero
// (como round(numeric, 1) de PostgreSQL para valores ≥ 0).
function referencia(valores) {
  const decimas = valores.map((v) => BigInt(Math.round(Number(v) * 10)));
  if (!decimas.length) return null;
  const k = BigInt(decimas.length);
  const suma = decimas.reduce((a, x) => a + x, 0n);
  return Number((2n * suma + k) / (2n * k)) / 10;
}
// Generador determinista (sin Math.random) para que la prueba sea repetible.
function* aleatorio(semilla) {
  let s = semilla >>> 0;
  for (;;) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; yield s / 2 ** 32; }
}

test('sin semanas con precisión: valor null y «—» (sin historia, sin permiso o lectura fallida)', () => {
  assert.equal(promedioPrecision([]), null);
  assert.equal(promedioPrecision([null, undefined, '']), null);
  const k = kpiPrecisionPronostico([]);
  assert.equal(k.value, null);
  assert.equal(k.display, '—');
  assert.equal(k.semanas, 0);
  assert.equal(k.sub, 'Sin historia');
  assert.match(k.hint, /Sin semanas cerradas/);
});

test('sin valor, el indicador dice el motivo: sin permiso o no disponible no se presentan como «sin historia»', () => {
  const sinPermiso = kpiPrecisionPronostico([], 'sin_permiso');
  assert.deepEqual([sinPermiso.value, sinPermiso.display, sinPermiso.sub], [null, '—', 'Sin permiso']);
  assert.match(sinPermiso.hint, /permiso de lectura de Inteligencia/);
  const caida = kpiPrecisionPronostico([], 'no_disponible');
  assert.deepEqual([caida.value, caida.display, caida.sub], [null, '—', 'No disponible']);
  assert.match(caida.hint, /no respondió/);
  // Un estado distinto de 'ok' nunca muestra un valor, aunque lleguen semanas.
  assert.equal(kpiPrecisionPronostico([{ semana: '2026-09-21', accuracy: 75 }], 'no_disponible').value, null);
  assert.equal(kpiPrecisionPronostico([{ semana: '2026-09-21', accuracy: 75 }]).sub, '1 semana(s) cerrada(s)');
});

test('promedio con un decimal = round(avg(x), 1) de PostgreSQL, sin errores de coma flotante', () => {
  assert.equal(promedioPrecision(['66.7', '66.6']), 66.7, '66.65 se redondea hacia arriba');
  assert.equal(promedioPrecision([0.1, 0.2]), 0.2, '0.15 → 0.2 aunque 0.1 + 0.2 ≠ 0.3 en coma flotante');
  assert.equal(promedioPrecision(['80.1', '80.2']), 80.2);
  assert.equal(promedioPrecision(['33.3', '33.3', '33.4']), 33.3);
  assert.equal(promedioPrecision(['100.0', '0.0', '50.0']), 50);
  assert.equal(promedioPrecision(['0.0']), 0, 'una semana con precisión 0 (desvío ≥ pronóstico) sí cuenta');
  const gen = aleatorio(20261003);
  for (let i = 0; i < 5000; i += 1) {
    const n = 1 + Math.floor(gen.next().value * 26);
    const valores = Array.from({ length: n }, () => (Math.floor(gen.next().value * 1001) / 10).toFixed(1));
    assert.equal(promedioPrecision(valores), referencia(valores), JSON.stringify(valores));
  }
});

test('indicador: valor, texto y número de semanas', () => {
  const k = kpiPrecisionPronostico([{ semana: '2026-09-21', accuracy: 75 }, { semana: '2026-09-07', accuracy: 0 }, { semana: '2026-08-31', accuracy: 100 }]);
  assert.equal(k.value, 58.3);
  assert.equal(k.display, '58.3%');
  assert.equal(k.semanas, 3);
  assert.match(k.hint, /3 semana\(s\) cerrada\(s\)/);
  assert.match(k.hint, /pronóstico 0 excluidas/);
});
