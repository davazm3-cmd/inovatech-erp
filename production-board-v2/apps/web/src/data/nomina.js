// ───────────────────────────────────────────────────────────────────────────
// DATOS MOCK — Nómina productiva / Pagos por destajo (LABDEN)
//
// Modelo de propiedad dividida en tres módulos:
//  - PRODUCCIÓN  genera la EVIDENCIA: quién participó, en qué orden/partida/
//    estación, unidades, tiempo de trabajo (no de espera) y completitud.
//  - CONFIGURACIÓN / RH define la REGLA: tarifas, bonos, penalizaciones y
//    porcentajes de colaborador por estación, tipo de trabajo y rol.
//  - FINANZAS    gestiona el PAGO: cortes por periodo, revisión, aprobación,
//    ajustes, pagos pendientes, pagos realizados e historial.
//
// ESTADO (perfil erp): estos datos son de EJEMPLO para las vistas que aún no se
// conectan al API (Configuración → Nómina por destajo, lib/flow.js, resumen de
// Finanzas). Producción → Destajo y Finanzas → Nómina productiva leen el servidor
// (/api/v1/destajo/*, /api/v1/nomina/*); de aquí solo toman etiquetas y tonos.
//
// Reglas clave respetadas en los datos:
//  · No se mezcla productividad (evidencia) con pago aprobado.
//  · Un registro sin evidencia o con completitud pendiente NO genera pago.
//  · El tiempo de espera nunca se registra como trabajo pagable.
//  · No hay backend, DB, endpoints ni reglas fiscales; todo es EJEMPLO.
// ───────────────────────────────────────────────────────────────────────────

export const CURRENCY = 'MXN';
export const LOCALE = 'es-MX';

// ── Empleados que participan en destajo (técnicos / operarios) ──────────────
// Distintos de los "usuarios" del panel: son las personas que ejecutan el
// trabajo en las estaciones y a quienes se les calcula el pago por destajo.
export const EMPLEADOS_DESTAJO = [
  { id: 'EMP-01', nombre: 'Luis Méndez', rol: 'Técnico dental', especialidades: ['fija'], estado: 'activo' },
  { id: 'EMP-02', nombre: 'Pedra Salas', rol: 'Técnico implantólogo', especialidades: ['implantologia'], estado: 'activo' },
  { id: 'EMP-03', nombre: 'Marta Quispe', rol: 'Técnica removible', especialidades: ['removible'], estado: 'activo' },
  { id: 'EMP-04', nombre: 'Jorge Rivas', rol: 'Diseñador CAD', especialidades: ['fija', 'implantologia'], estado: 'activo' },
  { id: 'EMP-05', nombre: 'Sofía Núñez', rol: 'Técnica de producción', especialidades: ['fija', 'removible'], estado: 'activo' },
  { id: 'EMP-06', nombre: 'Diego Salazar', rol: 'Técnico de acabado', especialidades: ['fija', 'removible', 'implantologia'], estado: 'activo' },
  { id: 'EMP-07', nombre: 'Rosa Lima', rol: 'Técnica de escaneo', especialidades: ['fija', 'removible', 'implantologia'], estado: 'suspendido' },
];

export const empleadoPorId = (id) => EMPLEADOS_DESTAJO.find((e) => e.id === id) || null;
export const nombreEmpleado = (id) => empleadoPorId(id)?.nombre || 'Sin asignar';

