// ───────────────────────────────────────────────────────────────────────────
// Eficiencia de Flujo: MEDICIÓN con eventos reales y ESTIMACIÓN de respaldo.
//
// Funciones puras y sin dependencias (se prueban con node --test en tests/estimaciones-eficiencia.test.mjs; las usa
// lib/flow.js). Definiciones, supuestos y límites completos en docs/ERP-ESTIMACIONES.md §2.
//
// Entrada por UP (forma normalizada, ver `unidadParaEficiencia`):
//   entregaDia        fecha de entrega en la zona del laboratorio (YYYY-MM-DD) o null si no se ha entregado
//   visitas           pasos por un nodo terminados en «salida» (completar o adelantar)
//   visitasConInicio  de esas visitas, las que tuvieron «Iniciar en estación» entre su entrada y su salida
//   segundosProceso   Σ (salida − inicio) de las visitas con inicio (medido por el servidor con los eventos)
//   segundosCiclo     entrega − incorporación de la UP (medido por el servidor)
//   minutosEstandar   Σ minutos estándar de los nodos de su ruta (configuración; solo para la estimación)
//   horasDesdeIngreso entrega − ingreso de la orden, en horas (solo para la estimación)
//
// MEDIDA de un periodo (conjunto de días): sobre las UP ENTREGADAS en esos días con medición completa (≥ 1 visita y
// TODAS sus visitas con inicio):  Σ segundosProceso ÷ Σ segundosCiclo × 100, redondeado a entero.
// ESTIMADA (respaldo, fórmula previa del tablero): por UP, minutos estándar ÷ ciclo laboral (días naturales desde el
// ingreso × jornada configurada, mínimo 1 h), tope 100 %; por día, promedio redondeado de sus UP; por periodo, promedio
// redondeado de los días con entregas. Nunca se mezcla con la medida.
// ───────────────────────────────────────────────────────────────────────────

const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const promedio = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;

// Fila de GET /produccion/unidades (+ minutos estándar de su ruta) → forma normalizada.
export function unidadParaEficiencia(u, minutosEstandar = 0) {
  const m = u.flow_measure || {};
  const entregada = u.status === 'entregada' && u.delivered_at;
  return {
    entregaDia: entregada ? u.delivered_day ?? null : null,
    visitas: numero(m.visits) ?? 0,
    visitasConInicio: numero(m.visits_started) ?? 0,
    segundosProceso: numero(m.process_seconds) ?? 0,
    segundosCiclo: numero(m.cycle_seconds),
    minutosEstandar: numero(minutosEstandar) ?? 0,
    horasDesdeIngreso: entregada && u.submitted_at ? (Date.parse(u.delivered_at) - Date.parse(u.submitted_at)) / 3600000 : null,
  };
}

// Una UP entra en la medición solo si TODAS sus visitas tienen inicio (y hay al menos una y un ciclo positivo):
// así su tiempo de proceso es completo. Las demás quedan fuera del valor y se informan en la cobertura.
export const medicionCompleta = (u) => u.visitas > 0 && u.visitasConInicio === u.visitas && u.segundosCiclo > 0;

// Eficiencia MEDIDA de una sola UP (hoja de la UP): solo si su medición está completa (entregada y con inicio en todas
// sus visitas); si no, null y la interfaz muestra la estimación rotulada.
export const eficienciaUPMedida = (u) => (u && medicionCompleta(u) ? Math.round((u.segundosProceso / u.segundosCiclo) * 100) : null);

const delPeriodo = (unidades, dias) => {
  const set = new Set(dias);
  return unidades.filter((u) => u.entregaDia && set.has(u.entregaDia));
};

export function eficienciaMedida(unidades, dias) {
  const entregadas = delPeriodo(unidades, dias);
  const completas = entregadas.filter(medicionCompleta);
  const proceso = completas.reduce((a, u) => a + u.segundosProceso, 0);
  const ciclo = completas.reduce((a, u) => a + u.segundosCiclo, 0);
  return {
    valor: completas.length && ciclo > 0 ? Math.round((proceso / ciclo) * 100) : null,
    upMedidas: completas.length,
    upEntregadas: entregadas.length,
    visitas: entregadas.reduce((a, u) => a + u.visitas, 0),
    visitasConInicio: entregadas.reduce((a, u) => a + u.visitasConInicio, 0),
    horasProceso: proceso / 3600,
    horasCiclo: ciclo / 3600,
  };
}

