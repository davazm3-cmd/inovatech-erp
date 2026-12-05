import {CAPTURA_EJEMPLOS} from './captura-configuracion-ejemplos.mjs';
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import { ambitos } from '../apps/api/src/ajustes/index.js';
import { KPIS, KPI_META, PERIODO_IDS, esEconomico } from '../apps/api/src/dominio/inteligencia-kpis.js';
import { CATALOGOS } from '../apps/api/src/modulos/configuracion.js';
import { reglasQueApaga } from '../apps/api/src/modulos/ajustes.js';
import { CUATRO_OJOS } from '../apps/api/src/ajustes/destajo.js';
import { CATALOGO_AVISOS } from '../apps/api/src/avisos-catalogo.js';

// Configuración: cada ámbito versionado REGISTRADO en el servidor (todos los archivos de apps/api/src/ajustes/) tiene su
// formulario en la interfaz y el formulario reconstruye EXACTAMENTE el payload que el esquema del servidor acepta (ida y
// vuelta sin pérdidas ni claves de más). Un formulario solo puede apuntar a un ámbito no registrado si su sección declara
// `pendienteIntegracion` y el archivo de ámbitos de ese módulo todavía no existe en este árbol: al integrarse, el ámbito
// queda cubierto por las mismas comprobaciones. Sin base de datos: los payloads son los valores SINTÉTICOS de las semillas.
const UUID_A = 'b1b1b1b1-0000-4000-8000-000000000001', UUID_B = 'b1b1b1b1-0000-4000-8000-000000000002';
const EJEMPLOS = {
  ...CAPTURA_EJEMPLOS,
  'laboratorio.general': { nombre: 'Mancilla InovvaTech · ensayo sintético', razon_social: null, rfc: null },
  'laboratorio.operacion': { moneda: 'MXN', dia_inicio_semana: 'lunes' },
  'ordenes.folio': { prefijo: 'OT-', relleno: 4 },
  'identidad.marca': { color_primario: '#1a73e8', color_secundario: '#0f4c81', fuente: 'inter' },
  'accesos.politica': { invitar_usuarios: true, verificacion_automatica: false },
  'clientes.matriz': { activar_matriz: true },
  'clientes.independientes': { permitir_independientes: true, portal_independientes: false },
  'clientes.estados': {
    prospecto: { descripcion: 'Sin órdenes aún', bloquea_aprobacion: false }, activo: { descripcion: 'Operación normal', bloquea_aprobacion: false },
    suspendido: { descripcion: 'Pausa temporal de servicio y facturación', bloquea_aprobacion: true }, inactivo: { descripcion: 'No recibe nuevas órdenes', bloquea_aprobacion: true },
  },
  'clientes.transiciones': {
    estados_iniciales: ['prospecto', 'activo'],
    transiciones: { prospecto: ['activo', 'inactivo'], activo: ['suspendido', 'inactivo'], suspendido: ['activo', 'inactivo'], inactivo: ['activo'] },
  },
  'comercial.precios': { redondeo: 'ninguno', mostrar_iva_incluido: false },
  'comercial.pago_anticipado': { pct: 10 },
  'finanzas.credito': { dias_credito_default: 30, avisar_tope_credito: true, bloquear_con_vencido: false },
  'finanzas.aging': { limites_dias: [30, 60, 90] },
  'finanzas.estimaciones_flujo': { material_pct_por_linea: { fija: 34, removible: 28, implanto: 40, otros: 32 }, mano_obra_por_minuto: 1.8 },
  'produccion.tablero': { avance_automatico_al_liberar: true, permitir_devolucion: true, mostrar_entregadas: false, medir_tiempo_estacion: true },
  'produccion.plazos': {
    dias_por_linea: { fija: 6, removible: 8, implanto: 9, otros: 7 }, factor_prioridad: { normal: 1, alta: 0.85 },
    umbral_riesgo_horas: 18, umbral_incumplimiento_horas: 6, jornada_horas: 8, dias_habiles_semana: 5,
  },
  'produccion.capacidad': { estaciones: {
    escaneo: { capacidad_dia: 16, minutos_estandar: 18, espera_base_horas: 1.2, personal: 1, turno: 'Matutino' },
    diseno: { capacidad_dia: 9, minutos_estandar: 25, espera_base_horas: 4.8, personal: 2, turno: 'Mixto' },
  } },
  'produccion.restricciones': { pesos: { utilizacion: 45, espera: 25, wip: 15, riesgo: 15 }, saturacion: { normal: 60, alta: 85, saturada: 100 }, meta_otd: 95 },
  'produccion.costos': { costo_demora_up_dia: 310, costo_hora_espera_wip: 42, margen_promedio_up: 540, costo_retrabajo_up: 420, costo_hora_restriccion: 1150.5 },
  'produccion.acciones_restriccion': { estaciones: {
    diseno: [
      { accion: 'Agregar diseñador temporal (turno vespertino) · ejemplo', tipo: 'elevar', esfuerzo: 'medio', impacto: '+6 UP/día (estimado)' },
      { accion: 'Priorizar unidades con riesgo de entrega antes que FIFO · ejemplo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null },
    ],
    acabado: [{ accion: 'Reasignar técnico de Escaneo en horas valle · ejemplo', tipo: 'subordinar', esfuerzo: 'bajo', impacto: null }],
  } },
  'calidad.no_conformidades': { exigir_causa: false, retrabajo_regresa_a_estacion: true, materiales_incompletos: 'advertir' },
  'archivos.politica': { limites_mib: { png: 10, jpg: 10, jpeg: 10, webp: 10, pdf: 10, stl: 60, ply: 60, dcm: 60 }, maximo_por_entidad: 20 },
  'notificaciones.canales': { panel: true, correo: false, push: false },
  'seguridad.privacidad': { retencion_anios: 3, anonimizar_pacientes: false, permitir_exportacion: true },
  'destajo.tarifas': { vigente_desde: '2026-07-01', tarifas: [
    { estacion: 'escaneo', linea: 'fija', nodo: null, tarifa: '22' },
    { estacion: 'diseno', linea: 'implanto', nodo: 'diseno-cad', tarifa: '60.50' },
  ] },
  'destajo.reglas_especialidad': {
    vigente_desde: '2026-07-01', complejidad_por_defecto: 'simple', multiplicadores: { simple: '1.00', media: '1.15', alta: '1.30' },
    por_linea: { implanto: { multiplicadores: { simple: '1.00', media: '1.20', alta: '1.40' } } },
  },
  'destajo.reglas_empleado': { aplicacion: 'advertir', reglas: [
    { staff_id: UUID_A, estaciones: ['diseno', 'produccion'], complejidad_base: 'media' },
    { staff_id: UUID_B, estaciones: [], complejidad_base: null },
  ] },
  'destajo.ajustes': { vigente_desde: '2026-07-01', reglas: [
    { codigo: 'retrabajo', etiqueta: 'Retrabajo imputable', descripcion: 'Descuenta del pago de la estación cuando la participación lleva la marca de retrabajo imputable.', tipo: 'penalizacion',
      condicion: 'marca_penalizacion_retrabajo', porcentaje: '10', activo: false },
    { codigo: 'repeticion', etiqueta: 'Repetición de estación (decisión pendiente)', descripcion: null, tipo: 'penalizacion', condicion: 'repeticion',
      porcentaje: '0', activo: false },
  ] },
  'destajo.reglas_estacion': { vigente_desde: '2026-07-01', evidencia: 'declarada', pagar_parcial: false, redondeo: 'entero', tiempo_como_trabajo: false },
  'nomina.politica': { separar_calculo_y_aprobacion: false, separar_aprobacion_y_pago: true, prohibir_autoajuste: true, separar_ajuste_y_aprobacion: true,
    separar_pago_y_reverso: true, separar_cancelacion_con_ajustes: true, metodos_pago: ['transferencia', 'efectivo'] },
  'equipos.mantenimiento': { recordatorio_activo: true, dias_recordatorio: 7, umbral_uso_aviso_pct: 85, exigir_evidencia_cierre: true, bloquear_en_falla_critica: true },
  'equipos.vida_util': { vida_util_default_anios: 5, umbral_evaluar_pct: 75, evaluar_con_desgaste_alto: true, estimacion_reposicion: true },
  'logistica.empaque': { exigir_numero_sello: false, receta: [
    { id: 'caja-rigida', etiqueta: 'Caja rígida con espuma', obligatorio: true }, { id: 'foto-contenido', etiqueta: 'Fotografía de contenido', obligatorio: false },
  ] },
  'logistica.despacho': { consolidar_por_ruta: true, capacidad_bultos_ruta: 6, exceder_capacidad: 'bloquear', exigir_ubicacion_antes_de_ruta: true, ventana_preferida: 'am',
    ventanas: [{ id: 'manana', etiqueta: 'Mañana', inicio: '09:00', fin: '11:00' }, { id: 'tarde', etiqueta: 'Tarde', inicio: '16:00', fin: '18:00' }] },
  'logistica.entrega': { exigir_evidencia: true, permitir_entrega_parcial: true },
  'logistica.alertas': { horas_bulto_sin_ubicar: 4, horas_en_ruta_sin_acuse: 8, horas_efectivo_en_custodia: 24, horas_riesgo_entrega: 6, dias_recoleccion_sin_vincular: 1 },
  'logistica.resguardo': { umbral_horas: 48 },
  'logistica.transito': { minutos_por_zona: { norte: 95, centro: 40, sur: 120 }, minutos_por_defecto: null },
  'inventario.costeo': { metodo: 'promedio_ponderado', moneda: 'MXN' },
  'inventario.caducidad': { categorias_sin_caducidad: ['aleaciones'] },
  'inventario.reservas': { dias_sin_avance: 15 },
  'inventario.reorden': { dias_historial_consumo: 30, critico_pct_minimo: 50 },
  'inventario.conteos': { requiere_aprobacion: true, aprobador_distinto: false, tolerancia_pct: 0, conteo_ciego: false },
  'inventario.compras': { requiere_aprobacion: true, aprobador_distinto: false, tolerancia_recepcion_pct: 2.5 },
  // Datos de la prueba del formulario, no requisitos reales (D20: el laboratorio los define).
  'calidad.requisitos_tecnicos': { requisitos: [
    { codigo: 'prueba-condicion', categoria: 'ceramica', articulo: null, producto: null, tipo: 'condicion', minimo_por_unidad: null,
      descripcion: 'Condición de ejemplo de la prueba del formulario', referencia: null },
    { codigo: 'prueba-minimo', categoria: null, articulo: 'SKU-ZIR-DISCO', producto: '00000000-0000-4000-8000-000000000001', tipo: 'minimo',
      minimo_por_unidad: '1.25', descripcion: 'Mínimo de ejemplo de la prueba del formulario', referencia: 'Documento de ejemplo' },
  ] },
  'inventario.reutilizacion': { criterios: [
    { categoria: 'ceramica', articulo: null, criterio: 'Disco sin fresar y empaque íntegro (ejemplo)', requiere_evaluacion: true, metodo_medicion: 'conteo' },
    { categoria: null, articulo: 'SKU-ZIR-DISCO', criterio: 'Disco sellado (ejemplo)', requiere_evaluacion: false, metodo_medicion: 'conteo' },
  ] },
  'inteligencia.tablero': {
    periodo_default: 'mes', ventana_clientes_activos_dias: 90, muestra_minima: 5, semanas_base_pronostico: 4, cobertura_minima_pct: 90,
    umbrales: { retrabajo_wip_pct: 5, tasa_retrabajo_linea_pct: { advertencia: 0, critico: 20 }, precision_pronostico_pct: { buena: 95, aceptable: 90 }, capacidad_libre_minima_up: 10 },
  },
  'inteligencia.alertas': {
    reglas: {
      cartera_vencida: { activa: true, severidad: 'critica', dias_minimos: 61, monto_minimo: 5000 },
      clientes_inactivos: { activa: true, severidad: 'advertencia', rango: '31-60' },
      clientes_nuevos: { activa: true, severidad: 'info' }, ordenes_vencidas: { activa: true, severidad: 'critica' }, materiales_faltantes: { activa: false, severidad: 'advertencia' },
      equipos_falla: { activa: true, severidad: 'critica' }, mantenimiento_vencido: { activa: true, severidad: 'advertencia' }, skus_reorden: { activa: false, severidad: 'advertencia' },
      material_por_faltar: { activa: false, severidad: 'advertencia' },
    },
    rangos_inactividad: [{ id: '1-30', etiqueta: '1–30 días', min: 1, max: 30 }, { id: '31-60', etiqueta: '31–60 días', min: 31, max: 60 }, { id: '61+', etiqueta: '61+ días', min: 61, max: null }],
    rangos_cartera: [{ id: '1-30', etiqueta: '1–30 días', min: 1, max: 30 }, { id: '31-90', etiqueta: '31–90 días', min: 31, max: 90 }, { id: '91+', etiqueta: '91+ días', min: 91, max: null }],
  },
  'finanzas.cxp': { dias_credito_default: 30, dias_por_proveedor: { 'PRV-A': 15, 'PRV-C': 21 }, tolerancia_factura_pct: null, excedente_autoriza_otra_persona: true },
  'finanzas.depreciacion': { metodo: 'linea_recta', valor_residual_pct: 5, factor_saldos_decrecientes: 2, fecha_base: 'compra' },
  'inteligencia.metas': { metas: { 'produccion.entregas_por_dia': 12, 'rentabilidad.margen_pct': 35, 'operacional.precision_pronostico': 92.5 } },
};

const registrados = new Map(ambitos().map((a) => [a.scope, a]));
let vite, CATEGORIAS, AVISOS, AVISOS_SIN_EMISOR, AVISOS_DESTINATARIO_FIJO, AVISOS_NOTA, etiquetaPermiso, formularioDe, payloadDe, bloqueosDeApagado, erroresDeApagado,
  filtrarCategorias;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  ({ CATEGORIAS, AVISOS, AVISOS_SIN_EMISOR, AVISOS_DESTINATARIO_FIJO, AVISOS_NOTA, etiquetaPermiso } = await vite.ssrLoadModule('/src/components/configuracion/estructura.js'));
  ({ formularioDe, payloadDe, bloqueosDeApagado, erroresDeApagado } = await vite.ssrLoadModule('/src/components/configuracion/Ambitos.jsx'));
  ({ filtrarCategorias } = await vite.ssrLoadModule('/src/components/configuracion/visibilidad.js'));
});
after(async () => { await vite?.close(); });

