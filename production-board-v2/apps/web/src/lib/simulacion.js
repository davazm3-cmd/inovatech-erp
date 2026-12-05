// ───────────────────────────────────────────────────────────────────────────
// Simulación de escenarios y recomendaciones por reglas (Inteligencia › Operacional).
//
// ESTIMACIÓN POR DISEÑO: un modelo de flujo simplificado (Ley de Little + línea en serie) alimentado con entradas
// reales del tablero. No es un pronóstico ni una medición. Funciones puras y sin dependencias: se prueban con node --test
// (tests/estimaciones-simulacion.test.mjs) y las usa components/inteligencia/Operacional.jsx. Fórmulas, supuestos y
// límites completos: docs/ERP-ESTIMACIONES.md §3 y §4.
//
// Entradas reales (entradasSimulacion):
//   produccion   UP entregadas por día, promedio de los últimos 7 días del historial (incluye el día en curso)
//   llegadas     UP incorporadas (creadas) por día, mismo periodo
//   tep          trabajo en proceso actual (UP)
//   capacidades  capacidad configurada por estación (UP/día, produccion.capacidad); solo estaciones con capacidad > 0
//   retrabajoPct % del trabajo en proceso en estado Retrabajo
//   fraccionEspera  Σ espera promedio ÷ Σ (espera promedio + minutos estándar) de las estaciones con trabajo en proceso
//   enRiesgo     UP en riesgo de entrega
// Modelo (simular):
//   capacidad efectiva = mín(capacidad de cada estación, con la capacidad extra sumada a la estación elegida)
//                        × (1 − % retrabajo)                      (línea en serie: limita la de menor capacidad)
//   producción         = mín(actual × mín(demanda, cap. efectiva) ÷ mín(demanda base, cap. efectiva base), cap. efectiva)
//                        (si la base no tiene demanda ni capacidad, no se escala: mín(actual, cap. efectiva))
//   tiempo de ciclo    = TEP ÷ producción actual (Ley de Little) × (1 − reducción de espera × fracción de espera)
//   TEP esperado       = producción × tiempo de ciclo;  ambos solo si demanda < capacidad efectiva (régimen estable);
//                        si además la producción del escenario es menor que las llegadas, la proyección crece y ambos
//                        valores se advierten como cota optimista (creceTep)
//   UP en riesgo       = actuales × tiempo de ciclo del escenario ÷ actual
//   costo de retraso   = UP en riesgo × costo de demora + TEP × espera promedio × costo de espera (costos de referencia)
//   proyección 14 días = TEP del día anterior + llegadas − producción (sin bajar de 0)
// ───────────────────────────────────────────────────────────────────────────

const r1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export const DIAS_PROYECCION = 14;
export const VENTANA_DIAS = 7;
export const ESCENARIO_BASE = Object.freeze({ estacion: null, extra: 0, espera: 0, retrabajo: null, demanda: 0 });

export function entradasSimulacion({ historia = [], produccionDiaria = null, tep = 0, retrabajoPct = 0, estaciones = [], enRiesgo = 0 } = {}) {
  const ventana = historia.slice(-VENTANA_DIAS);
  const llegadas = ventana.length ? ventana.reduce((a, d) => a + (numero(d.created) ?? 0), 0) / ventana.length : null;
  const capacidades = estaciones.filter((s) => numero(s.capacityTotal) > 0).map((s) => ({ id: s.id, label: s.label, capacidad: Number(s.capacityTotal) }));
  const conTep = estaciones.filter((s) => s.wip > 0);
  const esperaH = conTep.reduce((a, s) => a + (numero(s.waitH) ?? 0), 0);
  const procesoH = conTep.reduce((a, s) => a + (numero(s.processMin) ?? 0) / 60, 0);
  return {
    produccion: numero(produccionDiaria),
    llegadas,
    tep: numero(tep) ?? 0,
    capacidades,
    retrabajoPct: numero(retrabajoPct) ?? 0,
    fraccionEspera: esperaH + procesoH > 0 ? esperaH / (esperaH + procesoH) : 0,
    esperaPromedioH: conTep.length ? esperaH / conTep.length : 0,
    enRiesgo: numero(enRiesgo) ?? 0,
    diasVentana: ventana.length,
  };
}

