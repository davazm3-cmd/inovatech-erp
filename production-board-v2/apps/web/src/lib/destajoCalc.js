// ───────────────────────────────────────────────────────────────────────────
// CÁLCULO DE DESTAJO — funciones puras sobre datos mock (LABDEN)
//
// ESTADO (perfil erp): Producción → Destajo y Finanzas → Nómina productiva YA NO
// usan este archivo; el cálculo autoritativo vive en el servidor
// (apps/api/src/dominio/destajo.js: numeric de PostgreSQL, configuración
// versionada por fecha, sin recorte a cero, incidencia sin tarifa). Se conserva
// solo para los consumidores que aún leen datos de EJEMPLO (lib/flow.js,
// layout/summaries/FinanzasSummary.jsx) y para la prueba heredada de `esPagable`.
// No convertir estas fórmulas en reglas: usan flotantes y Math.max(0).
//
// Estas funciones calculan ESTIMACIONES de pago por destajo. La estimación es
// informativa: Producción la muestra como referencia, pero el pago solo existe
// cuando Finanzas aprueba el corte. No es contabilidad ni cálculo fiscal.
//
// Reglas:
//  · Un registro sin evidencia o con completitud pendiente → NO genera pago.
//  · El tiempo de espera nunca se cuenta como trabajo pagable.
//  · El responsable recibe la parte de la tarifa no asignada a colaboradores.
//  · Bonos y penalizaciones se aplican sobre el monto de la estación.
// ───────────────────────────────────────────────────────────────────────────

import {
  tarifaBase,
  complejidadPorId,
  valorRegla,
  PARTICIPANTES_ORDEN,
  CORTES_NOMINA,
  empleadoPorId,
} from '@/data/nomina';

// ¿Este registro de participación es pagable?
export const esPagable = (p) =>
  !!p.evidencia && p.completitud !== 'pendiente';

// Monto base de la estación = tarifa × unidades × multiplicador de complejidad.
const montoEstacion = (p, rol) => {
  const base = tarifaBase(p.estacion, p.tipo, rol);
  const mult = complejidadPorId(p.complejidad).multiplicador;
  return base * (p.unidades || 0) * mult;
};

// Bono / penalización sobre un monto.
const aplicarAjustes = (monto, p) => {
  let out = monto;
  if (p.prioridad === 'urgente') out += monto * (valorRegla('bono-urgente') / 100);
  else if (p.prioridad === 'alta') out += monto * (valorRegla('bono-alta') / 100);
  if (p.bonoCalidad) out += monto * (valorRegla('bono-calidad') / 100);
  if (p.penalizacionRetrabajo) out -= monto * (valorRegla('penalizacion-retrabajo') / 100);
  if (p.penalizacionNC) out -= monto * (valorRegla('penalizacion-nc') / 100);
  return Math.max(0, out);
};

// Reparte el monto de una estación entre responsable y colaboradores.
// Devuelve [{ empleadoId, rol, monto, concepto }].
export const repartirEstacion = (p) => {
  if (!esPagable(p)) return [];

  const totalEstacion = montoEstacion(p, 'responsable');
  const colabPctDefault = valorRegla('ajuste-colaborador') / 100;
  const colabs = (p.colaboradores || []).map((c) => ({
    ...c,
    porcentaje: c.porcentaje != null ? c.porcentaje / 100 : colabPctDefault,
  }));
  const pctColabs = colabs.reduce((a, c) => a + c.porcentaje, 0);
  const pctResponsable = Math.max(0, 1 - pctColabs);

  const lineas = [];

  // Responsable
  const montoResp = aplicarAjustes(totalEstacion * pctResponsable, p);
  if (montoResp > 0) {
    lineas.push({
      empleadoId: p.responsableId,
      rol: 'responsable',
      monto: montoResp,
      concepto: `${p.partidaId || p.ordenCode} · ${p.estacion} · responsable`,
      participanteId: p.id,
    });
  }

  // Colaboradores (la tarifa de colaborador ya es menor; aquí se usa el
  // porcentaje acordado sobre el monto responsable para reflejar el aporte).
  colabs.forEach((c) => {
    const montoColab = aplicarAjustes(totalEstacion * c.porcentaje, p);
    if (montoColab > 0) {
      lineas.push({
        empleadoId: c.empleadoId,
        rol: 'colaborador',
        monto: montoColab,
        concepto: `${p.partidaId || p.ordenCode} · ${p.estacion} · colaborador`,
        participanteId: p.id,
      });
    }
  });

  return lineas;
};

