import {z} from 'zod';

// Ámbitos del cimiento. Los valores los fija el laboratorio en Configuración; la semilla del entorno erp carga
// valores de EJEMPLO SINTÉTICOS tomados del prototipo. Ningún valor de negocio vive en el código.
const texto = (max = 200) => z.string().trim().min(1).max(max);
const textoOpcional = (max = 200) => z.string().trim().max(max).nullable();
const entero = (min, max) => z.number().int().min(min).max(max);
const decimal = (min, max) => z.number().min(min).max(max);
const LEER = ['configuracion.leer'];
const GESTIONAR = ['configuracion.gestionar'];

export const AMBITOS = {
  'laboratorio.general': {modulo: 'configuracion', titulo: 'Datos generales del laboratorio', leer: LEER, escribir: GESTIONAR,
    // Datos informativos. No se valida ni se usa el RFC: sin reglas fiscales (AGENTS.md:15).
    esquema: z.strictObject({nombre: texto(160), razon_social: textoOpcional(200), rfc: textoOpcional(20)})},
  'laboratorio.operacion': {modulo: 'configuracion', titulo: 'Parámetros de operación', leer: LEER, escribir: GESTIONAR,
    // La zona horaria operativa es configuración del servidor (confirmada); aquí solo se refleja para mostrarla.
    esquema: z.strictObject({moneda: z.literal('MXN'), dia_inicio_semana: z.enum(['lunes', 'domingo'])})},
  'ordenes.folio': {modulo: 'ordenes', titulo: 'Folio de órdenes', leer: LEER, escribir: GESTIONAR,
    esquema: z.strictObject({prefijo: z.string().regex(/^[A-Za-z0-9-]{0,10}$/), relleno: entero(1, 10)})},
  'identidad.marca': {modulo: 'configuracion', titulo: 'Identidad visual', leer: LEER, escribir: GESTIONAR,
    esquema: z.strictObject({color_primario: z.string().regex(/^#[0-9a-fA-F]{6}$/), color_secundario: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      fuente: z.enum(['inter', 'plex', 'system'])})},
  // H-104 (restos de la etapa 6): «Datos de contacto» (identidad.contacto) se retiró: ninguna pantalla ni documento lo mostraba.
  // Una versión ya guardada queda en settings_versions sin ámbito que la lea; nada la valida ni la usa.
  // «Caducidad de sesión» (expira_sesion_horas) se retiró: la sesión no vence por tiempo ni por inactividad (David, 2026-10-21,
  // punto 1 de CAPTURA-DECISIONES-CIERRE). Una versión ya guardada con esa clave queda en settings_versions; nada la lee.
  'accesos.politica': {modulo: 'configuracion', titulo: 'Política de acceso', leer: LEER, escribir: ['configuracion.usuarios'],
    esquema: z.strictObject({invitar_usuarios: z.boolean(), verificacion_automatica: z.boolean()})},
  'clientes.matriz': {modulo: 'dentistas', titulo: 'Cuentas matriz', leer: [...LEER, 'dentistas.leer'], escribir: GESTIONAR,
    // «Dentistas ven precios» y «ven órdenes de otros» no existen: contradicen ACC-03 (SPEC-02 §9.1.1).
    esquema: z.strictObject({activar_matriz: z.boolean()})},
  'clientes.independientes': {modulo: 'dentistas', titulo: 'Doctores independientes', leer: [...LEER, 'dentistas.leer'], escribir: GESTIONAR,
    esquema: z.strictObject({permitir_independientes: z.boolean(), portal_independientes: z.boolean()})},
  'clientes.estados': {modulo: 'dentistas', titulo: 'Estados de clínica', leer: [...LEER, 'dentistas.leer', 'ordenes.revisar'], escribir: GESTIONAR,
    esquema: z.strictObject(Object.fromEntries(['prospecto', 'activo', 'suspendido', 'inactivo'].map(e => [e,
      z.strictObject({descripcion: texto(200), bloquea_aprobacion: z.boolean()})])))},
  'comercial.precios': {modulo: 'finanzas', titulo: 'Reglas de precio', leer: [...LEER, 'finanzas.leer', 'ordenes.revisar'], escribir: GESTIONAR,
    // Sin cálculo de impuestos: `mostrar_iva_incluido` solo se guarda como preferencia de presentación [PEND fiscal].
    // Redondeo decidido (DP1, DEC-CAP-04; FIN-16 b sustituida): cada línea al centavo, mitad hacia arriba, y el total es la
    // suma de las líneas, sin redondear. «ninguno» es el único valor: el total ya no se redondea a peso ni a decena (H-73).
    // C1 (David, 2026-11-09): una sola lista de precios; `precio_por_segmento` ya no existe. Las versiones guardadas la traen: se descarta al leer.
    esquema: z.preprocess(v => { if (v && typeof v === 'object' && !Array.isArray(v)) { const {precio_por_segmento, ...r} = v; return r; } return v; },
      z.strictObject({redondeo: z.enum(['ninguno']), mostrar_iva_incluido: z.boolean()}))},
  // C2 (David, 2026-11-10): el porcentaje del pago anticipado es un dato de Configuración sin valor de fábrica; sin él no hay descuento.
  'comercial.pago_anticipado': {modulo: 'finanzas', titulo: 'Pago anticipado', leer: [...LEER, 'finanzas.leer', 'ordenes.revisar', 'ordenes.gestionar', 'logistica.caja'],
    escribir: [...GESTIONAR, 'finanzas.configurar'],
    esquema: z.strictObject({pct: decimal(0.01, 100).refine(v => Math.round(v * 100) === v * 100, 'a lo más dos decimales')})},
  'finanzas.credito': {modulo: 'finanzas', titulo: 'Política de crédito', leer: [...LEER, 'finanzas.leer', 'ordenes.revisar'], escribir: [...GESTIONAR, 'finanzas.configurar'],
    esquema: z.strictObject({dias_credito_default: entero(0, 365), avisar_tope_credito: z.boolean(), bloquear_con_vencido: z.boolean()})},
  'produccion.tablero': {modulo: 'produccion', titulo: 'Reglas del tablero', leer: [...LEER, 'produccion.leer'], escribir: [...GESTIONAR, 'produccion.configurar'],
    esquema: z.strictObject({avance_automatico_al_liberar: z.boolean(), permitir_devolucion: z.boolean(), mostrar_entregadas: z.boolean(), medir_tiempo_estacion: z.boolean()})},
  'produccion.plazos': {modulo: 'produccion', titulo: 'Plazos sugeridos de compromiso', leer: [...LEER, 'produccion.leer', 'ordenes.revisar'], escribir: [...GESTIONAR, 'produccion.configurar'],
    // Sugerencia para la fecha compromiso que el revisor confirma; nunca fija fechas por sí sola (SPEC-02:318).
    // David, 2026-11-18: la prioridad solo es normal o alta. Las versiones guardadas con `urgente` en el factor lo pierden al leerlas.
    esquema: z.strictObject({
      dias_por_linea: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,30}$/), entero(1, 120)),
      factor_prioridad: z.preprocess(v => { if (v && typeof v === 'object' && !Array.isArray(v)) { const {urgente, ...r} = v; return r; } return v; },
        z.strictObject({normal: decimal(0.1, 2), alta: decimal(0.1, 2)})),
      umbral_riesgo_horas: decimal(0, 240), umbral_incumplimiento_horas: decimal(0, 240),
      jornada_horas: decimal(1, 24), dias_habiles_semana: entero(1, 7),
    })},
  'produccion.capacidad': {modulo: 'produccion', titulo: 'Capacidad y estándares por estación', leer: [...LEER, 'produccion.leer'], escribir: [...GESTIONAR, 'produccion.configurar'],
    esquema: z.strictObject({estaciones: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,30}$/), z.strictObject({
      capacidad_dia: entero(0, 10000), minutos_estandar: entero(0, 10000), espera_base_horas: decimal(0, 1000),
      personal: entero(0, 1000), turno: texto(60)}))})},
  'produccion.restricciones': {modulo: 'produccion', titulo: 'Restricción y saturación', leer: [...LEER, 'produccion.leer'], escribir: [...GESTIONAR, 'produccion.configurar'],
    esquema: z.strictObject({
      pesos: z.strictObject({utilizacion: decimal(0, 100), espera: decimal(0, 100), wip: decimal(0, 100), riesgo: decimal(0, 100)}),
      saturacion: z.strictObject({normal: entero(0, 1000), alta: entero(0, 1000), saturada: entero(0, 1000)}),
      meta_otd: decimal(0, 100),
    })},
  // Costos de referencia del flujo (Costo de Demora, costo de la restricción, costo de retrabajo): estimaciones
  // operativas, no contabilidad. Son información económica: solo con permisos de economía o de configuración.
  'produccion.costos': {modulo: 'produccion', titulo: 'Costos de referencia del flujo',
    leer: [...LEER, 'produccion.configurar', 'finanzas.leer', 'ordenes.economia'], escribir: [...GESTIONAR, 'produccion.configurar'],
    esquema: z.strictObject({costo_demora_up_dia: decimal(0, 10000000), costo_hora_espera_wip: decimal(0, 10000000), margen_promedio_up: decimal(0, 10000000),
      costo_retrabajo_up: decimal(0, 10000000), costo_hora_restriccion: decimal(0, 10000000)})},
  // Acciones sugeridas cuando una estación es la restricción (texto que define el laboratorio; el sistema no las ejecuta).
  'produccion.acciones_restriccion': {modulo: 'produccion', titulo: 'Acciones sugeridas por restricción', leer: [...LEER, 'produccion.leer'],
    escribir: [...GESTIONAR, 'produccion.configurar'],
    esquema: z.strictObject({estaciones: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,30}$/), z.array(z.strictObject({
      accion: texto(200), tipo: z.enum(['elevar', 'explotar', 'subordinar']), esfuerzo: z.enum(['bajo', 'medio', 'alto']), impacto: textoOpcional(120)})).max(10))})},
  'calidad.no_conformidades': {modulo: 'calidad', titulo: 'No conformidades y retrabajos', leer: [...LEER, 'calidad.leer'], escribir: [...GESTIONAR, 'calidad.configurar'],
    esquema: z.strictObject({exigir_causa: z.boolean(), retrabajo_regresa_a_estacion: z.boolean(), materiales_incompletos: z.enum(['advertir', 'bloquear'])})},
  // Requisitos técnicos explícitos de material (D20, regla 7): la receta estimada no es un mínimo obligatorio; solo lo es lo
  // que el laboratorio registra aquí, por artículo o familia (y, para una cantidad mínima, por producto). Una diferencia
  // aceptada no los omite: un mínimo no se cierra por debajo y toda línea con requisito pasa por revisión técnica.
  // Se lee como los demás ámbitos de Calidad; quien acepta o revisa ve los requisitos aplicables en la línea (lectura de diferencias).
  'calidad.requisitos_tecnicos': {modulo: 'calidad', titulo: 'Requisitos técnicos de material', leer: [...LEER, 'calidad.leer'],
    escribir: [...GESTIONAR, 'calidad.configurar'],
    esquema: z.strictObject({requisitos: z.array(z.strictObject({
      codigo: z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/),
      categoria: z.string().trim().min(1).max(40).nullable(), articulo: z.string().trim().min(1).max(40).nullable(),
      producto: z.string().uuid().nullable(),
      tipo: z.enum(['minimo', 'condicion']),
      minimo_por_unidad: z.string().regex(/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/).refine(v => /[1-9]/.test(v), 'mayor que cero').nullable(),
      descripcion: texto(500), referencia: textoOpcional(200),
    }).refine(x => (x.categoria === null) !== (x.articulo === null), 'cada requisito aplica a una familia o a un artículo')
      .refine(x => (x.tipo === 'minimo') === (x.minimo_por_unidad !== null), 'solo un mínimo lleva cantidad por unidad')
      .refine(x => x.tipo !== 'minimo' || x.producto !== null, 'una cantidad mínima se define para un producto')).max(200)})
      .refine(v => new Set(v.requisitos.map(x => x.codigo)).size === v.requisitos.length, 'hay dos requisitos con el mismo código')},
  'archivos.politica': {modulo: 'configuracion', titulo: 'Archivos adjuntos', leer: [...LEER], escribir: GESTIONAR,
    // Límites por extensión en MiB (máximo absoluto del esquema: 70 MiB, decisión de David, 2026-10-22; antes 60 MiB por decisión del 2026-10-05: escaneos de
    // hasta 60 MB; en MiB, un archivo de 60 MB cabe). Cómo se mide y a qué archivos aplica sigue en DEC-CAP-61 (SPEC de
    // captura). Antes: 30 MiB, evidencia legacy SPEC-02:130-132.
    esquema: z.strictObject({limites_mib: z.partialRecord(z.enum(['png', 'jpg', 'jpeg', 'webp', 'pdf', 'stl', 'ply', 'dcm']), entero(1, 70)), maximo_por_entidad: entero(1, 200)})},
  'notificaciones.canales': {modulo: 'configuracion', titulo: 'Canales de notificación', leer: LEER, escribir: GESTIONAR,
    // Este entorno no envía correo ni push: solo se guarda la preferencia.
    esquema: z.strictObject({panel: z.boolean(), correo: z.boolean(), push: z.boolean()})},
  'seguridad.privacidad': {modulo: 'configuracion', titulo: 'Privacidad y retención', leer: LEER, escribir: ['configuracion.usuarios'],
    esquema: z.strictObject({retencion_anios: entero(1, 10), anonimizar_pacientes: z.boolean(), permitir_exportacion: z.boolean()})},
};