// Estación de menor capacidad configurada: en una línea en serie es la que limita la producción del sistema.
export const cuelloDeBotella = (capacidades = []) => capacidades.reduce((m, c) => (m == null || c.capacidad < m.capacidad ? c : m), null);

export function capacidadEfectiva(capacidades = [], retrabajoPct = 0, { estacion = null, extra = 0 } = {}) {
  if (!capacidades.length) return null;
  return Math.min(...capacidades.map((c) => c.capacidad + (c.id === estacion ? extra : 0))) * (1 - retrabajoPct / 100);
}

// Motivos por los que no se puede simular (división por cero o entradas ausentes).
export const MOTIVOS_SIN_SIMULACION = Object.freeze({
  sin_produccion: 'no se entregaron trabajos en los últimos 7 días, y sin entregas no se puede estimar el tiempo de ciclo',
  sin_llegadas: 'todavía no hay historial de trabajos recibidos',
  sin_capacidad: 'el laboratorio todavía no define la capacidad de cada estación',
});

export function simular(e, escenario = {}, costos = null) {
  const sc = { ...ESCENARIO_BASE, ...escenario };
  const motivo = !(e?.produccion > 0) ? 'sin_produccion' : e.llegadas == null ? 'sin_llegadas' : !e.capacidades?.length ? 'sin_capacidad' : null;
  if (motivo) return { disponible: false, motivo, detalle: MOTIVOS_SIN_SIMULACION[motivo] };
  const r = sc.retrabajo ?? e.retrabajoPct;
  const lambda0 = e.llegadas;
  const lambdaS = e.llegadas * (1 + sc.demanda / 100);
  const c0 = capacidadEfectiva(e.capacidades, e.retrabajoPct);
  const cS = capacidadEfectiva(e.capacidades, r, { estacion: sc.estacion, extra: sc.extra });
  const base = Math.min(lambda0, c0);
  const anclada = base > 0;
  const tpS = Math.min(anclada ? e.produccion * (Math.min(lambdaS, cS) / base) : e.produccion, cS);
  const lt0 = e.tep / e.produccion;
  const estable = lambdaS < cS;
  const ltS = estable ? lt0 * (1 - (sc.espera / 100) * e.fraccionEspera) : null;
  const tepS = estable ? tpS * ltS : null;
  const riesgoS = estable ? (lt0 > 0 ? Math.round(e.enRiesgo * (ltS / lt0)) : e.enRiesgo) : null;
  const costo = (riesgo, tep, esperaH) => (costos && riesgo != null && tep != null
    ? Math.round(riesgo * costos.costoDemoraPorPUDia + tep * esperaH * costos.costoHoraEsperaWIP) : null);
  const series = [];
  let wB = e.tep;
  let wS = e.tep;
  for (let d = 1; d <= DIAS_PROYECCION; d += 1) {
    wB = Math.max(0, wB + lambda0 - e.produccion);
    wS = Math.max(0, wS + lambdaS - tpS);
    series.push({ day: `D+${d}`, base: r1(wB), escenario: r1(wS) });
  }
  return {
    disponible: true, estable, anclada, cuello: cuelloDeBotella(e.capacidades), estacionExtra: sc.estacion,
    // Aunque la demanda quepa en la capacidad, si la producción del escenario es menor que las llegadas la proyección crece:
    // los valores de la Ley de Little suponen que la producción alcanza a la demanda (la interfaz lo advierte).
    creceTep: tpS < lambdaS, crecimientoDiario: r1(Math.max(0, lambdaS - tpS)),
    lambdaBefore: r1(lambda0), lambdaAfter: r1(lambdaS),
    tpBefore: r1(e.produccion), tpAfter: r1(tpS),
    ltBefore: r1(lt0), ltAfter: ltS == null ? null : r1(ltS),
    wipBefore: e.tep, wipAfter: tepS == null ? null : Math.round(tepS),
    riskBefore: e.enRiesgo, riskAfter: riesgoS,
    capBefore: r1(c0), capAfter: r1(cS),
    codBefore: costo(e.enRiesgo, e.tep, e.esperaPromedioH),
    codAfter: estable ? costo(riesgoS, tepS, e.esperaPromedioH * (1 - sc.espera / 100)) : null,
    series,
  };
}

