// Eficiencia de Flujo: medición con eventos «inicio»/«salida» y estimación de respaldo rotulada. Prueba de unidad sin
// pilas (entra en `npm test`) con datos controlados. Definición, supuestos y límites: docs/ERP-ESTIMACIONES.md §2.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  unidadParaEficiencia, medicionCompleta, eficienciaMedida, eficienciaEstimadaUP, eficienciaEstimada, serieEficiencia, kpiEficienciaFlujo,
  eficienciaUPMedida,
} from '../apps/web/src/lib/eficienciaFlujo.js';

const H = 3600;
// UP normalizada (forma de unidadParaEficiencia) con valores controlados.
const up = (o) => ({ entregaDia: null, visitas: 0, visitasConInicio: 0, segundosProceso: 0, segundosCiclo: null, minutosEstandar: 0, horasDesdeIngreso: null, ...o });
const D0 = '2026-09-26', D1 = '2026-09-27', D2 = '2026-09-28';
const DATOS = [
  up({ entregaDia: D1, visitas: 3, visitasConInicio: 3, segundosProceso: 3 * H, segundosCiclo: 30 * H }), // completa: 10 %
  up({ entregaDia: D1, visitas: 2, visitasConInicio: 1, segundosProceso: 1 * H, segundosCiclo: 10 * H }), // incompleta
  up({ entregaDia: D2, visitas: 4, visitasConInicio: 4, segundosProceso: 6 * H, segundosCiclo: 20 * H }), // completa: 30 %
  up({ entregaDia: D2, visitas: 0, visitasConInicio: 0, segundosProceso: 0, segundosCiclo: 5 * H }), // sin visitas
  up({ entregaDia: null, visitas: 2, visitasConInicio: 2, segundosProceso: 2 * H, segundosCiclo: null }), // en flujo
  up({ entregaDia: D0, visitas: 1, visitasConInicio: 1, segundosProceso: 9 * H, segundosCiclo: 10 * H }), // otro periodo
];

test('normalización de una fila de GET /produccion/unidades (texto decimal del servidor)', () => {
  const fila = { status: 'entregada', delivered_at: '2026-09-27T18:00:00.000Z', submitted_at: '2026-09-25T18:00:00.000Z', delivered_day: D1,
    flow_measure: { visits: 5, visits_started: 4, process_seconds: '3600.250000', cycle_seconds: '172800.000000' } };
  assert.deepEqual(unidadParaEficiencia(fila, 145), { entregaDia: D1, visitas: 5, visitasConInicio: 4, segundosProceso: 3600.25, segundosCiclo: 172800,
    minutosEstandar: 145, horasDesdeIngreso: 48 });
  const enFlujo = unidadParaEficiencia({ status: 'en_flujo', delivered_at: null, delivered_day: null, flow_measure: { visits: 1, visits_started: 1, process_seconds: '60', cycle_seconds: null } });
  assert.equal(enFlujo.entregaDia, null, 'una UP no entregada no pertenece a ningún periodo');
  assert.equal(enFlujo.horasDesdeIngreso, null);
  assert.equal(unidadParaEficiencia({ status: 'entregada', delivered_at: 'x' }).visitas, 0, 'sin medición: 0 visitas');
});

test('medición completa: al menos una visita, todas con inicio y ciclo positivo', () => {
  assert.equal(medicionCompleta(DATOS[0]), true);
  assert.equal(medicionCompleta(DATOS[1]), false, 'una visita sin inicio deja la UP fuera');
  assert.equal(medicionCompleta(DATOS[3]), false, 'sin visitas no hay tiempo de proceso que medir');
  assert.equal(medicionCompleta(up({ visitas: 1, visitasConInicio: 1, segundosCiclo: 0 })), false, 'ciclo 0: no se divide');
});

test('eficiencia medida = Σ proceso ÷ Σ ciclo de las UP completas entregadas en el periodo (no promedio de cocientes)', () => {
  const m = eficienciaMedida(DATOS, [D1, D2]);
  assert.equal(m.valor, 18, '(3 h + 6 h) ÷ (30 h + 20 h) = 18 %, no (10 % + 30 %) ÷ 2 = 20 %');
  assert.equal(m.upMedidas, 2);
  assert.equal(m.upEntregadas, 4, 'cobertura: entregadas en el periodo, con o sin medición');
  assert.equal(m.visitas, 9);
  assert.equal(m.visitasConInicio, 8);
  assert.equal(m.horasProceso, 9);
  assert.equal(m.horasCiclo, 50);
  assert.equal(eficienciaMedida(DATOS, [D0]).valor, 90, 'periodo distinto, UP distinta');
  assert.equal(eficienciaMedida(DATOS, []).valor, null);
  assert.equal(eficienciaMedida([DATOS[1], DATOS[3]], [D1, D2]).valor, null, 'sin UP completas no hay medición');
  // Límite superior: el proceso de una UP nunca excede su ciclo (las visitas son tramos disjuntos de su vida).
  assert.equal(eficienciaMedida([up({ entregaDia: D1, visitas: 1, visitasConInicio: 1, segundosProceso: 10 * H, segundosCiclo: 10 * H })], [D1]).valor, 100);
});

