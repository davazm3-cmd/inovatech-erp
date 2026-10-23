// Hoja de ruta, rama 1 (fix/ordenes-atrasadas, David 2026-10-20): marca de plazo en la lista y el detalle de Órdenes.
// Los días los calcula el servidor (dominio/ordenes-hechos.js). El umbral de «Por aceptar» es el ajuste `ordenes.alertas`;
// sin valor configurado solo se muestran los días, sin resaltar ninguna orden.

const dias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

// Respuesta 18 (David 2026-10-22): el servidor marca atraso_habiles cuando contó el atraso con el calendario laboral.
export const etiquetaDiasAtraso = (habiles) => (habiles ? 'Días hábiles de atraso' : 'Días de atraso');

export function marcaPlazo(order, umbralPorAceptar = null) {
  if (order?.diasAtraso != null) {
    return { tipo: 'atraso', dias: order.diasAtraso, texto: `${dias(order.diasAtraso)}${order.atrasoHabiles ? ' hábiles' : ''} de atraso`, alerta: true };
  }
  if (order?.diasPorAceptar != null) {
    const n = order.diasPorAceptar;
    return {
      tipo: 'por-aceptar',
      dias: n,
      texto: n === 0 ? 'Por aceptar desde hoy' : `${dias(n)} por aceptar`,
      alerta: umbralPorAceptar != null && n >= umbralPorAceptar,
    };
  }
  return null;
}
