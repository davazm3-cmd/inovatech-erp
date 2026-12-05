// Simulación (Ley de Little con entradas reales) y recomendaciones por reglas de Inteligencia › Operacional.
// ESTIMACIÓN POR DISEÑO: aquí se prueban sus fórmulas, supuestos y límites, no su exactitud frente a la realidad.
// Prueba de unidad sin pilas (entra en `npm test`). Documentación: docs/ERP-ESTIMACIONES.md §3 y §4.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  entradasSimulacion, simular, cuelloDeBotella, capacidadEfectiva, ESCENARIO_BASE, DIAS_PROYECCION, recomendaciones, describirPreset,
  REGLAS_RECOMENDACION, MAX_RECOMENDACIONES, PRESET_RESECUENCIAR,
} from '../apps/web/src/lib/simulacion.js';

const ESTACIONES = [
  { id: 'escaneo', label: 'Escaneo', capacityTotal: 16, wip: 2, waitH: 1, processMin: 18 },
  { id: 'diseno', label: 'Diseño', capacityTotal: 9, wip: 5, waitH: 6, processMin: 25 },
  { id: 'produccion', label: 'Producción', capacityTotal: 10, wip: 3, waitH: 2, processMin: 55 },
  { id: 'calidad', label: 'Calidad', capacityTotal: 14, wip: 0, waitH: 0, processMin: 15 },
  { id: 'sin-config', label: 'Sin configurar', capacityTotal: 0, wip: 1, waitH: 3, processMin: 0 },
];
const HISTORIA = [3, 2, 4, 3, 2, 3, 4, 9, 9].map((created, i) => ({ iso: `2026-09-${String(20 + i).padStart(2, '0')}`, created }));
const ENTRADAS = entradasSimulacion({ historia: HISTORIA, produccionDiaria: 3, tep: 20, retrabajoPct: 0, estaciones: ESTACIONES, enRiesgo: 4 });
const COSTOS = { costoDemoraPorPUDia: 310, costoHoraEsperaWIP: 42 };
const sinEstacion = ({ estacionExtra, ...r }) => r;

test('entradas reales: promedios de 7 días, capacidad por estación configurada y fracción de espera', () => {
  assert.equal(ENTRADAS.llegadas, (4 + 3 + 2 + 3 + 4 + 9 + 9) / 7, 'solo los últimos 7 días del historial');
  assert.equal(ENTRADAS.diasVentana, 7);
  assert.deepEqual(ENTRADAS.capacidades.map((c) => c.id), ['escaneo', 'diseno', 'produccion', 'calidad'], 'sin capacidad configurada no participa');
  // Estaciones con TEP: espera 1 + 6 + 2 + 3 = 12 h; proceso estándar (18 + 25 + 55 + 0) ÷ 60 h.
  assert.equal(ENTRADAS.fraccionEspera, 12 / (12 + 98 / 60));
  assert.equal(ENTRADAS.esperaPromedioH, 3);
  assert.deepEqual(cuelloDeBotella(ENTRADAS.capacidades), { id: 'diseno', label: 'Diseño', capacidad: 9 });
  assert.equal(entradasSimulacion({ historia: [] }).llegadas, null);
});

test('sin cambios y en régimen estable, el escenario reproduce los valores actuales', () => {
  const r = simular(ENTRADAS, ESCENARIO_BASE, COSTOS);
  assert.equal(r.disponible, true);
  assert.equal(r.estable, true);
  for (const [antes, despues] of [['tpBefore', 'tpAfter'], ['ltBefore', 'ltAfter'], ['wipBefore', 'wipAfter'], ['riskBefore', 'riskAfter'], ['capBefore', 'capAfter'], ['codBefore', 'codAfter']]) {
    assert.equal(r[despues], r[antes], despues);
  }
  assert.equal(r.ltBefore, Math.round((20 / 3) * 10) / 10, 'Ley de Little: TEP ÷ producción');
  assert.deepEqual(r.series.map((p) => p.base), r.series.map((p) => p.escenario));
  assert.equal(r.series.length, DIAS_PROYECCION);
});