const secciones = () => CATEGORIAS.flatMap((c) => c.sections).filter((s) => s.kind === 'ambito');
const seccion = (scope) => secciones().find((x) => x.scope === scope);
// Errores de cliente para un payload inválido; si el ámbito está registrado, el servidor también debe rechazarlo
// (el cliente nunca es más estricto que el esquema).
const errores = (scope, payload) => {
  const s = seccion(scope);
  const e = {};
  payloadDe(s.fields, formularioDe(s.fields, payload), e);
  if (registrados.has(scope)) assert.equal(registrados.get(scope).esquema.safeParse(payload).success, false, `${scope}: el servidor también rechaza ${JSON.stringify(payload)}`);
  return e;
};

test('cada ámbito registrado tiene exactamente un formulario; un formulario sin ámbito solo si su módulo aún no está integrado', () => {
  const porAmbito = secciones().map((s) => s.scope);
  assert.equal(new Set(porAmbito).size, porAmbito.length, 'un formulario por ámbito');
  for (const scope of registrados.keys()) assert.ok(porAmbito.includes(scope), `${scope}: falta su formulario`);
  for (const s of secciones().filter((x) => !registrados.has(x.scope))) {
    assert.ok(s.pendienteIntegracion, `${s.scope}: el formulario apunta a un ámbito que no existe`);
    assert.equal(existsSync(new URL(`../apps/api/src/ajustes/${s.pendienteIntegracion}.js`, import.meta.url)), false,
      `${s.scope}: el módulo ${s.pendienteIntegracion} ya está integrado pero no registra el ámbito`);
  }
  for (const s of secciones().filter((x) => x.pendienteIntegracion && registrados.has(x.scope))) {
    assert.equal(registrados.get(s.scope).modulo, s.pendienteIntegracion, `${s.scope}: el módulo declarado coincide con el registrado`);
  }
  assert.deepEqual(Object.keys(EJEMPLOS).filter((k) => !porAmbito.includes(k)), [], 'cada ejemplo corresponde a un formulario');
  for (const scope of registrados.keys()) assert.ok(EJEMPLOS[scope], `${scope}: la prueba necesita un payload de ejemplo`);
});

