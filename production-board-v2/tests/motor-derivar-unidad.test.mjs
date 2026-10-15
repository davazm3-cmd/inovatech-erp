import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarUnidadActiva } from '../shared/flujo/motor.js';

const HOUR = 3600 * 1000;
const r1 = (n) => Math.round(n * 10) / 10;
const cl = (n, a, b) => Math.min(b, Math.max(a, n));

const T0 = Date.UTC(2026, 9, 5, 14, 0, 0);

const unidad = (extra = {}) => ({
  id: 'up-1', code: 'UP-0001', estacion: 'diseno', prioridad: 2, ruta: ['diseno', 'fresado'],
  createdTs: T0, enteredTs: T0 + 2 * HOUR, dueTs: T0 + 96 * HOUR, extra: { a: 1, b: ['x'] }, ...extra,
});
const memo = (over = {}, uExtra = {}) => ({
  unidad: unidad(uExtra), procesoAntesMin: 45, procesoMin: 90, restanteH: 30, startedTs: T0 + 5 * HOUR, ...over,
});

// Reescritura independiente de las fórmulas originales.
function esperado(m, now, P) {
  const jornada = P?.jornadaH ?? null;
  const umbral = P?.umbralRiesgoH ?? null;
  const u = m.unidad;
  const edadH = Math.max(0, (now - u.createdTs) / HOUR);
  const proceso = m.procesoAntesMin + (m.startedTs ? Math.min(m.procesoMin, (now - m.startedTs) / 60000) : 0);
  const horasLab = jornada ? Math.max(1, (edadH / 24) * jornada) : null;
  const eta = now + m.restanteH * HOUR;
  const buffer = u.dueTs == null ? null : r1((u.dueTs - eta) / HOUR);
  const sla = buffer != null && buffer < 0 ? 'incumplido'
    : buffer != null && umbral != null && buffer < umbral ? 'en-riesgo' : 'ok';
  return {
    flowAgeDays: r1(edadH / 24),
    leadTimeDays: r1(edadH / 24),
    waitingHours: r1(Math.max(0, ((m.startedTs ?? now) - u.enteredTs) / HOUR)),
    capacidadConsumidaMin: Math.round(proceso),
    flowEfficiency: horasLab ? cl(Math.round(proceso / 60 / horasLab * 100), 0, 100) : null,
    etaTs: eta, bufferH: buffer, sla,
  };
}

const CAMPOS = ['flowAgeDays', 'leadTimeDays', 'waitingHours', 'capacidadConsumidaMin', 'flowEfficiency', 'etaTs', 'bufferH', 'sla'];
const relojes = [T0 + 1 * HOUR, T0 + 7.37 * HOUR, T0 + 53.9 * HOUR];
const plazos = [
  { jornadaH: 8, umbralRiesgoH: 12 }, { jornadaH: 8 }, { umbralRiesgoH: 12 }, {}, null, undefined,
];
const memos = [
  memo(), memo({ startedTs: null }), memo({ startedTs: T0 + 1 * HOUR, procesoMin: 20 }),
];

test('derivarUnidadActiva: mismas fórmulas para varios relojes, plazos y memos', () => {
  for (const now of relojes) for (const P of plazos) for (const m of memos) {
    const r = derivarUnidadActiva(m, now, P);
    const e = esperado(m, now, P);
    for (const k of CAMPOS) assert.deepEqual(r[k], e[k], `${k} now=${now} P=${JSON.stringify(P)}`);
  }
});

test('derivarUnidadActiva: conserva las claves de unidad y el orden de las derivadas', () => {
  const m = memo();
  const r = derivarUnidadActiva(m, relojes[1], plazos[0]);
  for (const k of Object.keys(m.unidad)) assert.deepEqual(r[k], m.unidad[k], k);
  assert.deepEqual(Object.keys(r).slice(-CAMPOS.length), CAMPOS);
  assert.equal(r.extra, m.unidad.extra);
  assert.notEqual(r, m.unidad);
});

test('derivarUnidadActiva: sla incumplido / en-riesgo / ok según bufferH y umbral', () => {
  const now = T0 + 10 * HOUR;
  const P = { jornadaH: 8, umbralRiesgoH: 12 };
  const conBuffer = (h) => memo({ restanteH: 30 }, { dueTs: now + 30 * HOUR + h * HOUR });
  let r = derivarUnidadActiva(conBuffer(-5), now, P);
  assert.equal(r.bufferH, -5); assert.equal(r.sla, 'incumplido');
  r = derivarUnidadActiva(conBuffer(5), now, P);
  assert.equal(r.bufferH, 5); assert.equal(r.sla, 'en-riesgo');
  r = derivarUnidadActiva(conBuffer(20), now, P);
  assert.equal(r.bufferH, 20); assert.equal(r.sla, 'ok');
  // Sin umbral configurado no se supone uno: buffer positivo es ok.
  r = derivarUnidadActiva(conBuffer(5), now, { jornadaH: 8 });
  assert.equal(r.sla, 'ok');
  // Con buffer negativo el umbral no importa.
  r = derivarUnidadActiva(conBuffer(-5), now, {});
  assert.equal(r.sla, 'incumplido');
});

test('derivarUnidadActiva: dueTs null deja bufferH null y sla ok', () => {
  for (const P of plazos) {
    for (const dueTs of [null, undefined]) {
      const r = derivarUnidadActiva(memo({}, { dueTs }), relojes[2], P);
      assert.equal(r.bufferH, null);
      assert.equal(r.sla, 'ok');
    }
  }
});

test('derivarUnidadActiva: flowEfficiency sin jornada es null y con jornada queda en 0..100', () => {
  assert.equal(derivarUnidadActiva(memo(), relojes[1], {}).flowEfficiency, null);
  const alta = derivarUnidadActiva(memo({ procesoAntesMin: 100000 }), relojes[1], { jornadaH: 8 });
  assert.equal(alta.flowEfficiency, 100);
});

test('derivarUnidadActiva: no muta la memo ni la unidad base', () => {
  const m = memo();
  const copia = structuredClone(m);
  const congelada = Object.freeze({ ...m, unidad: Object.freeze({ ...m.unidad }) });
  derivarUnidadActiva(m, relojes[0], plazos[0]);
  derivarUnidadActiva(congelada, relojes[0], plazos[0]);
  assert.deepEqual(m, copia);
  const P = Object.freeze({ jornadaH: 8, umbralRiesgoH: 12 });
  derivarUnidadActiva(m, relojes[2], P);
  assert.deepEqual(m, copia);
});