// ── Reglas de RH: tarifas por destajo ───────────────────────────────────────
// Tarifa base por unidad (pieza) según estación × tipo de trabajo × rol.
// `responsable` = quien responde por la estación; `colaborador` = quien apoya.
// Valores en pesos MXN · EJEMPLO.
export const TARIFAS_DESTAJO = [
  { id: 'TF-01', estacion: 'escaneo', tipo: 'fija', responsable: 22, colaborador: 9 },
  { id: 'TF-02', estacion: 'escaneo', tipo: 'removible', responsable: 26, colaborador: 10 },
  { id: 'TF-03', estacion: 'escaneo', tipo: 'implantologia', responsable: 30, colaborador: 12 },
  { id: 'TF-04', estacion: 'recepcion', tipo: 'fija', responsable: 18, colaborador: 7 },
  { id: 'TF-05', estacion: 'recepcion', tipo: 'removible', responsable: 20, colaborador: 8 },
  { id: 'TF-06', estacion: 'recepcion', tipo: 'implantologia', responsable: 24, colaborador: 10 },
  { id: 'TF-07', estacion: 'diseno', tipo: 'fija', responsable: 45, colaborador: 18 },
  { id: 'TF-08', estacion: 'diseno', tipo: 'removible', responsable: 50, colaborador: 20 },
  { id: 'TF-09', estacion: 'diseno', tipo: 'implantologia', responsable: 60, colaborador: 24 },
  { id: 'TF-10', estacion: 'produccion', tipo: 'fija', responsable: 28, colaborador: 11 },
  { id: 'TF-11', estacion: 'produccion', tipo: 'removible', responsable: 32, colaborador: 13 },
  { id: 'TF-12', estacion: 'produccion', tipo: 'implantologia', responsable: 36, colaborador: 14 },
  { id: 'TF-13', estacion: 'acabado', tipo: 'fija', responsable: 15, colaborador: 6 },
  { id: 'TF-14', estacion: 'acabado', tipo: 'removible', responsable: 15, colaborador: 6 },
  { id: 'TF-15', estacion: 'acabado', tipo: 'implantologia', responsable: 18, colaborador: 7 },
  { id: 'TF-16', estacion: 'calidad', tipo: 'fija', responsable: 20, colaborador: 8 },
  { id: 'TF-17', estacion: 'calidad', tipo: 'removible', responsable: 22, colaborador: 9 },
  { id: 'TF-18', estacion: 'calidad', tipo: 'implantologia', responsable: 26, colaborador: 10 },
  { id: 'TF-19', estacion: 'entrega', tipo: 'fija', responsable: 12, colaborador: 5 },
  { id: 'TF-20', estacion: 'entrega', tipo: 'removible', responsable: 12, colaborador: 5 },
  { id: 'TF-21', estacion: 'entrega', tipo: 'implantologia', responsable: 14, colaborador: 6 },
];

// Índice de tarifa por estación + tipo + rol para lookup O(1).
export const tarifaBase = (estacion, tipo, rol) => {
  const t = TARIFAS_DESTAJO.find((x) => x.estacion === estacion && x.tipo === tipo);
  return t ? t[rol] : 0;
};

// ── Reglas de ajuste: complejidad, bonos y penalizaciones ───────────────────
// Multiplicadores y montos que RH configura y Finanzas respeta al aprobar.
export const COMPLEJIDAD = [
  { id: 'simple', label: 'Simple', multiplicador: 1.0 },
  { id: 'media', label: 'Media', multiplicador: 1.15 },
  { id: 'alta', label: 'Alta', multiplicador: 1.3 },
];

export const complejidadPorId = (id) => COMPLEJIDAD.find((c) => c.id === id) || COMPLEJIDAD[0];

// Bonos y penalizaciones globales (configurables por RH).
export const REGLAS_AJUSTE = [
  { id: 'bono-urgente', tipo: 'bono', label: 'Bono por prioridad urgente', valor: 10, unidad: 'porcentaje', microcopy: 'Suma al pago de la estación cuando la orden es urgente.' },
  { id: 'bono-alta', tipo: 'bono', label: 'Bono por prioridad alta', valor: 5, unidad: 'porcentaje', microcopy: 'Suma al pago de la estación cuando la orden es prioridad alta.' },
  { id: 'bono-calidad', tipo: 'bono', label: 'Bono por liberación sin observaciones', valor: 8, unidad: 'porcentaje', microcopy: 'Suma al responsable cuando Calidad libera sin observaciones.' },
  { id: 'penalizacion-retrabajo', tipo: 'penalizacion', label: 'Penalización por retrabajo imputable', valor: 15, unidad: 'porcentaje', microcopy: 'Descuenta del pago cuando el retrabajo es imputable al responsable.' },
  { id: 'penalizacion-nc', tipo: 'penalizacion', label: 'Penalización por no conformidad mayor', valor: 10, unidad: 'porcentaje', microcopy: 'Descuenta del pago cuando se registra una NC mayor imputable.' },
  { id: 'ajuste-colaborador', tipo: 'regla', label: 'Porcentaje default para colaborador', valor: 30, unidad: 'porcentaje', microcopy: 'Porcentaje del pago de la estación que recibe un colaborador si no se indica otro.' },
];