test('los ejemplos son válidos para el esquema del servidor (ámbitos registrados)', () => {
  for (const [scope, def] of registrados) assert.ok(def.esquema.safeParse(EJEMPLOS[scope]).success, scope);
});

test('ida y vuelta exacta: payload → formulario → payload, aceptado por el esquema del servidor', () => {
  for (const s of secciones()) {
    const e = {};
    const payload = payloadDe(s.fields, formularioDe(s.fields, EJEMPLOS[s.scope]), e);
    assert.deepEqual(e, {}, `${s.scope}: sin errores de validación`);
    assert.deepEqual(payload, EJEMPLOS[s.scope], `${s.scope}: mismo payload`);
    if (registrados.has(s.scope)) assert.ok(registrados.get(s.scope).esquema.safeParse(payload).success, `${s.scope}: el servidor lo acepta`);
  }
});

test('la validación de cliente rechaza lo que el servidor rechazaría (sin enviar)', () => {
  assert.deepEqual(Object.keys(errores('ordenes.folio', { prefijo: 'OT/', relleno: 15 })).sort(), ['prefijo', 'relleno']);
  const capacidad = seccion('produccion.capacidad');
  const form = formularioDe(capacidad.fields, EJEMPLOS['produccion.capacidad']);
  form.estaciones.push({ clave: 'Escaneo Bis', valor: form.estaciones[0].valor });
  form.estaciones.push({ clave: 'diseno', valor: form.estaciones[0].valor });
  const e2 = {};
  payloadDe(capacidad.fields, form, e2);
  assert.deepEqual(Object.keys(e2).sort(), ['estaciones[2].clave', 'estaciones[3].clave'], 'clave con formato inválido y clave repetida');
  assert.deepEqual(Object.keys(errores('identidad.marca', { ...EJEMPLOS['identidad.marca'], color_primario: 'azul' })), ['color_primario']);
  const general = seccion('laboratorio.general');
  const f = formularioDe(general.fields, EJEMPLOS['laboratorio.general']);
  f.razon_social = '   ';
  assert.equal(payloadDe(general.fields, f, {}).razon_social, null, 'opcionales vacíos viajan como null');

  // Dinero como texto, fechas y filas únicas (destajo).
  const tarifas = EJEMPLOS['destajo.tarifas'];
  assert.deepEqual(Object.keys(errores('destajo.tarifas', { ...tarifas, vigente_desde: '2026-02-30', tarifas: [{ ...tarifas.tarifas[0], tarifa: '22.123456' }, tarifas.tarifas[0]] })).sort(),
    ['tarifas[0].tarifa', 'tarifas[1]', 'vigente_desde'], 'fecha imposible, importe con demasiados decimales y tarifa repetida');
  assert.deepEqual(Object.keys(errores('destajo.reglas_especialidad', { ...EJEMPLOS['destajo.reglas_especialidad'], multiplicadores: { simple: '1.00', media: 'x', alta: '1.30' } })), ['multiplicadores.media']);
  const empleados = EJEMPLOS['destajo.reglas_empleado'];
  assert.deepEqual(Object.keys(errores('destajo.reglas_empleado', { ...empleados, reglas: [empleados.reglas[0], { ...empleados.reglas[1], staff_id: UUID_A }] })), ['reglas[1]'], 'una regla por persona');
  assert.deepEqual(Object.keys(errores('destajo.ajustes', { ...EJEMPLOS['destajo.ajustes'], reglas: [{ ...EJEMPLOS['destajo.ajustes'].reglas[0], codigo: 'Retrabajo X' }] })), ['reglas[0].codigo']);
  assert.deepEqual(Object.keys(errores('nomina.politica', { ...EJEMPLOS['nomina.politica'], metodos_pago: [] })), ['metodos_pago'], 'al menos un método de pago');
  // «Tiempo como trabajo» es un valor fijo: el formulario siempre envía false.
  const est = seccion('destajo.reglas_estacion');
  const fe = formularioDe(est.fields, EJEMPLOS['destajo.reglas_estacion']);
  fe.tiempo_como_trabajo = true;
  assert.equal(payloadDe(est.fields, fe, {}).tiempo_como_trabajo, false);
  // Acciones por restricción: texto obligatorio en cada fila de la lista anidada.
  const acciones = { estaciones: { diseno: [{ accion: ' ', tipo: 'elevar', esfuerzo: 'bajo', impacto: null }] } };
  assert.deepEqual(Object.keys(errores('produccion.acciones_restriccion', acciones)), ['estaciones[0].valor[0].accion']);
  // Logística: ventana con inicio posterior al fin y hora con formato inválido.
  const despacho = EJEMPLOS['logistica.despacho'];
  assert.deepEqual(Object.keys(errores('logistica.despacho', { ...despacho, ventanas: [{ id: 'x', etiqueta: 'X', inicio: '12:00', fin: '10:00' }, { id: 'y', etiqueta: 'Y', inicio: '9:00', fin: '10:00' }] })).sort(),
    ['ventanas[0]', 'ventanas[1].inicio']);
  // Finanzas: tramos de antigüedad crecientes y porcentaje de «otros» obligatorio.
  for (const limites of [[30, 30, 90], [], [30, 'x'], [0, 30]]) assert.deepEqual(Object.keys(errores('finanzas.aging', { limites_dias: limites })), ['limites_dias'], JSON.stringify(limites));
  const { otros: _otros, ...sinOtros } = EJEMPLOS['finanzas.estimaciones_flujo'].material_pct_por_linea;
  assert.deepEqual(Object.keys(errores('finanzas.estimaciones_flujo', { ...EJEMPLOS['finanzas.estimaciones_flujo'], material_pct_por_linea: sinOtros })), ['material_pct_por_linea']);
  // Inventarios (CX-01): sin ventana ni umbral de caducidad (el servidor rechaza campos ajenos y categorías repetidas).
  assert.deepEqual(seccion('inventario.caducidad').fields.map((f) => f.id), ['categorias_sin_caducidad']);
  assert.equal(registrados.get('inventario.caducidad').esquema.safeParse({ categorias_sin_caducidad: ['a', 'a'] }).success, false);
  assert.equal(registrados.get('inventario.caducidad').esquema.safeParse({ ventana_dias: 90, categorias_sin_caducidad: [] }).success, false);
  // Inteligencia: rango de inactividad inexistente, rangos con hueco y rango abierto que no es el último.
  const alertas = EJEMPLOS['inteligencia.alertas'];
  assert.deepEqual(Object.keys(errores('inteligencia.alertas', { ...alertas, reglas: { ...alertas.reglas, clientes_inactivos: { ...alertas.reglas.clientes_inactivos, rango: 'x' } } })),
    ['reglas.clientes_inactivos.rango']);
  assert.deepEqual(Object.keys(errores('inteligencia.alertas', { ...alertas, rangos_cartera: [{ id: 'a', etiqueta: 'A', min: 1, max: 30 }, { id: 'b', etiqueta: 'B', min: 32, max: null }] })),
    ['rangos_cartera[1]'], 'hueco entre rangos');
  assert.deepEqual(Object.keys(errores('inteligencia.alertas', { ...alertas, rangos_cartera: [{ id: 'a', etiqueta: 'A', min: 1, max: null }, { id: 'b', etiqueta: 'B', min: 31, max: 60 }] })),
    ['rangos_cartera[0]'], 'solo el último rango puede quedar abierto');
  assert.deepEqual(Object.keys(errores('inteligencia.alertas', { ...alertas, rangos_inactividad: [...alertas.rangos_inactividad.slice(0, 2), { ...alertas.rangos_inactividad[1], min: 61, max: null }] })),
    ['rangos_inactividad[2]'], 'clave de rango repetida');
  // Transiciones de cliente: ningún estado se ofrece como destino de sí mismo.
  const trans = seccion('clientes.transiciones').fields.find((x) => x.id === 'transiciones');
  for (const sub of trans.fields) assert.ok(!sub.options.some((o) => o.value === sub.id), `${sub.id} no transita a sí mismo`);
});