test('capacidad extra en una estación que NO es la de menor capacidad no cambia la proyección', () => {
  const base = sinEstacion(simular(ENTRADAS, ESCENARIO_BASE, COSTOS));
  for (const estacion of ['escaneo', 'produccion', 'calidad']) {
    for (const extra of [1, 4, 8]) {
      assert.deepEqual(sinEstacion(simular(ENTRADAS, { estacion, extra }, COSTOS)), base, `${estacion} +${extra}`);
    }
  }
});

test('capacidad extra en la de menor capacidad: el sistema sube hasta la siguiente restricción', () => {
  assert.equal(capacidadEfectiva(ENTRADAS.capacidades, 0), 9);
  assert.equal(capacidadEfectiva(ENTRADAS.capacidades, 0, { estacion: 'diseno', extra: 1 }), 10);
  assert.equal(capacidadEfectiva(ENTRADAS.capacidades, 0, { estacion: 'diseno', extra: 8 }), 10, 'Producción (10) pasa a limitar');
  // Con demanda (4.86 UP/día) menor que la capacidad, la producción la limita la demanda: más capacidad no la cambia.
  const r = simular(ENTRADAS, { estacion: 'diseno', extra: 8 });
  assert.equal(r.capAfter, 10);
  assert.equal(r.tpAfter, r.tpBefore);
  // Con la base limitada por capacidad, la producción sube en proporción (y nunca por encima de la capacidad efectiva).
  const saturada = { ...ENTRADAS, llegadas: 12, produccion: 9, tep: 40 };
  const s = simular(saturada, { estacion: 'diseno', extra: 1 });
  assert.equal(s.capBefore, 9);
  assert.equal(s.capAfter, 10);
  assert.equal(s.tpAfter, 10, '9 × mín(12, 10) ÷ mín(12, 9)');
});

test('demanda ≥ capacidad efectiva: sin régimen estable, producción topada y TEP creciente', () => {
  const r = simular(ENTRADAS, { demanda: 150 }, COSTOS); // 4.86 × 2.5 = 12.1 ≥ 9
  assert.equal(r.estable, false);
  assert.equal(r.ltAfter, null, 'la Ley de Little no da un tiempo de ciclo sin estado estable');
  assert.equal(r.wipAfter, null);
  assert.equal(r.riskAfter, null);
  assert.equal(r.codAfter, null);
  assert.ok(r.tpAfter <= r.capAfter, 'la producción nunca supera la capacidad efectiva');
  const mas = simular(ENTRADAS, { demanda: 300 }, COSTOS);
  assert.equal(mas.tpAfter, r.tpAfter, 'más demanda no aumenta la producción por encima de la capacidad');
  const diario = ENTRADAS.llegadas * 4 - mas.tpAfter;
  assert.ok(diario > 0);
  for (let i = 1; i < mas.series.length; i += 1) assert.ok(mas.series[i].escenario > mas.series[i - 1].escenario, 'el TEP crece cada día');
  // Frontera: demanda exactamente igual a la capacidad efectiva ya no es régimen estable.
  const igual = simular({ ...ENTRADAS, llegadas: 9 }, ESCENARIO_BASE);
  assert.equal(igual.estable, false);
});

test('producción del escenario menor que las llegadas: la proyección crece y se advierte (Little como cota optimista)', () => {
  const r = simular(ENTRADAS, ESCENARIO_BASE); // producción 3 < llegadas 4.86, con capacidad de sobra
  assert.equal(r.estable, true, 'la demanda cabe en la capacidad efectiva');
  assert.equal(r.creceTep, true);
  assert.equal(r.crecimientoDiario, Math.round((ENTRADAS.llegadas - 3) * 10) / 10);
  assert.ok(r.series.at(-1).escenario > r.series[0].escenario);
  const alcanza = simular({ ...ENTRADAS, produccion: 5 }, ESCENARIO_BASE);
  assert.equal(alcanza.creceTep, false);
  assert.equal(alcanza.crecimientoDiario, 0);
  assert.deepEqual(alcanza.series.slice(0, 3).map((x) => x.escenario), [19.9, 19.7, 19.6], 'TEP + 4.86 − 5 por día');
});