export const reglaPorId = (id) => REGLAS_AJUSTE.find((r) => r.id === id);
export const valorRegla = (id) => reglaPorId(id)?.valor ?? 0;

// ── Reglas por empleado / rol ───────────────────────────────────────────────
// Asignaciones de RH: qué empleado puede ser responsable en qué estación y
// su nivel de complejidad habitual. No es un permiso de acceso al panel.
export const REGLAS_EMPLEADO = [
  { id: 'RE-01', empleadoId: 'EMP-01', rolDestajo: 'responsable', estaciones: ['diseno', 'produccion', 'acabado'], complejidadBase: 'media' },
  { id: 'RE-02', empleadoId: 'EMP-02', rolDestajo: 'responsable', estaciones: ['diseno', 'fresado', 'atornillado', 'calidad'], complejidadBase: 'alta' },
  { id: 'RE-03', empleadoId: 'EMP-03', rolDestajo: 'responsable', estaciones: ['produccion', 'acabado', 'calidad'], complejidadBase: 'media' },
  { id: 'RE-04', empleadoId: 'EMP-04', rolDestajo: 'responsable', estaciones: ['diseno'], complejidadBase: 'alta' },
  { id: 'RE-05', empleadoId: 'EMP-05', rolDestajo: 'responsable', estaciones: ['produccion'], complejidadBase: 'simple' },
  { id: 'RE-06', empleadoId: 'EMP-06', rolDestajo: 'colaborador', estaciones: ['acabado', 'entrega', 'calidad'], complejidadBase: 'simple' },
  { id: 'RE-07', empleadoId: 'EMP-07', rolDestajo: 'responsable', estaciones: ['escaneo'], complejidadBase: 'simple' },
];

