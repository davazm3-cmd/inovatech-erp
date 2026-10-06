// ───────────────────────────────────────────────────────────────────────────
// Precisión del pronóstico semanal (indicador de la barra ejecutiva / Producción › Analítica de flujo).
//
// La calcula el servidor (GET /inteligencia/operacional, `precision`): por cada semana CERRADA con pronóstico registrado
// ANTES de empezar (bi_forecast_snapshots), precisión = máx(0, (1 − |real − pronóstico| ÷ pronóstico) × 100) con un
// decimal; las semanas con pronóstico 0 no tienen precisión y no cuentan; el indicador es el promedio con un decimal.
// Aquí solo se promedian los valores semanales que entrega el servidor, en aritmética entera de décimas para reproducir
// exactamente round(avg(x), 1) de PostgreSQL (sin errores de coma flotante). Función pura: tests/estimaciones-pronostico.
// Definición completa, supuestos y límites: docs/ERP-ESTIMACIONES.md §1.
// ───────────────────────────────────────────────────────────────────────────

export function promedioPrecision(valores = []) {
  const decimas = valores
    .filter((v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)))
    .map((v) => Math.round(Number(v) * 10));
  if (!decimas.length) return null;
  const suma = decimas.reduce((a, x) => a + x, 0);
  // Redondeo a la mitad lejos de cero (como numeric): los valores son ≥ 0 porque la precisión se acota a 0.
  return Math.sign(suma) * Math.round(Math.abs(suma) / decimas.length) / 10;
}

// Sin valor, el motivo según el estado de la lectura de Inteligencia (lib/operacion.js): nunca se presenta como «sin
// historia» lo que es falta de permiso o una lectura fallida.
const SIN_VALOR = {
  ok: { sub: 'Sin historia', hint: 'Sin semanas cerradas con pronóstico registrado antes de empezar (Inteligencia → Operacional)' },
  sin_permiso: { sub: 'Sin permiso', hint: 'Requiere permiso de lectura de Inteligencia de Negocios' },
  no_disponible: { sub: 'No disponible', hint: 'Inteligencia no respondió; se vuelve a consultar al actualizar' },
};

// Indicador para el modelo de flujo. `semanas`: [{semana, accuracy}] con las semanas cerradas que tienen precisión;
// `estado`: 'ok', 'sin_permiso' o 'no_disponible'. Sin semanas el valor es null («—») y `sub`/`hint` dicen por qué.
export function kpiPrecisionPronostico(semanas = [], estado = 'ok') {
  const valor = estado === 'ok' ? promedioPrecision(semanas.map((s) => s.accuracy)) : null;
  const n = estado === 'ok' ? semanas.filter((s) => s.accuracy !== null && s.accuracy !== undefined).length : 0;
  const sinValor = SIN_VALOR[estado] ?? SIN_VALOR.no_disponible;
  return {
    value: valor,
    display: valor == null ? '—' : `${valor}%`,
    semanas: n,
    estado,
    sub: valor == null ? sinValor.sub : `${n} semana(s) cerrada(s)`,
    hint: valor == null
      ? sinValor.hint
      : `Promedio de ${n} semana(s) cerrada(s) con pronóstico registrado antes de empezar: (1 − |real − pronóstico| ÷ pronóstico) × 100, mínimo 0; semanas con pronóstico 0 excluidas`,
  };
}