test('Inteligencia: periodos e indicadores con meta coinciden con el catálogo del servidor', () => {
  const tablero = seccion('inteligencia.tablero').fields.find((f) => f.id === 'periodo_default');
  assert.deepEqual(tablero.options.map((o) => o.value), [...PERIODO_IDS]);
  const metas = seccion('inteligencia.metas').fields.find((f) => f.id === 'metas');
  const opciones = metas.keyOptions({});
  assert.deepEqual(opciones.map((o) => o.value), [...KPI_META], 'mismos indicadores y en el mismo orden');
  for (const o of opciones) {
    assert.ok(o.label.startsWith(`${KPIS[o.value].label} (${KPIS[o.value].unidad})`), `${o.value}: etiqueta y unidad del servidor`);
    assert.equal(o.label.includes('económica'), esEconomico(o.value), `${o.value}: marca de meta económica`);
    assert.equal(o.label.includes('indicador pendiente'), Boolean(KPIS[o.value].pendiente), `${o.value}: indicador pendiente`);
  }
});

// Visibilidad por permisos (perfiles de la semilla erp, 010_base_erp.js): el servidor lista los ámbitos y catálogos legibles
// para la sesión; aquí se reproduce esa lista con el `leer` de cada registro y se comprueba qué categorías ve cada perfil.
const PERFILES = {
  coordinacion: 'calidad.leer dentistas.leer destajo.configurar destajo.leer destajo.registrar equipos.leer inteligencia.leer inventario.leer inventario.surtir logistica.leer ordenes.crear ordenes.gestionar ordenes.leer ordenes.revisar produccion.configurar produccion.leer produccion.operar produccion.supervisar',
  finanzas: 'dentistas.leer destajo.leer equipos.leer finanzas.activos finanzas.cobranza finanzas.configurar finanzas.cxp finanzas.facturar finanzas.leer finanzas.reversar inteligencia.leer inventario.costos inventario.leer logistica.leer nomina.aprobar nomina.leer nomina.pagar ordenes.economia ordenes.leer',
  almacen: 'equipos.gestionar equipos.leer inventario.ajustar inventario.comprar inventario.configurar inventario.costos inventario.leer inventario.recibir inventario.resolver inventario.surtir ordenes.leer produccion.leer',
  direccion: 'auditoria.leer calidad.leer configuracion.leer dentistas.leer destajo.leer equipos.leer finanzas.leer inteligencia.leer inventario.costos inventario.leer logistica.leer nomina.leer ordenes.economia ordenes.leer produccion.leer',
};
const vistaDe = (perfil) => {
  const caps = new Set(PERFILES[perfil].split(' '));
  const can = (...p) => p.some((x) => caps.has(x));
  const ambitosLegibles = new Set([...registrados.values()].filter((a) => can(...a.leer)).map((a) => a.scope));
  const catalogosLegibles = new Set(Object.entries(CATALOGOS).filter(([, d]) => can(...d.leer)).map(([k]) => k));
  const cats = filtrarCategorias(CATEGORIAS, { can, ambitos: ambitosLegibles, catalogos: catalogosLegibles });
  return { ids: cats.map((c) => c.id), secciones: (id) => (cats.find((c) => c.id === id)?.sections ?? []).map((x) => x.scope ?? x.catalogKey ?? x.view ?? x.id) };
};