// ── EVIDENCIA de Producción: participantes por orden / partida / estación ──
// PRODUCCIÓN es dueño de estos registros. Cada registro es el HECHO operativo:
// quién participó, en qué estación, cuántas unidades, cuánto tiempo de TRABAJO
// (no de espera) y si el trabajo está completo y con evidencia.
//
// `evidencia = false` o `completitud = 'pendiente'` → NO se calcula pago.
// `tiempoMin` es tiempo de trabajo efectivo; el tiempo de espera no se registra.
export const PARTICIPANTES_ORDEN = [
  // OT-2441 · Corona de zirconio · Fija (prioridad normal)
  { id: 'PAR-001', ordenCode: 'OT-2441', partidaId: 'P-2441-01', estacion: 'escaneo', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-07', colaboradores: [], unidades: 1, tiempoMin: 20, completitud: 'completa', evidencia: true, fecha: '2026-09-07' },
  { id: 'PAR-002', ordenCode: 'OT-2441', partidaId: 'P-2441-01', estacion: 'diseno', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-04', colaboradores: [{ empleadoId: 'EMP-01', porcentaje: 30 }], unidades: 1, tiempoMin: 55, completitud: 'completa', evidencia: true, fecha: '2026-09-08', complejidad: 'media' },
  { id: 'PAR-003', ordenCode: 'OT-2441', partidaId: 'P-2441-01', estacion: 'produccion', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-05', colaboradores: [], unidades: 1, tiempoMin: 40, completitud: 'completa', evidencia: true, fecha: '2026-09-08' },
  { id: 'PAR-004', ordenCode: 'OT-2441', partidaId: 'P-2441-01', estacion: 'acabado', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-01', colaboradores: [], unidades: 1, tiempoMin: 15, completitud: 'completa', evidencia: true, fecha: '2026-09-09' },

  // OT-2444 · Barra de fijación · Implantología (prioridad alta)
  { id: 'PAR-005', ordenCode: 'OT-2444', partidaId: 'P-2444-01', estacion: 'escaneo', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-07', colaboradores: [], unidades: 1, tiempoMin: 30, completitud: 'completa', evidencia: true, fecha: '2026-09-06' },
  { id: 'PAR-006', ordenCode: 'OT-2444', partidaId: 'P-2444-01', estacion: 'diseno', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-02', colaboradores: [{ empleadoId: 'EMP-04', porcentaje: 35 }], unidades: 1, tiempoMin: 90, completitud: 'completa', evidencia: true, fecha: '2026-09-07', complejidad: 'alta' },
  { id: 'PAR-007', ordenCode: 'OT-2444', partidaId: 'P-2444-01', estacion: 'produccion', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-05', colaboradores: [], unidades: 1, tiempoMin: 50, completitud: 'completa', evidencia: true, fecha: '2026-09-07' },
  { id: 'PAR-008', ordenCode: 'OT-2444', partidaId: 'P-2444-01', estacion: 'acabado', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-02', colaboradores: [], unidades: 1, tiempoMin: 20, completitud: 'completa', evidencia: true, fecha: '2026-09-09' },
  // Partida 2 sin evidencia → NO genera pago
  { id: 'PAR-009', ordenCode: 'OT-2444', partidaId: 'P-2444-02', estacion: 'diseno', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-04', colaboradores: [], unidades: 1, tiempoMin: 0, completitud: 'pendiente', evidencia: false, fecha: '2026-09-09' },

  // OT-2446 · Prótesis total inferior · Removible (prioridad alta)
  { id: 'PAR-010', ordenCode: 'OT-2446', partidaId: 'P-2446-01', estacion: 'escaneo', tipo: 'removible', prioridad: 'alta', responsableId: 'EMP-07', colaboradores: [], unidades: 1, tiempoMin: 25, completitud: 'completa', evidencia: true, fecha: '2026-09-05' },
  { id: 'PAR-011', ordenCode: 'OT-2446', partidaId: 'P-2446-01', estacion: 'diseno', tipo: 'removible', prioridad: 'alta', responsableId: 'EMP-03', colaboradores: [{ empleadoId: 'EMP-06', porcentaje: 25 }], unidades: 1, tiempoMin: 70, completitud: 'completa', evidencia: true, fecha: '2026-09-06', complejidad: 'media' },
  { id: 'PAR-012', ordenCode: 'OT-2446', partidaId: 'P-2446-01', estacion: 'produccion', tipo: 'removible', prioridad: 'alta', responsableId: 'EMP-05', colaboradores: [], unidades: 1, tiempoMin: 60, completitud: 'completa', evidencia: true, fecha: '2026-09-06' },
  { id: 'PAR-013', ordenCode: 'OT-2446', partidaId: 'P-2446-01', estacion: 'acabado', tipo: 'removible', prioridad: 'alta', responsableId: 'EMP-03', colaboradores: [], unidades: 1, tiempoMin: 18, completitud: 'completa', evidencia: true, fecha: '2026-09-09' },

  // OT-2448 · Puente metal-cerámica · Fija (prioridad normal)
  { id: 'PAR-014', ordenCode: 'OT-2448', partidaId: 'P-2448-01', estacion: 'escaneo', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-07', colaboradores: [], unidades: 2, tiempoMin: 35, completitud: 'completa', evidencia: true, fecha: '2026-09-06' },
  { id: 'PAR-015', ordenCode: 'OT-2448', partidaId: 'P-2448-01', estacion: 'diseno', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-01', colaboradores: [], unidades: 2, tiempoMin: 80, completitud: 'completa', evidencia: true, fecha: '2026-09-07', complejidad: 'media' },
  { id: 'PAR-016', ordenCode: 'OT-2448', partidaId: 'P-2448-01', estacion: 'produccion', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-05', colaboradores: [], unidades: 2, tiempoMin: 55, completitud: 'completa', evidencia: true, fecha: '2026-09-07' },
  { id: 'PAR-017', ordenCode: 'OT-2448', partidaId: 'P-2448-01', estacion: 'acabado', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-01', colaboradores: [], unidades: 2, tiempoMin: 20, completitud: 'completa', evidencia: true, fecha: '2026-09-09' },

  // OT-2432 · Carillas · Fija (liberada sin observaciones → bono calidad)
  { id: 'PAR-018', ordenCode: 'OT-2432', partidaId: 'P-2432-01', estacion: 'diseno', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-04', colaboradores: [], unidades: 2, tiempoMin: 120, completitud: 'completa', evidencia: true, fecha: '2026-09-04', complejidad: 'alta', bonoCalidad: true },
  { id: 'PAR-019', ordenCode: 'OT-2432', partidaId: 'P-2432-01', estacion: 'produccion', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-05', colaboradores: [], unidades: 2, tiempoMin: 60, completitud: 'completa', evidencia: true, fecha: '2026-09-04' },
  { id: 'PAR-020', ordenCode: 'OT-2432', partidaId: 'P-2432-01', estacion: 'calidad', tipo: 'fija', prioridad: 'normal', responsableId: 'EMP-06', colaboradores: [], unidades: 2, tiempoMin: 30, completitud: 'completa', evidencia: true, fecha: '2026-09-07', bonoCalidad: true },

  // OT-2438 · Prótesis parcial acrílica · Removible (rechazada → penalización NC)
  { id: 'PAR-021', ordenCode: 'OT-2438', partidaId: 'P-2438-01', estacion: 'produccion', tipo: 'removible', prioridad: 'normal', responsableId: 'EMP-03', colaboradores: [], unidades: 1, tiempoMin: 50, completitud: 'completa', evidencia: true, fecha: '2026-09-05', penalizacionNC: true },
  { id: 'PAR-022', ordenCode: 'OT-2438', partidaId: 'P-2438-01', estacion: 'acabado', tipo: 'removible', prioridad: 'normal', responsableId: 'EMP-06', colaboradores: [], unidades: 1, tiempoMin: 40, completitud: 'completa', evidencia: true, fecha: '2026-09-05' },

  // OT-2435 · Corona sobre implante · Implantología (retrabajo imputable)
  { id: 'PAR-023', ordenCode: 'OT-2435', partidaId: 'P-2435-01', estacion: 'diseno', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-02', colaboradores: [], unidades: 1, tiempoMin: 75, completitud: 'completa', evidencia: true, fecha: '2026-09-03', complejidad: 'alta', penalizacionRetrabajo: true },
  { id: 'PAR-024', ordenCode: 'OT-2435', partidaId: 'P-2435-01', estacion: 'calidad', tipo: 'implantologia', prioridad: 'alta', responsableId: 'EMP-06', colaboradores: [], unidades: 1, tiempoMin: 25, completitud: 'completa', evidencia: true, fecha: '2026-09-06' },

  // OT-2481 · Corona zirconio · Fija (urgente, en escaneo — trabajo en curso)
  { id: 'PAR-025', ordenCode: 'OT-2481', partidaId: 'P-2481-01', estacion: 'escaneo', tipo: 'fija', prioridad: 'urgente', responsableId: 'EMP-07', colaboradores: [], unidades: 1, tiempoMin: 18, completitud: 'completa', evidencia: true, fecha: '2026-09-15' },
];

// ── CORTES de nómina por empleado y periodo (FINANZAS) ──────────────────────
// Finanzas agrupa la evidencia de Producción en cortes por periodo, los revisa,
// aprueba y paga. El corte es PENDIENTE hasta que Finanzas lo aprueba.
// `estado`: pendiente | en-revision | aprobado | pagado
export const CORTES_NOMINA = [
  {
    id: 'CN-2026-09-1-EMP-01',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-01',
    estado: 'en-revision',
    trabajosIds: ['PAR-002', 'PAR-004', 'PAR-015', 'PAR-017'],
    estimado: 0, // se calcula en runtime
    ajustes: 0,
    total: 0,
    revisadoPor: null,
    aprobadoPor: null,
    fechaCorte: '2026-09-15',
  },
  {
    id: 'CN-2026-09-1-EMP-02',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-02',
    estado: 'pendiente',
    trabajosIds: ['PAR-006', 'PAR-008', 'PAR-023'],
    estimado: 0,
    ajustes: 0,
    total: 0,
    revisadoPor: null,
    aprobadoPor: null,
    fechaCorte: '2026-09-15',
  },
  {
    id: 'CN-2026-09-1-EMP-03',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-03',
    estado: 'pendiente',
    trabajosIds: ['PAR-011', 'PAR-013', 'PAR-021'],
    estimado: 0,
    ajustes: 0,
    total: 0,
    revisadoPor: null,
    aprobadoPor: null,
    fechaCorte: '2026-09-15',
  },
  {
    id: 'CN-2026-09-1-EMP-04',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-04',
    estado: 'aprobado',
    trabajosIds: ['PAR-002', 'PAR-018'],
    estimado: 0,
    ajustes: 0,
    total: 0,
    revisadoPor: 'Marta Ruiz',
    aprobadoPor: 'Marta Ruiz',
    fechaCorte: '2026-09-15',
  },
  {
    id: 'CN-2026-09-1-EMP-05',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-05',
    estado: 'pendiente',
    trabajosIds: ['PAR-003', 'PAR-007', 'PAR-012', 'PAR-016', 'PAR-019'],
    estimado: 0,
    ajustes: 0,
    total: 0,
    revisadoPor: null,
    aprobadoPor: null,
    fechaCorte: '2026-09-15',
  },
  {
    id: 'CN-2026-09-1-EMP-06',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-06',
    estado: 'aprobado',
    trabajosIds: ['PAR-020', 'PAR-022', 'PAR-024'],
    estimado: 0,
    ajustes: 0,
    total: 0,
    revisadoPor: 'Marta Ruiz',
    aprobadoPor: 'Marta Ruiz',
    fechaCorte: '2026-09-15',
  },
  {
    id: 'CN-2026-09-1-EMP-07',
    periodo: '2026-09-01_2026-09-15',
    periodoLabel: '1ª quincena · sep 2026',
    empleadoId: 'EMP-07',
    estado: 'pendiente',
    trabajosIds: ['PAR-001', 'PAR-005', 'PAR-010', 'PAR-014', 'PAR-025'],
    estimado: 0,
    ajustes: 0,
    total: 0,
    revisadoPor: null,
    aprobadoPor: null,
    fechaCorte: '2026-09-15',
  },
];

// ── PAGOS de nómina realizados (historial · FINANZAS) ───────────────────────
export const PAGOS_NOMINA = [
  { id: 'PN-1041', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-01', monto: 2180, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1042', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-02', monto: 3260, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1043', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-03', monto: 2410, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1044', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-04', monto: 2890, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1045', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-05', monto: 1980, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1046', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-06', monto: 1640, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1047', periodo: '2ª quincena · ago 2026', empleadoId: 'EMP-07', monto: 1450, fecha: '2026-09-01', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1034', periodo: '1ª quincena · ago 2026', empleadoId: 'EMP-01', monto: 2010, fecha: '2026-08-16', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1035', periodo: '1ª quincena · ago 2026', empleadoId: 'EMP-02', monto: 2980, fecha: '2026-08-16', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
  { id: 'PN-1036', periodo: '1ª quincena · ago 2026', empleadoId: 'EMP-03', monto: 2240, fecha: '2026-08-16', metodo: 'Transferencia', estado: 'pagado', aprobadoPor: 'Marta Ruiz' },
];

// ── Estados y tonos ─────────────────────────────────────────────────────────
export const ESTADO_CORTE = {
  pendiente: { label: 'Pendiente', tone: 'amber' },
  'en-revision': { label: 'En revisión', tone: 'blue' },
  aprobado: { label: 'Aprobado', tone: 'sky' },
  pagado: { label: 'Pagado', tone: 'emerald' },
};

export const COMPLETITUD_LABEL = {
  completa: { label: 'Completa', tone: 'emerald' },
  parcial: { label: 'Parcial', tone: 'amber' },
  pendiente: { label: 'Pendiente', tone: 'slate' },
};

export const ROL_DESTAJO = {
  responsable: { label: 'Responsable', tone: 'blue' },
  colaborador: { label: 'Colaborador', tone: 'violet' },
};

export const TONE_BADGE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  sky: 'border-sky-200 bg-sky-50 text-sky-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
};

export const TONE_DOT = {
  slate: 'bg-slate-400',
  blue: 'bg-blue-500',
  sky: 'bg-sky-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-red-500',
  violet: 'bg-violet-500',
  teal: 'bg-teal-500',
};

// Etiquetas de estaciones y tipos para mostrar en las vistas.
export const ESTACION_LABEL = {
  escaneo: 'Escaneo',
  recepcion: 'Recepción',
  diseno: 'Diseño',
  produccion: 'Producción',
  acabado: 'Acabado',
  calidad: 'Calidad',
  entrega: 'Entrega',
  fresado: 'Fresado',
  atornillado: 'Atornillado',
  prueba: 'Prueba en boca',
};

export const TIPO_LABEL = {
  fija: 'Fija',
  removible: 'Removible',
  implantologia: 'Implantología',
};