test('divisiones por cero y entradas ausentes', () => {
  const sinProduccion = simular({ ...ENTRADAS, produccion: 0 });
  assert.equal(sinProduccion.disponible, false);
  assert.equal(sinProduccion.motivo, 'sin_produccion');
  assert.match(sinProduccion.detalle, /sin entregas no se puede estimar el tiempo de ciclo/);
  assert.equal(simular({ ...ENTRADAS, produccion: null }).motivo, 'sin_produccion');
  assert.equal(simular({ ...ENTRADAS, llegadas: null }).motivo, 'sin_llegadas');
  assert.equal(simular({ ...ENTRADAS, capacidades: [] }).motivo, 'sin_capacidad');
  assert.equal(simular(null).disponible, false);
  // Sin llegadas en la base (demanda 0): la producción del escenario no se escala (no hay ancla) y queda topada.
  const sinLlegadas = simular({ ...ENTRADAS, llegadas: 0 }, { demanda: 30 });
  assert.equal(sinLlegadas.anclada, false);
  assert.equal(sinLlegadas.tpAfter, 3);
  // Retrabajo 100 %: capacidad efectiva 0, producción 0 y sin régimen estable.
  const todo = simular({ ...ENTRADAS, retrabajoPct: 100 });
  assert.equal(todo.capAfter, 0);
  assert.equal(todo.tpAfter, 0);
  assert.equal(todo.estable, false);
  // TEP 0: tiempo de ciclo 0 y UP en riesgo sin escalar.
  const vacio = simular({ ...ENTRADAS, tep: 0 }, { espera: 50 });
  assert.equal(vacio.ltAfter, 0);
  assert.equal(vacio.riskAfter, ENTRADAS.enRiesgo);
});

test('fórmulas de espera, retrabajo, riesgo, costo y proyección', () => {
  const lt0 = 20 / 3;
  const r = simular(ENTRADAS, { espera: 50 }, COSTOS);
  assert.equal(r.ltAfter, Math.round(lt0 * (1 - 0.5 * ENTRADAS.fraccionEspera) * 10) / 10);
  assert.equal(r.wipAfter, Math.round(3 * lt0 * (1 - 0.5 * ENTRADAS.fraccionEspera)), 'TEP = producción × tiempo de ciclo');
  assert.equal(r.riskAfter, Math.round(4 * (1 - 0.5 * ENTRADAS.fraccionEspera)));
  assert.equal(r.codBefore, Math.round(4 * 310 + 20 * 3 * 42));
  const t = 3 * lt0 * (1 - 0.5 * ENTRADAS.fraccionEspera);
  assert.equal(r.codAfter, Math.round(Math.round(4 * (1 - 0.5 * ENTRADAS.fraccionEspera)) * 310 + t * 1.5 * 42));
  assert.equal(simular(ENTRADAS, { retrabajo: 10 }).capAfter, 8.1, '9 × (1 − 10 %)');
  assert.equal(simular(ENTRADAS, ESCENARIO_BASE, null).codBefore, null, 'sin costos visibles no hay costo');
  // Proyección: TEP + llegadas − producción por día, sin bajar de 0.
  const p = simular({ ...ENTRADAS, llegadas: 1, produccion: 3, tep: 5 }, ESCENARIO_BASE);
  assert.deepEqual(p.series.slice(0, 4).map((x) => x.base), [3, 1, 0, 0]);
});