test('visibilidad: cada perfil ve solo las categorías y secciones que puede leer', () => {
  const coord = vistaDe('coordinacion');
  assert.ok(coord.ids.includes('nomina-destajo'));
  assert.deepEqual(coord.secciones('nomina-destajo'), ['destajo.tarifas', 'destajo.reglas_especialidad', 'destajo.reglas_estacion', 'destajo.reglas_empleado', 'destajo.ajustes'],
    'Coordinación ve el destajo pero no la política de nómina (exige nomina.leer)');
  for (const oculta of ['usuarios', 'laboratorio', 'identidad', 'seguridad', 'notificaciones']) assert.ok(!coord.ids.includes(oculta), `coordinación no ve ${oculta}`);
  assert.deepEqual(coord.secciones('finanzas'), ['finanzas.credito'], 'de Finanzas solo la política de crédito (la usa al revisar órdenes)');
  assert.deepEqual(coord.secciones('precios'), ['listas-precios', 'comercial.precios', 'comercial.pago_anticipado'], 'precios y pago anticipado en lectura por revisar órdenes (ordenes.revisar)');
  assert.ok(coord.ids.includes('estaciones') && coord.secciones('estaciones').includes('estaciones'), 'estaciones y líneas (produccion.leer)');
  assert.ok(!coord.secciones('inventarios').includes('inventario.costeo'), 'sin inventario.costos no ve el método de costeo');

  const fin = vistaDe('finanzas');
  assert.ok(fin.secciones('nomina-destajo').includes('nomina.politica'), 'Finanzas ve la política de nómina');
  assert.ok(fin.secciones('finanzas').includes('finanzas.credito') && fin.secciones('finanzas').includes('tipos_gestion_cobranza'));
  assert.ok(fin.secciones('inventarios').includes('inventario.costeo'), 'Finanzas ve el costeo (finanzas.leer)');
  for (const oculta of ['usuarios', 'laboratorio', 'seguridad', 'calidad']) assert.ok(!fin.ids.includes(oculta), `finanzas no ve ${oculta}`);
  assert.deepEqual(fin.secciones('estaciones'), ['produccion.costos'], 'de Producción solo los costos de referencia');
  // SPEC-CONFIGURACION RC-13: se retiraron las secciones sin función («Alertas de cartera», «Facturación», «Acciones peligrosas»).
  assert.ok(!CATEGORIAS.some((c) => c.sections.some((x) => x.kind === 'pendiente')), 'sin secciones «pendientes» en ninguna categoría');

  const alm = vistaDe('almacen');
  assert.ok(alm.secciones('inventarios').includes('almacenes') && alm.secciones('inventarios').includes('inventario.compras'));
  assert.ok(!alm.ids.includes('nomina-destajo') && !alm.ids.includes('finanzas'));

  const dir = vistaDe('direccion');
  assert.deepEqual(dir.ids, CATEGORIAS.map((c) => c.id), 'Dirección (configuracion.leer) ve todas las categorías');
  assert.ok(dir.secciones('seguridad').includes('auditoria'), 'con auditoria.leer ve la auditoría');
});