// ── Recomendaciones por reglas (BI solo recomienda; nada se ejecuta) ───────────────────────────────
// «Simular» precarga un escenario de partida EDITABLE. Los valores fijos (20 %, 15 %, +2 UP/día) son valores de partida
// de la interfaz, no estimaciones del impacto: el impacto se lee en la simulación y en los hechos de cada regla.
export const PRESET_RESECUENCIAR = Object.freeze({ espera: 20 });
export const PRESET_ACCION_ELEVAR = Object.freeze({ extra: 2 });
export const PRESET_ACCION_OTRA = Object.freeze({ espera: 15 });
export const MAX_RECOMENDACIONES = 6;
export const MAX_ACCIONES_CONFIGURADAS = 2;

export const REGLAS_RECOMENDACION = Object.freeze([
  { id: 'cap-constraint', tipo: 'elevar', regla: 'El cuello de botella tiene una utilización ≥ el umbral de saturación alta configurado (produccion.restricciones).',
    escenario: 'Capacidad extra en esa estación = UP por encima de su capacidad hoy (mínimo 1, máximo 8).' },
  { id: 'resequence', tipo: 'explotar', regla: 'Hay UP en riesgo de entrega (buffer menor al umbral configurado o fecha compromiso incumplida).',
    escenario: 'Reducción de espera de 20 % (valor de partida editable, no una estimación).' },
  { id: 'wait', tipo: 'subordinar', regla: 'Una estación con trabajo en proceso espera, en promedio, más que su espera base configurada (produccion.capacidad); se elige la de mayor exceso.',
    escenario: 'Reducción de espera = exceso ÷ espera promedio, en pasos de 5 % (entre 5 % y 50 %).' },
  { id: 'rework', tipo: 'explotar', regla: 'El % de retrabajo del trabajo en proceso supera el umbral configurado (inteligencia.tablero › umbrales).',
    escenario: '% de retrabajo igual al umbral.' },
  { id: 'toc', tipo: 'según la acción', regla: 'Acciones configuradas para el cuello de botella (produccion.acciones_restriccion): las 2 primeras, sin pasar de 6 recomendaciones.',
    escenario: 'Elevar: +2 UP/día en el cuello de botella; otras: reducción de espera de 15 % (valores de partida editables).' },
]);

const FORMATO = { horas: (h) => `${r1(h)} h`, mxn: (n) => `$${Math.round(n)}` };

