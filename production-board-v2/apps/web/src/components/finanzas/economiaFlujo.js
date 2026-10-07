// Economía de flujo (Finanzas): margen estimado de una UP en proceso. Función pura, sin dependencias de la interfaz, para
// probarla sin navegador (tests/economia-flujo.test.mjs).
//  · ingreso: importe congelado de su trabajo (u.monto);
//  · material y mano de obra: reales a la fecha si la UP ya los tiene (`real`, de GET /finanzas/rentabilidad/unidades); si no,
//    estimados con finanzas.estimaciones_flujo (sin estimaciones, null);
//  · retrabajo: retrabajos registrados × costo de retrabajo de referencia (produccion.costos);
//  · retraso: solo una UP con atraso real (holgura negativa) suma días de atraso × costo de demora por UP y día. Una UP «en
//    riesgo» no suma: el costo esperado de su retraso no está configurado. DEF-05 retiró el «medio día» supuesto del costo de
//    demora del tablero y aquí seguía (H-72, auditoría del 2026-10-06): nunca un supuesto.
// Sin costos de referencia o sin estimaciones, el valor es null («—») y no hay margen.
export function filaEconomia(u, { estimaciones = null, costos = null, real = null } = {}) {
  const ingreso = u.monto;
  const linea = u.line || 'otros';
  const pct = estimaciones ? (estimaciones.material_pct_por_linea[linea] ?? estimaciones.material_pct_por_linea.otros) : null;
  const materialReal = Boolean(real?.material_completo && real.material !== null);
  const manoReal = Boolean(real?.mano_obra_completa && real.mano_obra !== null);
  const material = materialReal ? Number(real.material) : ingreso != null && pct != null ? Math.round((ingreso * pct) / 100) : null;
  const mano = manoReal ? Number(real.mano_obra) : estimaciones ? Math.round(u.capacidadConsumidaMin * estimaciones.mano_obra_por_minuto) : null;
  const retrabajo = costos ? u.retrabajos * costos.costoRetrabajoPU : null;
  const demora = !costos ? null : u.bufferH != null && u.bufferH < 0 ? Math.round((Math.abs(u.bufferH) / 24) * costos.costoDemoraPorPUDia) : 0;
  const completo = [ingreso, material, mano, retrabajo, demora].every((x) => x !== null && x !== undefined);
  const margen = completo ? ingreso - material - mano - retrabajo - demora : null;
  const margenPct = completo && ingreso ? Math.round((margen / ingreso) * 100) : null;
  return { u, ingreso, material, mano, retrabajo, demora, margen, margenPct, materialReal, manoReal };
}
