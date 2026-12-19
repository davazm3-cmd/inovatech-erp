// Catálogos de PRESENTACIÓN del módulo Dentistas (etiquetas y tonos). Los valores válidos los fija el servidor (CHECK de
// 021 y validación del API); aquí no hay datos de negocio ni registros: solo cómo se muestra cada clave.

export const TONE_BADGE = {
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
  sky: 'border-sky-200 bg-sky-50 text-sky-700',
};

export const TONE_DOT = {
  blue: 'bg-blue-500', teal: 'bg-teal-500', amber: 'bg-amber-500', orange: 'bg-orange-500', red: 'bg-red-500',
  emerald: 'bg-emerald-500', slate: 'bg-slate-500', violet: 'bg-violet-500', sky: 'bg-sky-500',
};

// Estado de la relación comercial (customer_profiles.status).
export const CLINICA_ESTADO = {
  activo: { label: 'Activo', tone: 'emerald' },
  inactivo: { label: 'Baja', tone: 'slate' },
  prospecto: { label: 'Prospecto', tone: 'blue' },
  suspendido: { label: 'Suspendido', tone: 'red' },
};
export const CLINICA_ESTADO_ORDER = ['activo', 'prospecto', 'inactivo', 'suspendido'];

// Segmento (clasificación manual) del doctor. Los criterios de cada segmento no están definidos por el negocio.
export const DOCTOR_SEGMENTO = {
  a: { label: 'Segmento A', tone: 'emerald' },
  b: { label: 'Segmento B', tone: 'blue' },
  c: { label: 'Segmento C', tone: 'amber' },
  riesgo: { label: 'En riesgo', tone: 'orange' },
  nuevo: { label: 'Nuevo', tone: 'teal' },
};
export const SEGMENTO_ORDER = ['a', 'b', 'c', 'riesgo', 'nuevo'];

export const CANALES = {
  whatsapp: { label: 'WhatsApp', tone: 'emerald' },
  telefono: { label: 'Teléfono', tone: 'blue' },
  email: { label: 'Correo', tone: 'violet' },
  app: { label: 'App del laboratorio', tone: 'teal' },
};
export const CANAL_ORDER = ['whatsapp', 'telefono', 'email', 'app'];

export const ESPECIALIDADES = {
  prostodoncia: 'Prostodoncia fija',
  removible: 'Prótesis removible',
  implantologia: 'Implantología',
  ortodoncia: 'Ortodoncia',
  endodoncia: 'Endodoncia',
  general: 'Odontología general',
};
export const ESPECIALIDAD_ORDER = ['prostodoncia', 'removible', 'implantologia', 'ortodoncia', 'endodoncia', 'general'];

// Estado general DERIVADO de la orden (mismo criterio que el tablero de Órdenes).
export const ESTADO_GENERAL = {
  'en-revision': { label: 'En revisión', cls: 'border-[#a8dcff] bg-[#f0faff] text-[#17426c]' },
  aprobada: { label: 'Aprobada', cls: 'border-[#7bb5ff] bg-[#c3dbff] text-[#17488a]' },
  'en-proceso': { label: 'En proceso', cls: 'border-[#ffe17a] bg-[#fffbe0] text-[#786000]' },
  terminada: { label: 'Terminada', cls: 'border-[#9eeec0] bg-[#f2fff7] text-[#187044]' },
  entregada: { label: 'Entregada', cls: 'border-[#50dda0] bg-[#c1f5da] text-[#12663d]' },
  cancelada: { label: 'Cancelada', cls: 'border-slate-300 bg-slate-100 text-slate-600' },
};
// Sin «cancelada»: el historial y las estadísticas de Dentistas no incluyen órdenes canceladas (CA-002); lo cancelado se informa aparte.
export const ESTADO_GENERAL_ORDER = ['en-revision', 'aprobada', 'en-proceso', 'terminada', 'entregada'];