const BASE_RECS = {
  restriccion: { id: 'diseno', label: 'Diseño', configurada: true, utilization: 120, capacityUsed: 11, capacityTotal: 9, wip: 5, sobrecapacidad: 2, costoEstimado: 900,
    acciones: [{ id: 'diseno-1', accion: 'Agregar diseñador', tipo: 'elevar', esfuerzo: 'medio', impacto: '+6 UP/día (estimado)' },
      { id: 'diseno-2', accion: 'Priorizar en riesgo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null },
      { id: 'diseno-3', accion: 'Tercera', tipo: 'subordinar', esfuerzo: 'bajo', impacto: null }] },
  estaciones: ESTACIONES,
  esperaBase: { escaneo: 1.2, diseno: 4.8, produccion: 2.4 },
  enRiesgo: 3,
  prediccion: { incumplidas: 1, predichas: 2, umbral: 6 },
  retrabajoPct: 12.5,
  umbralRetrabajo: 5,
  retrabajosActivos: 2,
  costoRetrabajoUP: 420,
  saturacionAlta: 85,
};

test('recomendaciones: cada regla con su condición, en orden y con su escenario de partida', () => {
  const recs = recomendaciones(BASE_RECS);
  assert.deepEqual(recs.map((r) => r.id), ['cap-constraint', 'resequence', 'wait', 'rework', 'toc-diseno-1', 'toc-diseno-2']);
  assert.ok(recs.length <= MAX_RECOMENDACIONES);
  const [cap, reseq, wait, rework, toc1, toc2] = recs;
  assert.deepEqual(cap.preset, { estacion: 'diseno', extra: 2 }, 'capacidad extra = sobrecapacidad de hoy');
  assert.match(cap.impacto, /2 trabajo\(s\) por encima/);
  assert.deepEqual(reseq.preset, PRESET_RESECUENCIAR);
  assert.match(reseq.impacto, /1 ya incumplida\(s\) · 2 con menos de 6 h de margen/);
  // Diseño: espera 6 h frente a 4.8 h base (exceso 1.2 h); Escaneo 1 h < 1.2 h; Producción 2 h < 2.4 h.
  assert.equal(wait.titulo, 'Reducir espera en Diseño');
  assert.deepEqual(wait.preset, { espera: 20 }, 'round(1.2 ÷ 6 × 100 ÷ 5) × 5 = 20 %');
  assert.deepEqual(rework.preset, { retrabajo: 5 });
  assert.match(rework.impacto, /2 retrabajo\(s\) activo\(s\) · \$840/);
  assert.deepEqual(toc1.preset, { estacion: 'diseno', extra: 2 });
  assert.match(toc1.impacto, /declarado en la configuración/);
  assert.deepEqual(toc2.preset, { espera: 15 });
  assert.equal(toc2.impacto, 'Impacto no declarado');
});

test('recomendaciones: sin la condición o sin el umbral configurado, la regla no se activa (no se suponen umbrales)', () => {
  const ninguna = recomendaciones({ ...BASE_RECS, restriccion: { ...BASE_RECS.restriccion, utilization: 84, acciones: [] }, enRiesgo: 0,
    esperaBase: { diseno: 8 }, retrabajoPct: 5 });
  assert.deepEqual(ninguna, [], 'utilización < 85, sin riesgo, espera < base y retrabajo = umbral (no lo supera)');
  assert.equal(recomendaciones({ ...BASE_RECS, saturacionAlta: null }).some((r) => r.id === 'cap-constraint'), false);
  assert.equal(recomendaciones({ ...BASE_RECS, umbralRetrabajo: null }).some((r) => r.id === 'rework'), false);
  assert.equal(recomendaciones({ ...BASE_RECS, restriccion: { ...BASE_RECS.restriccion, configurada: false } }).some((r) => r.id === 'cap-constraint'), false);
  assert.equal(recomendaciones({ ...BASE_RECS, esperaBase: {} }).some((r) => r.id === 'wait'), false, 'sin espera base configurada no se compara');
  assert.equal(recomendaciones({ ...BASE_RECS, costoRetrabajoUP: null }).find((r) => r.id === 'rework').impacto, '2 retrabajo(s) activo(s)', 'sin costos no hay importe');
  const sinSobre = recomendaciones({ ...BASE_RECS, restriccion: { ...BASE_RECS.restriccion, sobrecapacidad: 0 } }).find((r) => r.id === 'cap-constraint');
  assert.equal(sinSobre.impacto, 'Sin sobrecapacidad hoy');
  assert.deepEqual(sinSobre.preset, { estacion: 'diseno', extra: 1 });
  const mucha = recomendaciones({ ...BASE_RECS, restriccion: { ...BASE_RECS.restriccion, sobrecapacidad: 20 } }).find((r) => r.id === 'cap-constraint');
  assert.equal(mucha.preset.extra, 8, 'tope del control deslizante');
});

test('las reglas están documentadas para la interfaz y los escenarios se describen', () => {
  assert.deepEqual(REGLAS_RECOMENDACION.map((r) => r.id), ['cap-constraint', 'resequence', 'wait', 'rework', 'toc']);
  for (const r of REGLAS_RECOMENDACION) assert.ok(r.regla && r.escenario);
  assert.equal(describirPreset({ estacion: 'diseno', extra: 2 }, (id) => id.toUpperCase()), '+2 trabajo(s) al día en DISENO');
  assert.equal(describirPreset({ espera: 20 }), 'espera −20 %');
  assert.equal(describirPreset({ retrabajo: 5 }), 'retrabajo 5 %');
  assert.equal(describirPreset({}), 'sin cambios');
});
