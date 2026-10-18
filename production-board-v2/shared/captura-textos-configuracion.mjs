// V-007 · 409 CONFIGURACION_PENDIENTE. [L] para el laboratorio, [C] para la clínica. CA-005 · R-05.
// V-060 (calendario laboral) y V-078 tienen su propio [L]; su [C] es el de V-007.
export const TEXTO_CONFIGURACION_PENDIENTE_C = 'El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.';
export const textoConfiguracionPendienteL = que => `Falta configurar ${que} en el laboratorio. Pida a quien administra la configuración que lo complete.`;
export const textoConfiguracionPendiente = ({ que, laboratorio = true }) =>
  laboratorio ? textoConfiguracionPendienteL(que) : TEXTO_CONFIGURACION_PENDIENTE_C;

// {qué} legible de cada ámbito de configuración que usa la captura.
export const QUE_AMBITO_CAPTURA = Object.freeze({
  'laboratorio.calendario': 'el calendario laboral',
  'ordenes.duplicados': 'la ventana de duplicados',
  'ordenes.repeticion': 'los tratos de repetición',
  'ordenes.presupuestos': 'la vigencia de los presupuestos',
  'comercial.precios': 'la política de precios',
  'comercial.descuento_dentista': 'el descuento del dentista',
  'archivos.politica': 'la política de archivos',
  'clientes.estados': 'los estados comerciales de los clientes',
  'finanzas.credito': 'la política de crédito',
});
export const queAmbitoCaptura = scope => QUE_AMBITO_CAPTURA[scope] ?? `el ámbito ${scope}`;

// Ámbitos que se avisan al abrir la captura (CA-005).
export const AMBITOS_AVISO_CAPTURA = Object.freeze(['laboratorio.calendario', 'ordenes.duplicados', 'ordenes.repeticion']);
export const textoAvisoConfiguracionCaptura = faltan => `Antes de empezar: falta configurar ${faltan.map(queAmbitoCaptura).join(', ')}. Pida a quien administra la configuración que lo complete; sin eso, la captura no puede ${faltan.map(s => ({ 'laboratorio.calendario': 'proponer fechas', 'ordenes.duplicados': 'revisar duplicados', 'ordenes.repeticion': 'crear repeticiones' })[s]).filter(Boolean).join(', ')}.`;

// V-304 · 409 CONFIGURACION_PENDIENTE: políticas del portal de la clínica sin elegir (R-229). [L] nombra clínica y políticas; [C] es el de V-007.
export const POLITICAS_PORTAL_ETIQUETAS = Object.freeze({
  who_creates_orders: 'Quién pide',
  clinic_approves_orders: 'La clínica aprueba sus pedidos',
  budget_visibility: 'Quién ve los presupuestos',
});
export const politicasPortalPendientes = policy => {
  const p = policy ?? {};
  if (!p.capture_confirmed_at) return Object.values(POLITICAS_PORTAL_ETIQUETAS);
  const faltan = [];
  if (!['dentistas', 'solo_clinica', 'ambos'].includes(p.who_creates_orders)) faltan.push(POLITICAS_PORTAL_ETIQUETAS.who_creates_orders);
  if (typeof p.clinic_approves_orders !== 'boolean') faltan.push(POLITICAS_PORTAL_ETIQUETAS.clinic_approves_orders);
  if (!['todos', 'designada'].includes(p.budget_visibility)) faltan.push(POLITICAS_PORTAL_ETIQUETAS.budget_visibility);
  return faltan;
};
export const textoPoliticasPortalPendientesL = ({ clinica, politicas }) => `Falta elegir en el portal de ${clinica}: ${politicas.join(', ')}.`;
export const textoPoliticasPortalPendientes = ({ clinica, politicas, laboratorio = false }) =>
  laboratorio ? textoPoliticasPortalPendientesL({ clinica, politicas }) : TEXTO_CONFIGURACION_PENDIENTE_C;
