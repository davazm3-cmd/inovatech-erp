// V-007 · 409 CONFIGURACION_PENDIENTE. [L] para el laboratorio, [C] para la clínica. CA-005 · R-05.
// V-060 (calendario laboral) y V-078 tienen su propio [L]; su [C] es el de V-007.
export const TEXTO_CONFIGURACION_PENDIENTE_C = 'El laboratorio aún no termina de configurar esta función. Comunícate con el laboratorio.';
export const textoConfiguracionPendienteL = que => `Falta configurar ${que} en el laboratorio. Pide a quien administra la configuración que lo complete.`;
export const textoConfiguracionPendiente = ({ que, laboratorio = true }) =>
  laboratorio ? textoConfiguracionPendienteL(que) : TEXTO_CONFIGURACION_PENDIENTE_C;

// {qué} legible de cada ámbito de configuración que usa la captura.
export const QUE_AMBITO_CAPTURA = Object.freeze({
  'laboratorio.calendario': 'el calendario laboral',
  'ordenes.duplicados': 'la ventana de duplicados',
  'ordenes.repeticion': 'los tratos de repetición',
  'ordenes.presupuestos': 'la vigencia de los presupuestos',
  'comercial.precios': 'la política de precios',
  'archivos.politica': 'la política de archivos',
  'clientes.estados': 'los estados comerciales de los clientes',
  'finanzas.credito': 'la política de crédito',
  'clientes.independientes': 'los doctores independientes',
});
export const queAmbitoCaptura = scope => QUE_AMBITO_CAPTURA[scope] ?? `el ámbito ${scope}`;

// Ámbitos que se avisan al abrir la captura (CA-005).
export const AMBITOS_AVISO_CAPTURA = Object.freeze(['laboratorio.calendario', 'ordenes.duplicados', 'ordenes.repeticion']);
// Aviso flotante de la captura (David, 2026-12-08): cada falta lleva su enlace a la sección de Configuración donde se
// completa, solo para quien puede guardarla (`escribir` coincide con el servidor: ajustes/captura.js y catálogos técnicos).
// Los demás ven el mismo aviso sin enlaces. Clínicas y dentistas no ven el aviso.
export const ENLACES_AVISO_CAPTURA = Object.freeze({
  'laboratorio.calendario': { pestana: 'captura-ordenes', seccion: 'laboratorio-calendario', escribir: ['configuracion.gestionar', 'produccion.configurar'] },
  'ordenes.duplicados': { pestana: 'captura-ordenes', seccion: 'ordenes-duplicados', escribir: ['configuracion.gestionar'] },
  'ordenes.repeticion': { pestana: 'captura-ordenes', seccion: 'ordenes-repeticion', escribir: ['configuracion.gestionar', 'finanzas.configurar'] },
  elementos_enviados: { pestana: 'catalogos', seccion: 'captura-elementos-enviados', escribir: ['catalogo.gestionar'] },
});
export const enlaceAvisoCaptura = clave => {
  const e = ENLACES_AVISO_CAPTURA[clave];
  return e ? `/?modulo=configuracion&pestana=${e.pestana}#config-${e.seccion}` : null;
};
// Faltas del aviso, una por renglón: qué falta, qué no puede hacer la captura y, si la sesión puede guardarlo, su enlace.
export const faltasAvisoCaptura = ({ ambitos = [], tiposSinElementos = [], puede = () => false }) => {
  const efecto = { 'laboratorio.calendario': 'proponer fechas', 'ordenes.duplicados': 'registrar ni enviar órdenes', 'ordenes.repeticion': 'crear repeticiones' };
  const fila = (clave, que, sin) => {
    const e = ENLACES_AVISO_CAPTURA[clave];
    return { clave, que, sin, enlace: e && e.escribir.some(puede) ? enlaceAvisoCaptura(clave) : null };
  };
  return [
    ...ambitos.map(s => fila(s, queAmbitoCaptura(s), efecto[s] ?? null)),
    ...(tiposSinElementos.length ? [fila('elementos_enviados', `la lista de lo que envía el dentista/clínica para ${tiposSinElementos.join(', ')}`, 'aceptar elementos enviados de esos tipos (solo cuenta un enlace o archivo de escaneo)')] : []),
  ];
};

// V-304 · 409 CONFIGURACION_PENDIENTE: políticas del portal de la clínica sin elegir (R-229). [L] nombra clínica y políticas; [C] es el de V-007.
export const POLITICAS_PORTAL_ETIQUETAS = Object.freeze({
  who_creates_orders: 'Quién pide',
});
export const politicasPortalPendientes = policy => {
  const p = policy ?? {};
  if (!p.capture_confirmed_at) return Object.values(POLITICAS_PORTAL_ETIQUETAS);
  const faltan = [];
  if (!['dentistas', 'solo_clinica', 'ambos'].includes(p.who_creates_orders)) faltan.push(POLITICAS_PORTAL_ETIQUETAS.who_creates_orders);
  return faltan;
};
export const textoPoliticasPortalPendientesL = ({ clinica, politicas }) => `Falta elegir en el portal de ${clinica}: ${politicas.join(', ')}.`;
export const textoPoliticasPortalPendientes = ({ clinica, politicas, laboratorio = false }) =>
  laboratorio ? textoPoliticasPortalPendientesL({ clinica, politicas }) : TEXTO_CONFIGURACION_PENDIENTE_C;