test('estimación por UP: minutos estándar ÷ ciclo laboral (días desde el ingreso × jornada), mínimo 1 h, tope 100 %', () => {
  assert.equal(eficienciaEstimadaUP(up({ minutosEstandar: 120, horasDesdeIngreso: 48 }), 8), 12.5, '2 h ÷ (2 días × 8 h)');
  assert.equal(eficienciaEstimadaUP(up({ minutosEstandar: 30, horasDesdeIngreso: 1 }), 8), 50, 'ciclo laboral mínimo 1 h');
  assert.equal(eficienciaEstimadaUP(up({ minutosEstandar: 600, horasDesdeIngreso: 24 }), 8), 100, 'tope 100 %');
  assert.equal(eficienciaEstimadaUP(up({ minutosEstandar: 120, horasDesdeIngreso: 48 }), null), null, 'sin jornada configurada no se estima');
  assert.equal(eficienciaEstimadaUP(up({ minutosEstandar: 120, horasDesdeIngreso: null }), 8), null);
});

test('estimación del periodo: promedio redondeado de los promedios diarios redondeados (fórmula previa del tablero)', () => {
  const xs = [
    up({ entregaDia: D1, minutosEstandar: 120, horasDesdeIngreso: 48 }), // 12.5
    up({ entregaDia: D1, minutosEstandar: 134, horasDesdeIngreso: 50 }), // 2.2333 h ÷ 16.667 h = 13.4
    up({ entregaDia: D2, minutosEstandar: 30, horasDesdeIngreso: 1 }), // 50
  ];
  const e = eficienciaEstimada(xs, [D1, D2], 8);
  assert.equal(e.valor, 32, 'día 1: round(12.95) = 13; día 2: 50; periodo: round(31.5) = 32');
  assert.equal(e.diasConEntregas, 2);
  assert.deepEqual(serieEficiencia(xs, [D0, D1, D2], 8), [
    { iso: D0, medida: null, estimada: null }, { iso: D1, medida: null, estimada: 13 }, { iso: D2, medida: null, estimada: 50 },
  ]);
});

// Oráculo del recorrido original, independiente del agrupamiento nuevo.
const serieCanonica=(unidades,dias,jornadaH)=>dias.map(d=>({iso:d,
  medida:eficienciaMedida(unidades,[d]).valor,estimada:eficienciaEstimada(unidades,[d],jornadaH).valor}));

test('serie diaria conserva orden, duplicados, fronteras y aritmética exacta',()=>{
  const dias=['2026-10-11','2026-10-12','2026-10-13','2026-10-12',null,NaN];
  const xs=[
    up({entregaDia:'2026-10-11',visitas:2,visitasConInicio:2,segundosProceso:0.1,segundosCiclo:1,
      minutosEstandar:71,horasDesdeIngreso:23.99}),
    up({entregaDia:'2026-10-12',visitas:1,visitasConInicio:1,segundosProceso:0.2,segundosCiclo:2,
      minutosEstandar:89,horasDesdeIngreso:24}),
    up({entregaDia:'2026-10-12',visitas:1,visitasConInicio:0,segundosProceso:0.3,segundosCiclo:3,
      minutosEstandar:30,horasDesdeIngreso:24.01}),
    up({entregaDia:'2026-10-13',visitas:1,visitasConInicio:1,segundosProceso:1,segundosCiclo:0,
      minutosEstandar:120,horasDesdeIngreso:-1}),
    up({entregaDia:null,visitas:1,visitasConInicio:1,segundosProceso:4,segundosCiclo:5}),
    up({entregaDia:NaN,visitas:1,visitasConInicio:1,segundosProceso:1,segundosCiclo:2,
      minutosEstandar:10,horasDesdeIngreso:1}),
  ];
  for(const jornadaH of [null,0,8])assert.deepEqual(serieEficiencia(xs,dias,jornadaH),serieCanonica(xs,dias,jornadaH));
  assert.deepEqual(serieEficiencia(xs,[],8),[]);
});