// Estimación total por orden: suma de todas las estaciones pagables.
export const estimadoOrden = (ordenCode, participantes = PARTICIPANTES_ORDEN) => {
  const regs = participantes.filter((p) => p.ordenCode === ordenCode);
  const lineas = regs.flatMap(repartirEstacion);
  const total = lineas.reduce((a, l) => a + l.monto, 0);
  const sinEvidencia = regs.filter((p) => !esPagable(p));
  return {
    ordenCode,
    estaciones: regs.length,
    pagables: regs.filter(esPagable).length,
    sinEvidencia,
    total,
    lineas,
  };
};

// Estimación por orden agrupada por empleado (para la vista de Producción).
export const estimadoOrdenPorEmpleado = (ordenCode, participantes = PARTICIPANTES_ORDEN) => {
  const { lineas } = estimadoOrden(ordenCode, participantes);
  const map = {};
  lineas.forEach((l) => {
    if (!map[l.empleadoId]) map[l.empleadoId] = { empleadoId: l.empleadoId, monto: 0, trabajos: 0 };
    map[l.empleadoId].monto += l.monto;
    map[l.empleadoId].trabajos += 1;
  });
  return Object.values(map).map((v) => ({
    ...v,
    nombre: empleadoPorId(v.empleadoId)?.nombre || 'Sin asignar',
  }));
};

// Detalle de un corte: lista de trabajos (registros de participación) que lo
// componen, con el monto que le toca al empleado del corte.
export const detalleCorte = (corte, participantes = PARTICIPANTES_ORDEN) => {
  const trabajos = (corte.trabajosIds || [])
    .map((id) => participantes.find((p) => p.id === id))
    .filter(Boolean);
  const lineas = trabajos.flatMap(repartirEstacion);
  // Solo las líneas del empleado del corte.
  const propias = lineas.filter((l) => l.empleadoId === corte.empleadoId);
  const estimado = propias.reduce((a, l) => a + l.monto, 0);
  const total = Math.max(0, estimado + (corte.ajustes || 0));
  return {
    ...corte,
    trabajos,
    lineas: propias,
    estimado,
    total,
    empleado: empleadoPorId(corte.empleadoId),
  };
};

// Resumen de nómina por periodo: agrega todos los cortes de un periodo.
export const resumenPeriodo = (periodo, cortes = CORTES_NOMINA, participantes = PARTICIPANTES_ORDEN) => {
  const delPeriodo = cortes.filter((c) => c.periodo === periodo);
  const detallados = delPeriodo.map((c) => detalleCorte(c, participantes));
  const estimado = detallados.reduce((a, c) => a + c.estimado, 0);
  const ajustes = detallados.reduce((a, c) => a + (c.ajustes || 0), 0);
  const total = detallados.reduce((a, c) => a + c.total, 0);
  const porEstado = detallados.reduce((acc, c) => {
    acc[c.estado] = (acc[c.estado] || 0) + 1;
    return acc;
  }, {});
  return {
    periodo,
    cortes: detallados,
    estimado,
    ajustes,
    total,
    porEstado,
    count: detallados.length,
  };
};

// Lista de periodos disponibles (únicos) con su resumen.
export const periodosDisponibles = (cortes = CORTES_NOMINA) => {
  const vistos = new Set();
  const out = [];
  cortes.forEach((c) => {
    if (!vistos.has(c.periodo)) {
      vistos.add(c.periodo);
      out.push({ periodo: c.periodo, label: c.periodoLabel });
    }
  });
  return out;
};

// Total estimado de todos los registros pagables (para el resumen de Producción).
export const estimadoTotalProduccion = (participantes = PARTICIPANTES_ORDEN) => {
  const lineas = participantes.flatMap(repartirEstacion);
  return lineas.reduce((a, l) => a + l.monto, 0);
};

// Cuenta registros sin evidencia (trabajo no pagable todavía).
export const registrosSinEvidencia = (participantes = PARTICIPANTES_ORDEN) =>
  participantes.filter((p) => !esPagable(p));