// Estado que vería la clínica (vista previa del portal). D2 (a), 2026-10-04: Coordinación puede cancelar una orden.
// AUD-106 (David, 2026-10-08; R-188): «Devuelta» y «Aceptada» (aprobada, sin producción) separadas de «Por aceptar».
// R-10/CA-010 (David, 2026-10-15): la clínica ve el estado «Por aceptar», no «En revisión»; el código sigue siendo en_revision.
export const PORTAL_ORDEN_ESTADO = {
  en_revision: { label: 'Por aceptar', tone: 'blue' },
  devuelta: { label: 'Devuelta', tone: 'orange' },
  aceptada: { label: 'Aceptada', tone: 'violet' },
  en_produccion: { label: 'En producción', tone: 'amber' },
  terminada: { label: 'Terminada', tone: 'teal' },
  entregada: { label: 'Entregada', tone: 'emerald' },
  cancelada: { label: 'Cancelada', tone: 'slate' },
};
export const PORTAL_ORDEN_ESTADO_ORDER = ['en_revision', 'devuelta', 'aceptada', 'en_produccion', 'terminada', 'entregada', 'cancelada'];

// Categorías del catálogo técnico (catalog_items.category).
export const CATEGORIA_TRABAJO = {
  fija: { label: 'Fija', tone: 'blue' },
  removible: { label: 'Removible', tone: 'violet' },
  implante: { label: 'Implantología', tone: 'teal' },
  barras: { label: 'Barras', tone: 'amber' },
  modelos: { label: 'Modelos', tone: 'slate' },
};
export const categoriaTrabajo = (k) => CATEGORIA_TRABAJO[k] || { label: k || 'Sin categoría', tone: 'slate' };

export const QUIEN_CREA_ORDENES = {
  dentistas: 'Los dentistas crean órdenes directamente',
  solo_clinica: 'Solo la clínica crea órdenes',
  ambos: 'Dentistas y clínica pueden crear órdenes',
};
export const QUIEN_APRUEBA = {
  clinica: 'La clínica aprueba órdenes/cargos',
  laboratorio: 'El laboratorio aprueba órdenes/cargos',
  ambos: 'Aprobación conjunta (clínica + laboratorio)',
};

export const VIS_OPCIONES = [
  { key: 'ordenes', label: 'Órdenes en curso de sus dentistas', desc: 'La clínica ve las órdenes en curso de los dentistas que trabajan para ella.' },
  { key: 'estado_cuenta', label: 'Estado de cuenta (saldo con laboratorio)', desc: 'Cargos autorizados y saldo hacia la clínica. No incluye finanzas internas del laboratorio.' },
  { key: 'historial', label: 'Historial de trabajos', desc: 'Trabajos ya entregados a la clínica.' },
  { key: 'tipos_trabajo', label: 'Tipos de trabajo solicitados', desc: 'Distribución por categoría del catálogo (fija, removible, implantología…).' },
  { key: 'alertas', label: 'Alertas operativas', desc: 'Correcciones solicitadas, trabajos listos o entregados y saldo pendiente.' },
];

// Estado de cobro DERIVADO por el servidor (saldo y vencimiento a la fecha del laboratorio).
export const ESTADO_COBRO = {
  'sin-cargos': { label: 'Sin cargos', tone: 'slate' },
  'al-corriente': { label: 'Al corriente', tone: 'emerald' },
  pendiente: { label: 'Pendiente', tone: 'amber' },
  vencido: { label: 'Vencido', tone: 'orange' },
};

// AUD-73 (David, 2026-10-08): el saldo de una orden cancelada antes de producción que cobranza aún no decide no es vencido. Dentistas
// lo muestra aparte con el nombre de Finanzas; en el portal, la clínica lo ve dentro de su saldo como «en revisión».
export const POR_DECIDIR = 'Orden cancelada · por decidir';

export const TIPO_CLIENTE = { clinic: 'Clínica', independent_dentist: 'Doctor independiente', laboratorio: 'Laboratorio' };
// El técnico con laboratorio propio es un dentista más (David, 2026-11-27; migración 232): no hay tipo aparte.

export const NOTA_GOBIERNO = 'Dentistas gobierna identidad comercial, relación, preferencias e historial visible. Finanzas gobierna saldos, pagos, crédito y estados de cuenta; Órdenes gobierna la creación y detalle operativo; Producción gobierna el avance productivo. Los importes son de lectura y solo se muestran con permiso de economía.';

// Evento que emite el módulo tras un cambio confirmado por el servidor (alta, edición, notas…): el Resumen vuelve a leer.
export const EVENTO_CAMBIO = 'dentistas:cambio';