test('serie de 26 000 UP conserva el resultado canónico tras agrupar por día',()=>{
  const dias=Array.from({length:30},(_,i)=>`2026-10-${String(i+1).padStart(2,'0')}`);
  const xs=Array.from({length:26000},(_,i)=>up({
    entregaDia:i%19===0?null:dias[i%30],visitas:i%5===0?0:2,visitasConInicio:i%7===0?1:2,
    segundosProceso:(i%137)*0.1,segundosCiclo:i%17===0?0:100+i%31,
    minutosEstandar:30+i%83,horasDesdeIngreso:i%11===0?null:1+i%89,
  }));
  assert.deepEqual(serieEficiencia(xs,dias,8),serieCanonica(xs,dias,8));
});

test('indicador: la medida tiene prioridad y declara su cobertura; el delta compara solo la misma fuente', () => {
  const previas = [up({ entregaDia: D0, visitas: 2, visitasConInicio: 2, segundosProceso: 2 * H, segundosCiclo: 20 * H, minutosEstandar: 60, horasDesdeIngreso: 30 })];
  const k = kpiEficienciaFlujo({ unidades: [...DATOS, ...previas], dias: [D1, D2], diasPrevios: [D0], jornadaH: 8 });
  assert.equal(k.fuente, 'medida');
  assert.equal(k.value, 18);
  assert.equal(k.display, '18%');
  assert.equal(k.label, 'Eficiencia de Flujo');
  assert.match(k.hint, /^Medida:/);
  assert.equal(k.cobertura, '2 de 4 UP entregadas (2 días) con inicio en todas sus visitas · 8 de 9 visitas con inicio');
  // Periodo anterior (D0): dos UP completas, (9 h + 2 h) ÷ (10 h + 20 h) = 36.7 % → 37 %.
  assert.equal(eficienciaMedida([...DATOS, ...previas], [D0]).valor, 37);
  assert.equal(k.delta, 18 - 37, 'contra la medida del periodo anterior');
});

test('sin UP con medición completa: estimación rotulada «est.», nunca presentada como medición; sin jornada: «—»', () => {
  const sinInicio = [
    up({ entregaDia: D1, visitas: 3, visitasConInicio: 0, segundosCiclo: 48 * H, minutosEstandar: 120, horasDesdeIngreso: 48 }),
    up({ entregaDia: D0, visitas: 3, visitasConInicio: 3, segundosProceso: 4 * H, segundosCiclo: 16 * H, minutosEstandar: 30, horasDesdeIngreso: 1 }),
  ];
  const k = kpiEficienciaFlujo({ unidades: sinInicio, dias: [D1], diasPrevios: [D0], jornadaH: 8 });
  assert.equal(k.fuente, 'estimada');
  assert.equal(k.value, 13);
  assert.equal(k.display, '13% est.');
  assert.match(k.label, /estimada/);
  assert.match(k.hint, /^Estimación, no medición/);
  assert.equal(k.delta, 13 - 50, 'delta entre estimaciones (el periodo previo tiene medida, pero se compara la misma fuente)');
  const nada = kpiEficienciaFlujo({ unidades: sinInicio, dias: [D1], diasPrevios: [D0], jornadaH: null });
  assert.equal(nada.fuente, null);
  assert.equal(nada.display, '—');
  assert.equal(nada.delta, null);
  // Propiedad: cualquier valor estimado se muestra con «est.»; uno medido, sin él.
  for (const jornadaH of [4, 8, 10]) {
    for (const datos of [sinInicio, DATOS]) {
      const x = kpiEficienciaFlujo({ unidades: datos, dias: [D1, D2], diasPrevios: [D0], jornadaH });
      if (x.fuente === 'estimada') assert.match(x.display, / est\.$/);
      if (x.fuente === 'medida') assert.doesNotMatch(x.display, /est/);
    }
  }
});

test('hoja de la UP: eficiencia medida solo con medición completa; si no, null (la interfaz muestra la estimación rotulada)', () => {
  const base = { entregaDia: '2026-10-01', visitas: 3, visitasConInicio: 3, segundosProceso: 3600, segundosCiclo: 14400, minutosEstandar: 90, horasDesdeIngreso: 4 };
  assert.equal(eficienciaUPMedida(base), 25, '3 600 s de proceso ÷ 14 400 s de ciclo');
  assert.equal(eficienciaUPMedida({ ...base, visitasConInicio: 2 }), null, 'una visita sin «Iniciar»: no hay medición completa');
  assert.equal(eficienciaUPMedida({ ...base, segundosCiclo: null }), null, 'sin entregar no hay ciclo');
  assert.equal(eficienciaUPMedida({ ...base, visitas: 0, visitasConInicio: 0 }), null);
  assert.equal(eficienciaUPMedida(undefined), null);
});