test('avisos: las reglas configurables que ningún código de la API emite son exactamente las que la pantalla advierte', async () => {
  // Fuente: el código de la API, sin semillas, esquemas de ajustes, privilegios, el catálogo de indicadores (donde algunos
  // identificadores coinciden con tipos de aviso, p. ej. «finanzas.vencido» es también un KPI) ni el catálogo de avisos (AUD-47: los
  // nombra todos sin emitirlos), más las migraciones, por el aviso que escribe la base (destajo.cuarentena, 025).
  const raiz = 'apps/api/src';
  const archivos = (await readdir(raiz, { recursive: true }))
    .filter((f) => f.endsWith('.js') && !/^(semillas|ajustes|privilegios)\//.test(f) && !/^dominio\/inteligencia/.test(f) && f !== 'avisos-catalogo.js');
  const migraciones = (await readdir('apps/api/migrations')).filter((f) => f.endsWith('.sql'));
  const fuente = [...await Promise.all(archivos.map((f) => readFile(join(raiz, f), 'utf8'))),
    ...await Promise.all(migraciones.map((f) => readFile(join('apps/api/migrations', f), 'utf8')))].join('\n');
  const sinEmisor = Object.keys(AVISOS).filter((k) => !fuente.includes(`'${k}'`)).sort();
  assert.deepEqual(sinEmisor, Object.keys(AVISOS_SIN_EMISOR).sort());
});

// AUD-47 (David, 2026-10-07): la instalación y las semillas crean una regla por cada tipo del catálogo de avisos de la API; cada una
// tiene su etiqueta en Configuración › Avisos. Un aviso dirigido o el que emite la base muestra su destinatario fijo (la regla no lo
// redirige) y un tipo con varias audiencias de fábrica explica a quién llega cada aviso (desde AUD-61 no queda ninguno).
test('AUD-47: una etiqueta por cada tipo del catálogo de avisos; destinatario fijo de los dirigidos y del de la base; nota de los de varias audiencias', () => {
  assert.deepEqual(Object.keys(AVISOS).sort(), Object.keys(CATALOGO_AVISOS).sort(), 'AVISOS (estructura.js) = catálogo de la API');
  for (const [k, etiqueta] of Object.entries(AVISOS)) assert.ok(etiqueta.trim() && etiqueta !== k, `${k}: etiqueta legible`);
  assert.equal(new Set(Object.values(AVISOS)).size, Object.keys(AVISOS).length, 'sin etiquetas repetidas');
  // Ninguna etiqueta contiene a otra: los interruptores y selectores se nombran «Panel: …», «Correo: …» y «Destinatario de …», y con
  // todas las reglas a la vista (instalación y semillas) una etiqueta dentro de otra haría ambiguo el nombre (p. ej. «Orden aprobada»).
  const dentro = Object.values(AVISOS).flatMap((a) => Object.values(AVISOS).filter((b) => a !== b && b.toLowerCase().includes(a.toLowerCase())).map((b) => `«${a}» ⊂ «${b}»`));
  assert.deepEqual(dentro, []);
  const fijos = Object.entries(CATALOGO_AVISOS).filter(([, t]) => t.dirigido || t.base).map(([k]) => k).sort();
  assert.deepEqual(Object.keys(AVISOS_DESTINATARIO_FIJO).sort(), fijos);
  assert.match(AVISOS_DESTINATARIO_FIJO['destajo.cuarentena'], /^Destajo · Registrar \(lo genera el sistema al registrar una salida en el tablero\)$/);
  for (const k of fijos.filter((x) => CATALOGO_AVISOS[x].dirigido)) assert.match(AVISOS_DESTINATARIO_FIJO[k], /aviso dirigido/, k);
  const varias = Object.entries(CATALOGO_AVISOS).filter(([, t]) => t.audiencias).map(([k]) => k).sort();
  assert.deepEqual(Object.keys(AVISOS_NOTA).sort(), varias);
  // AUD-61 (David, 2026-10-07): «Compra por aprobar» y «OC aprobada» son dos tipos, cada uno con su etiqueta y su regla, así que ya no
  // queda ningún tipo de varias audiencias ni la nota de «inventario.compra». La etiqueta de «OC aprobada» nombra la orden de compra
  // para no confundirla con «Orden aprobada» (orden.aprobada), que está en la misma tabla.
  assert.deepEqual(varias, []);
  assert.equal(AVISOS['inventario.compra'], 'Compra por aprobar (solicitud u orden de compra)');
  assert.equal(AVISOS['inventario.oc_aprobada'], 'OC aprobada, lista para enviarse al proveedor');
  // Los avisos nuevos de AUD-48 y AUD-50.
  assert.equal(AVISOS['nomina.cancelacion_resuelta'], 'Cancelación de nómina autorizada, rechazada o retirada');
  assert.equal(AVISOS['inventario.solicitud_por_cotizar'], 'Solicitud de compra que espera cotizaciones');
});

test('ajustes sin efecto: todo campo de un ámbito cuya clave no lee ningún código lleva su marca «pendiente» (o dice que es informativo)', async () => {
  // Una clave que ni la API (fuera de esquemas y semillas) ni la interfaz (fuera de las definiciones de Configuración) leen
  // no puede tener efecto; la pantalla no debe presentarla como si lo tuviera.
  const leer = async (raiz, excluir) => {
    const archivos = (await readdir(raiz, { recursive: true })).filter((f) => /\.(js|jsx|mjs)$/.test(f) && !excluir.some((x) => f.includes(x)));
    return (await Promise.all(archivos.map((f) => readFile(join(raiz, f), 'utf8')))).join('\n');
  };
  const api = await leer('apps/api/src', ['ajustes/', 'semillas/']);
  const web = await leer('apps/web/src', ['configuracion/estructura.js', 'configuracion/Ambitos.jsx']);
  const compartido = await leer('shared', []);
  const usada = (clave) => new RegExp(`\\b${clave}\\b`).test(api) || new RegExp(`\\b${clave}\\b`).test(web) || new RegExp(`\\b${clave}\\b`).test(compartido);
  const sinMarca = secciones().flatMap((s) => (s.fields || []).map((f) => ({ ...f, scope: s.scope })))
    // `info` solo muestra un dato; `const` es un valor fijo que no se puede cambiar (lo explica su constHint).
    .filter((f) => !['info', 'const'].includes(f.type) && !f.pendiente && !/no lo valida ni lo usa/.test(f.microcopy ?? '') && !usada(f.id))
    .map((f) => `${f.scope}.${f.id}`);
  assert.deepEqual(sinMarca, []);
});

// AUD-23 (David, 2026-10-06): apagar una regla de cuatro ojos de la política de nómina exige el permiso propio «Política de nómina»
// (nomina.politica). El servidor declara qué reglas (apagarExige) y la sección impide apagarlas sin el permiso (Ambitos.jsx).
test('AUD-23: cada regla de cuatro ojos que el servidor protege es un interruptor encendido de fábrica; sin el permiso no se apaga en el formulario', () => {
  const def = registrados.get('nomina.politica');
  // AUD-32: el servidor protege las cinco de cuatro ojos y, además, «Quien calcula no aprueba» (prueba siguiente).
  const reglas = Object.keys(def.apagarExige.reglas).filter((k) => k !== 'separar_calculo_y_aprobacion');
  assert.equal(def.apagarExige.permiso, 'nomina.politica');
  assert.deepEqual(reglas, ['prohibir_autoajuste', 'separar_ajuste_y_aprobacion', 'separar_aprobacion_y_pago', 'separar_pago_y_reverso', 'separar_cancelacion_con_ajustes']);
  assert.deepEqual(reglas, Object.keys(CUATRO_OJOS));
  const s = seccion('nomina.politica');
  for (const k of reglas) {
    const f = s.fields.find((x) => x.id === k);
    assert.ok(f && f.type === 'toggle' && f.inicial === true, `${k}: interruptor encendido de fábrica`);
  }
  assert.match(s.fields.find((x) => x.id === 'separar_cancelacion_con_ajustes').label, /lo autoriza otra persona/);
  // Una clave ausente cuenta como encendida en el servidor (default true) y en el formulario (inicial).
  assert.equal(def.esquema.parse({ separar_calculo_y_aprobacion: false, separar_aprobacion_y_pago: true, metodos_pago: ['efectivo'] }).separar_cancelacion_con_ajustes, true);
  const sinClave = { ...EJEMPLOS['nomina.politica'] };
  delete sinClave.separar_cancelacion_con_ajustes;
  assert.equal(formularioDe(s.fields, sinClave).separar_cancelacion_con_ajustes, true);

  // La lista completa que manda el servidor (con «Quien calcula no aprueba», que en el ejemplo está apagada y por eso no se fija).
  const apagarExige = { permiso: 'nomina.politica', etiqueta: 'Política de nómina', reglas: Object.keys(def.apagarExige.reglas), puede: false };
  // Sin el permiso: las reglas encendidas en la versión guardada quedan fijas; la que ya estaba apagada (el reverso) se enciende.
  const conUnaApagada = formularioDe(s.fields, { ...EJEMPLOS['nomina.politica'], separar_pago_y_reverso: false });
  const bloqueos = bloqueosDeApagado(apagarExige, conUnaApagada);
  assert.deepEqual(Object.keys(bloqueos).sort(), reglas.filter((k) => k !== 'separar_pago_y_reverso').sort());
  assert.ok(Object.values(bloqueos).every((x) => x === 'Política de nómina'));
  // Un formulario que apaga una regla bloqueada (p. ej., al restaurar una versión anterior) no se guarda; encender la otra, sí.
  const errores = {};
  erroresDeApagado(bloqueos, { ...conUnaApagada, separar_cancelacion_con_ajustes: false, separar_pago_y_reverso: true }, errores);
  assert.deepEqual(Object.keys(errores), ['separar_cancelacion_con_ajustes']);
  assert.match(errores.separar_cancelacion_con_ajustes, /exige el permiso «Política de nómina» \(lo asigna Administración\)/);
  const sinErrores = {};
  erroresDeApagado(bloqueos, { ...conUnaApagada, separar_pago_y_reverso: true }, sinErrores);
  assert.deepEqual(sinErrores, {});
  // Con el permiso, o en un ámbito sin reglas protegidas, nada se bloquea.
  assert.deepEqual(bloqueosDeApagado({ ...apagarExige, puede: true }, conUnaApagada), {});
  assert.deepEqual(bloqueosDeApagado(null, conUnaApagada), {});
  // El permiso tiene su etiqueta en Roles y permisos; el aviso nuevo, la suya en Avisos.
  assert.equal(etiquetaPermiso('nomina.politica'), 'Nómina · Política de nómina (apagar reglas de cuatro ojos)');
  assert.equal(etiquetaPermiso('nomina.aprobar'), 'Nómina · Aprobar');
  assert.equal(AVISOS['nomina.ajustes_descartados'], 'Nómina cancelada con ajustes que registraste (aviso dirigido)');
});

// AUD-32 (David, 2026-10-07): apagar «Quien calcula no aprueba» también exige «Política de nómina»; encenderla, no. No tiene valor
// de fábrica: sin versión guardada cuenta como apagada en el servidor (`sinValorDeFabrica`) y en el formulario (sin `inicial`), así
// que la primera configuración puede traerla apagada sin el permiso, como antes.
test('AUD-32: «Quien calcula no aprueba» se protege al apagarla, como las de cuatro ojos; sin versión guardada cuenta como apagada (servidor y formulario)', () => {
  const def = registrados.get('nomina.politica');
  assert.deepEqual(Object.keys(def.apagarExige.reglas), [...Object.keys(CUATRO_OJOS), 'separar_calculo_y_aprobacion']);
  assert.equal(def.apagarExige.reglas.separar_calculo_y_aprobacion, 'Quien calcula no aprueba');
  assert.deepEqual(def.apagarExige.sinValorDeFabrica, ['separar_calculo_y_aprobacion']);
  const s = seccion('nomina.politica');
  const f = s.fields.find((x) => x.id === 'separar_calculo_y_aprobacion');
  assert.ok(f && f.type === 'toggle' && f.label === 'Quien calcula no aprueba' && f.inicial === undefined, 'interruptor sin valor de fábrica');
  assert.throws(() => def.esquema.parse({ separar_aprobacion_y_pago: true, metodos_pago: ['efectivo'] }), 'el esquema la sigue exigiendo');
  const base = EJEMPLOS['nomina.politica'];
  assert.equal(base.separar_calculo_y_aprobacion, false);
  // Servidor: con la versión vigente en true, guardarla en false la apaga (exige el permiso); encenderla o dejarla igual, no.
  const encendidaGuardada = { ...base, separar_calculo_y_aprobacion: true };
  assert.deepEqual(reglasQueApaga(def.apagarExige, encendidaGuardada, base), ['separar_calculo_y_aprobacion']);
  assert.deepEqual(reglasQueApaga(def.apagarExige, base, encendidaGuardada), []);
  assert.deepEqual(reglasQueApaga(def.apagarExige, base, base), []);
  assert.deepEqual(reglasQueApaga(def.apagarExige, encendidaGuardada, encendidaGuardada), []);
  // Sin versión guardada (primera configuración): traerla apagada no es apagarla; una de cuatro ojos ausente sí cuenta como encendida.
  assert.deepEqual(reglasQueApaga(def.apagarExige, null, base), []);
  assert.deepEqual(reglasQueApaga(def.apagarExige, null, { ...base, prohibir_autoajuste: false }), ['prohibir_autoajuste']);
  // Formulario: sin versión guardada la propone apagada y no la fija; guardada en true, sin el permiso queda fija con la explicación
  // y un formulario que la trae apagada no se guarda.
  const apagarExige = { permiso: 'nomina.politica', etiqueta: 'Política de nómina', reglas: Object.keys(def.apagarExige.reglas), puede: false };
  const sinConfigurar = formularioDe(s.fields, null);
  assert.equal(sinConfigurar.separar_calculo_y_aprobacion, false);
  assert.deepEqual(Object.keys(bloqueosDeApagado(apagarExige, sinConfigurar)).sort(), Object.keys(CUATRO_OJOS).sort(), 'fija solo las cinco de cuatro ojos');
  const encendida = formularioDe(s.fields, encendidaGuardada);
  const bloqueos = bloqueosDeApagado(apagarExige, encendida);
  assert.equal(bloqueos.separar_calculo_y_aprobacion, 'Política de nómina');
  const errores = {};
  erroresDeApagado(bloqueos, { ...encendida, separar_calculo_y_aprobacion: false }, errores);
  assert.deepEqual(Object.keys(errores), ['separar_calculo_y_aprobacion']);
  assert.deepEqual(bloqueosDeApagado({ ...apagarExige, puede: true }, encendida), {}, 'con el permiso se apaga');
  // La nota de la sección lo dice.
  assert.match(s.nota, /Apagar una, o «Quien calcula no aprueba», exige el permiso «Política de nómina»/);
});

// AUD-46 (David, 2026-10-07): con «Quien calcula no aprueba» apagada, aprobar lo que uno mismo calculó deja la excepción en la auditoría
// y Nómina productiva la muestra con las reglas de cuatro ojos apagadas; Configuración lo explica.
test('AUD-46: la explicación de «Quien calcula no aprueba» y la nota de la política dicen que, apagada, la aprobación queda como excepción y se muestra', () => {
  const s = seccion('nomina.politica');
  const f = s.fields.find((x) => x.id === 'separar_calculo_y_aprobacion');
  assert.match(f.microcopy, /Apagada, quien calculó o envió a revisión el periodo también lo aprueba, y la auditoría lo deja escrito como excepción/);
  assert.match(s.nota, /Nómina productiva muestra las apagadas \(quién, cuándo y por qué\) y cada operación que se apoye en una de ellas apagada lo deja escrito/);
});

// AUD-29 y AUD-31 (David, 2026-10-07): los avisos nuevos tienen su etiqueta en Configuración › Avisos.
test('AUD-29 y AUD-31: etiquetas de los avisos de la solicitud de cancelación de nómina', () => {
  assert.equal(AVISOS['nomina.cancelacion_solicitada'], 'Cancelación de nómina por autorizar');
  assert.equal(AVISOS['nomina.cancelacion_rechazada'], 'Cancelación de nómina rechazada (aviso dirigido a quien la pidió)');
});

// AUD-29 a AUD-31 (revisión de aud2/nomina2): la explicación de la regla en Configuración dice cómo sale el periodo de la pausa
// (autorizada, rechazada con motivo o retirada), quién no la autoriza y a quién se avisa, no solo la autorización.
test('AUD-29 a AUD-31: la explicación de «Cancelar un periodo con ajustes…» incluye el rechazo, quién no autoriza y los avisos', () => {
  const f = seccion('nomina.politica').fields.find((x) => x.id === 'separar_cancelacion_con_ajustes');
  assert.match(f.microcopy, /hasta que otra persona la autorice o la rechace con motivo, o quien la pidió la retire/);
  assert.match(f.microcopy, /No la autoriza quien tiene ajustes en su propia ficha en ese periodo/);
  assert.match(f.microcopy, /Al pedirla se avisa a quienes pueden aprobar la nómina y, al cancelarse, a quien registró los ajustes/);
});


// AUD-93 (David, 2026-10-08): la explicación de «Quien aprueba no puede haber solicitado» dice que también vale para la orden de
// compra (AUD-62), sin cambiar el comportamiento.
test('AUD-93: la explicación de «aprobador distinto» de Compras incluye la orden de compra y el aviso «por aprobar»', () => {
  const f = seccion('inventario.compras').fields.find((x) => x.id === 'aprobador_distinto');
  assert.equal(f.label, 'Quien aprueba no puede haber solicitado');
  assert.equal(f.microcopy, 'También vale para la orden de compra: quien la creó o la modificó no la aprueba, y quien no puede aprobar no recibe el aviso «por aprobar».');
});

// Barrido del rol Logística (2026-12-03): Catálogos técnicos le mostraba «Conectores mayores del removible» y «Guías y tonos de
// captura», cuyas lecturas exigen catalogo.gestionar en el servidor, y la pantalla recibía 403. Cada vista se muestra solo con el
// permiso que su API pide.
test('Catálogos técnicos: conectores mayores y guías de color solo para quien gestiona catálogos (espejo de su API)', () => {
  const ver = (permisos) => {
    const can = (...ps) => ps.some((p) => permisos.includes(p));
    const cats = filtrarCategorias(CATEGORIAS, { can, ambitos: new Set(), catalogos: new Set(['tipos_trabajo']) });
    return new Set(cats.flatMap((c) => c.sections.map((s) => s.id)));
  };
  const sinCatalogos = ver(['logistica.leer', 'logistica.configurar']);
  assert.equal(sinCatalogos.has('captura-conectores-mayores'), false);
  assert.equal(sinCatalogos.has('captura-colores'), false);
  const conCatalogos = ver(['catalogo.gestionar']);
  assert.equal(conCatalogos.has('captura-conectores-mayores'), true);
  assert.equal(conCatalogos.has('captura-colores'), true);
});