// Estimación por UP. Sin jornada configurada no hay estimación (no se supone una jornada).
export function eficienciaEstimadaUP(u, jornadaH) {
  if (!(jornadaH > 0) || u.horasDesdeIngreso == null || u.horasDesdeIngreso < 0) return null;
  const cicloLaboralH = Math.max(1, (u.horasDesdeIngreso / 24) * jornadaH);
  return Math.min(100, ((u.minutosEstandar / 60) / cicloLaboralH) * 100);
}

export function eficienciaEstimada(unidades, dias, jornadaH) {
  const entregadas = delPeriodo(unidades, dias);
  const porDia = [];
  for (const d of dias) {
    const xs = entregadas.filter((u) => u.entregaDia === d).map((u) => eficienciaEstimadaUP(u, jornadaH)).filter((v) => v != null);
    if (xs.length) porDia.push(Math.round(promedio(xs)));
  }
  return { valor: porDia.length ? Math.round(promedio(porDia)) : null, upEntregadas: entregadas.length, diasConEntregas: porDia.length };
}

// Serie diaria para la gráfica: medida y estimada por separado (cada punto con su fuente).
// Conservar el orden de las UP dentro de cada día mantiene las sumas y redondeos
// idénticos; la serie evita recorrer todas las UP dos veces por cada día.
export const serieEficiencia = (unidades, dias, jornadaH) => {
  const buscados = new Set(dias),porDia = new Map();
  for (const u of unidades) {
    const d = u.entregaDia;
    if (!d || !buscados.has(d)) continue;
    let xs = porDia.get(d);
    if (!xs) {xs=[];porDia.set(d,xs);}
    xs.push(u);
  }
  return dias.map((d) => {
    const xs=porDia.get(d)??[];
    return {iso:d,medida:eficienciaMedida(xs,[d]).valor,estimada:eficienciaEstimada(xs,[d],jornadaH).valor};
  });
};

// Indicador del periodo (barra ejecutiva / Producción): la medida cuando existe; si no, la estimación rotulada «est.».
// El delta solo compara valores de la misma fuente.
export function kpiEficienciaFlujo({ unidades = [], dias = [], diasPrevios = [], jornadaH = null } = {}) {
  const medida = eficienciaMedida(unidades, dias);
  const medidaPrev = eficienciaMedida(unidades, diasPrevios);
  const estimada = eficienciaEstimada(unidades, dias, jornadaH);
  const estimadaPrev = eficienciaEstimada(unidades, diasPrevios, jornadaH);
  const n = dias.length;
  const cobertura = `${medida.upMedidas} de ${medida.upEntregadas} UP entregadas (${n} días) con inicio en todas sus visitas · `
    + `${medida.visitasConInicio} de ${medida.visitas} visitas con inicio`;
  const base = { medida, estimada, cobertura };
  if (medida.valor != null) {
    return {
      ...base, fuente: 'medida', value: medida.valor, display: `${medida.valor}%`, label: 'Eficiencia de Flujo',
      delta: medidaPrev.valor == null ? null : medida.valor - medidaPrev.valor,
      hint: `Medida: Σ (salida − inicio) de las visitas ÷ Σ tiempo de ciclo (incorporación → entrega) · ${cobertura}`,
    };
  }
  if (estimada.valor != null) {
    return {
      ...base, fuente: 'estimada', value: estimada.valor, display: `${estimada.valor}% est.`, label: 'Eficiencia de Flujo (estimada)',
      delta: estimadaPrev.valor == null ? null : estimada.valor - estimadaPrev.valor,
      hint: `Estimación, no medición: ninguna UP entregada en ${n} días tiene inicio en todas sus visitas (${cobertura}). `
        + 'Minutos estándar de la ruta ÷ tiempo de ciclo en horas laborables (días desde el ingreso × jornada configurada)',
    };
  }
  return {
    ...base, fuente: null, value: null, display: '—', label: 'Eficiencia de Flujo', delta: null,
    hint: `Sin UP entregadas con medición completa ni estimación posible en ${n} días (la estimación requiere la jornada configurada) · ${cobertura}`,
  };
}