export function recomendaciones({
  restriccion = null, estaciones = [], esperaBase = {}, enRiesgo = 0, prediccion = null, retrabajoPct = 0, umbralRetrabajo = null,
  retrabajosActivos = 0, costoRetrabajoUP = null, saturacionAlta = null, fmt = FORMATO,
} = {}) {
  const recs = [];
  const c = restriccion;
  if (c?.configurada && saturacionAlta != null && c.utilization >= saturacionAlta) {
    recs.push({
      id: 'cap-constraint', regla: 'cap-constraint', tipo: 'elevar', titulo: `Agregar capacidad en ${c.label}`,
      detalle: `Utilización ${c.utilization}% (${c.capacityUsed} de ${c.capacityTotal} trabajos), por encima del límite de saturación alta (${saturacionAlta}%), con ${c.wip} trabajo(s) en proceso.`,
      impacto: c.sobrecapacidad > 0
        ? `${c.sobrecapacidad} trabajo(s) por encima de la capacidad hoy${c.costoEstimado != null ? ` · ${fmt.mxn(c.costoEstimado)}/día (estimación con costos de referencia)` : ''}`
        : 'Sin sobrecapacidad hoy',
      preset: { estacion: c.id, extra: clamp(c.sobrecapacidad || 1, 1, 8) },
    });
  }
  if (enRiesgo > 0) {
    recs.push({
      id: 'resequence', regla: 'resequence', tipo: 'explotar', titulo: `Reordenar ${enRiesgo} trabajo(s) en riesgo de entrega`,
      detalle: 'Darles prioridad sobre los demás: están cerca de su fecha de entrega o ya la pasaron.',
      impacto: prediccion ? `${prediccion.incumplidas} ya incumplida(s) · ${prediccion.predichas} con menos de ${prediccion.umbral} h de margen` : `${enRiesgo} trabajo(s) en riesgo`,
      preset: { ...PRESET_RESECUENCIAR },
    });
  }
  const excesos = estaciones
    .filter((s) => s.wip > 0 && esperaBase[s.id] != null && s.waitH > esperaBase[s.id])
    .map((s) => ({ s, base: esperaBase[s.id], exceso: s.waitH - esperaBase[s.id] }))
    .sort((a, b) => b.exceso - a.exceso);
  if (excesos.length) {
    const { s, base, exceso } = excesos[0];
    recs.push({
      id: 'wait', regla: 'wait', tipo: 'subordinar', titulo: `Reducir espera en ${s.label}`,
      detalle: `Espera promedio ${fmt.horas(s.waitH)} frente a la espera base configurada de ${fmt.horas(base)} para la estación.`,
      impacto: `${fmt.horas(exceso)} de exceso por trabajo en espera`,
      preset: { espera: clamp(Math.round(((exceso / s.waitH) * 100) / 5) * 5, 5, 50) },
    });
  }
  if (umbralRetrabajo != null && retrabajoPct > umbralRetrabajo) {
    recs.push({
      id: 'rework', regla: 'rework', tipo: 'explotar', titulo: 'Inspección en origen para reducir retrabajo',
      detalle: `Retrabajo ${retrabajoPct}% del trabajo en proceso, por encima del límite (${umbralRetrabajo}%). Detectar defectos antes evita consumir capacidad dos veces.`,
      impacto: `${retrabajosActivos} retrabajo(s) activo(s)${costoRetrabajoUP != null ? ` · ${fmt.mxn(retrabajosActivos * costoRetrabajoUP)} con el costo de referencia` : ''}`,
      preset: { retrabajo: umbralRetrabajo },
    });
  }
  for (const a of (c?.acciones || []).slice(0, MAX_ACCIONES_CONFIGURADAS)) {
    if (recs.length >= MAX_RECOMENDACIONES) break;
    recs.push({
      id: `toc-${a.id}`, regla: 'toc', tipo: a.tipo, titulo: a.accion,
      detalle: `Acción configurada para el cuello de botella ${c.label} (tipo ${a.tipo}, esfuerzo ${a.esfuerzo}).`,
      impacto: a.impacto && a.impacto !== '—' ? `${a.impacto} (declarado en la configuración)` : 'Impacto no declarado',
      preset: a.tipo === 'elevar' ? { estacion: c.id, ...PRESET_ACCION_ELEVAR } : { ...PRESET_ACCION_OTRA },
    });
  }
  return recs.slice(0, MAX_RECOMENDACIONES);
}

// Texto del escenario que precarga «Simular» (transparencia: qué valores se cargan).
export function describirPreset(preset = {}, etiquetaEstacion = (id) => id) {
  const partes = [];
  if (preset.extra) partes.push(`+${preset.extra} trabajo(s) al día${preset.estacion ? ` en ${etiquetaEstacion(preset.estacion)}` : ''}`);
  if (preset.espera) partes.push(`espera −${preset.espera} %`);
  if (preset.retrabajo != null) partes.push(`retrabajo ${preset.retrabajo} %`);
  if (preset.demanda) partes.push(`demanda ${preset.demanda > 0 ? '+' : ''}${preset.demanda} %`);
  return partes.join(' · ') || 'sin cambios';
}
