// Textos del 10 % por pago anticipado (C2, C10, COB-04 (b); decisiones de David del 2026-11-10). Los usan la API y la pantalla.
// «10.0000» (numeric de la base) se lee «10».
export const ETIQUETA_PAGO_ANTICIPADO = pct => `${Number(pct)} % por pago anticipado`;
export const MOTIVOS_PAGO_ANTICIPADO = Object.freeze({
  SIN_PORCENTAJE: () => 'El porcentaje del pago anticipado no está configurado (Configuración › Precios › Pago anticipado): no se aplica ningún descuento.',
  SIN_COTIZACION: () => 'La orden aún no tiene una cotización completa: el descuento se calcula sobre su total.',
  ORDEN_CERRADA: () => 'La orden está cancelada o entregada.',
  EN_PRODUCCION: ({pct}) => `La orden ya pasó a producción: el ${pct} % solo aplica si se paga completa antes de producción.`,
  ADEUDO: ({pct, saldo}) => `El cliente tiene saldo pendiente de $${saldo}: el ${pct} % solo aplica si no debe nada.`,
  ANTICIPO_RECHAZADO: ({pct}) => `Caja rechazó el anticipo: el pago se reversó y la orden ya no lleva el ${pct} %.`,
});
export const textoMotivoPagoAnticipado = (codigo, datos = {}) => MOTIVOS_PAGO_ANTICIPADO[codigo]?.(datos) ?? codigo;
export const textoAnticipoNoCubre = ({total}) => `El anticipo debe cubrir la orden completa ya con el descuento: $${total}.`;
export const textoAnticipoExistente = () => 'La orden ya tiene un anticipo registrado.';
export const textoCotizacionCambio = () => 'La cotización cambió: vuelve a leer el total antes de registrar el anticipo.';
export const textoAnticipoDeOrden = ({folio, orden}) => `El pago ${folio} es el anticipo de la orden ${orden}: se aplica solo a esa orden cuando pase a producción.`;
export const textoAnticipoYaRevisado = () => 'Caja ya revisó este anticipo.';
export const textoAnticipoPagoReversado = ({folio}) => `El pago ${folio} ya fue reversado en Finanzas: este anticipo no se puede validar.`;
export const textoMotivoRechazoPorReverso = motivo => `Pago reversado en Finanzas: ${motivo}`.slice(0, 500);
export const textoAnticipoEfectivoConciliado = ({folio}) => `El pago concilia el efectivo ${folio} de Caja: primero reabre la conciliación y después rechace el anticipo.`;
export const textoCargoConservaDescuento = ({pct, motivo}) =>
  `El cargo de la orden conserva el ${Number(pct)} % por pago anticipado; Dirección decide si corresponde un ajuste. Motivo: ${motivo}`.slice(0, 200);
