import {randomUUID} from 'node:crypto';
import {IDENTIDADES} from './identidades.js';
import {ADMIN_ID, FINANZAS_ID, sid, ajuste} from './_util.js';

// Semilla base del entorno erp: roles, personal, sedes, catálogos técnicos y configuración de EJEMPLO SINTÉTICA.
// Los roles y sus permisos son una propuesta de ensayo (P5 sigue abierto): el laboratorio los ajusta en Configuración.
// DEC-5 (David, 2026-10-05): ver pagos y costos es su propio rol, «Pagos y costos», que se asigna por usuario desde
// Configuración. De fábrica solo lo tiene Recepción (quien da de alta las órdenes en el laboratorio y reparte el trabajo en
// fija, removible e implante); el administrador del laboratorio se lo quita o se lo da a otro usuario, incluidos supervisores
// de estación. Incluye aprobar y pagar la nómina (confirmado el mismo día); ningún otro rol sembrado lo tiene. Las tarifas del
// destajo se configuran en Configuración (Administración); Coordinación registra el destajo sin ver montos.
export const PAGOS_Y_COSTOS = ['destajo.leer', 'nomina.leer', 'nomina.aprobar', 'nomina.pagar', 'inventario.costos'];
const LECTURAS = ['ordenes.leer', 'produccion.leer', 'calidad.leer', 'inventario.leer', 'equipos.leer',
  'logistica.leer', 'finanzas.leer', 'dentistas.leer', 'inteligencia.leer', 'configuracion.leer', 'auditoria.leer'];
export const ROLES = {
  administracion: {label: 'Administración del laboratorio', permisos: null},
  coordinacion: {label: 'Coordinación de producción', permisos: ['ordenes.leer', 'ordenes.crear', 'ordenes.revisar', 'ordenes.gestionar', 'produccion.leer',
    'produccion.operar', 'produccion.supervisar', 'produccion.configurar', 'calidad.leer', 'destajo.registrar', 'inventario.leer', 'inventario.surtir',
    'equipos.leer', 'logistica.leer', 'dentistas.leer', 'inteligencia.leer', 'produccion.aceptar_diferencias', 'produccion.recetas', 'ordenes.cancelar']},
  // El técnico no lee destajo: el prototipo no tiene «mis participaciones» y la remuneración ajena no es pública.
  tecnico: {label: 'Técnico de producción', permisos: ['ordenes.leer', 'produccion.leer', 'produccion.operar', 'calidad.leer', 'equipos.leer', 'inventario.leer']},
  calidad: {label: 'Calidad', permisos: ['ordenes.leer', 'produccion.leer', 'calidad.leer', 'calidad.inspeccionar', 'calidad.gestionar', 'calidad.configurar', 'equipos.leer', 'inventario.leer',
    'calidad.liberar_material', 'calidad.revisar_diferencias']},
  almacen: {label: 'Almacén', permisos: ['inventario.leer', 'inventario.surtir', 'inventario.recibir', 'inventario.ajustar', 'inventario.comprar', 'inventario.configurar',
    'inventario.resolver', 'equipos.leer', 'equipos.gestionar', 'ordenes.leer', 'produccion.leer']},
  logistica: {label: 'Logística', permisos: ['logistica.leer', 'logistica.operar', 'logistica.caja', 'logistica.configurar', 'ordenes.leer', 'produccion.leer', 'dentistas.leer']},
  // Finanzas lee Logística para confirmar en Caja el efectivo que entregan los mensajeros (finanzas.cobranza).
  finanzas: {label: 'Finanzas', permisos: ['finanzas.leer', 'finanzas.facturar', 'finanzas.cobranza', 'finanzas.cxp', 'finanzas.activos', 'finanzas.reversar',
    'finanzas.configurar', 'ordenes.leer', 'ordenes.economia', 'dentistas.leer', 'inventario.leer', 'equipos.leer', 'inteligencia.leer', 'logistica.leer']},
  direccion: {label: 'Dirección (solo lectura)', permisos: [...LECTURAS, 'ordenes.economia']},
  recepcion: {label: 'Atención a clientes', permisos: ['ordenes.leer', 'ordenes.crear', 'ordenes.gestionar', 'dentistas.leer', 'dentistas.gestionar', 'dentistas.notas', 'logistica.leer']},
  pagos_costos: {label: 'Pagos y costos', permisos: PAGOS_Y_COSTOS},
};
// Quién recibe «Pagos y costos» de fábrica (DEC-5): la cuenta de Recepción.
const CON_PAGOS_Y_COSTOS = ['recepcion'];

export async function sembrar(c, config) {
  const lab = config.labId;
  // Liberar material devuelto retenido es exclusivo de Calidad o de un responsable técnico designado (política del 2026-10-04);
  // aceptar diferencias de material empieza en Coordinación y su revisión técnica en Calidad (D20, 2026-10-04). Administración
  // no los recibe con «todos»: se asignan por roles.
  const todos = (await c.query(`SELECT code FROM permissions WHERE code NOT IN ('configuracion.usuarios','calidad.liberar_material','produccion.aceptar_diferencias',
    'calidad.revisar_diferencias') AND NOT code=ANY($1::text[]) ORDER BY code`, [PAGOS_Y_COSTOS])).rows.map(r => r.code);
  for (const [key, rol] of Object.entries(ROLES)) {
    const roleId = sid(`rol:${key}`);
    await c.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, roleId, rol.label]);
    for (const p of rol.permisos ?? todos) {
      await c.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, roleId, p]);
    }
  }
  for (const u of IDENTIDADES.filter(x => x.rol)) {
    await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, u.userId, `${u.nombre} ${u.apellido}`]);
    await c.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)', [lab, u.userId, config.issuer, u.subject]);
    await c.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, u.userId, sid(`rol:${u.rol}`)]);
    if (CON_PAGOS_Y_COSTOS.includes(u.rol)) await c.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, u.userId, sid('rol:pagos_costos')]);
    await c.query('INSERT INTO user_profiles(laboratory_id,user_id,position,contact_email) VALUES($1,$2,$3,$4)', [lab, u.userId, ROLES[u.rol].label, `${u.username}@example.invalid`]);
  }
  // Administrar accesos es protegido: solo el propietario lo concede (directo, nunca por rol).
  await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,'configuracion.usuarios','laboratorio',NULL)", [randomUUID(), lab, ADMIN_ID]);

  // Contextos internos para pagos manuales (ACC-04/H02.2): Administración delega; Finanzas registra.
  for (const [user, perms] of [[ADMIN_ID, ['orders.read', 'payments.manual.delegate', 'payments.manual.record']], [FINANZAS_ID, ['orders.read', 'payments.manual.record']]]) {
    const ctx = sid(`contexto:lab_admin:${user}`);
    await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind) VALUES($1,$2,$3,'lab_admin')", [lab, ctx, user]);
    for (const p of perms) await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, ctx, p]);
    await c.query('INSERT INTO manual_payment_grant_state(laboratory_id,context_id,revision) VALUES($1,$2,1)', [lab, ctx]);
  }

  // Sedes del prototipo (sintéticas).
  for (const [code, name, ord] of [['norte', 'Sede Norte · SINTÉTICA', 1], ['centro', 'Sede Centro · SINTÉTICA', 2], ['sur', 'Sede Sur · SINTÉTICA', 3]]) {
    await c.query('INSERT INTO sites(laboratory_id,id,code,display_name,address) VALUES($1,$2,$3,$4,$5)', [lab, sid(`sede:${code}`), code, name, `Dirección de ensayo ${ord}`]);
  }
  // Personal operativo (personas que ejecutan trabajo). Algunos tienen cuenta; el vínculo no concede permisos.
  const personal = [
    ['EMP-01', 'Luis Méndez · SINTÉTICO', 'Técnico dental', ['tecnico'], ['fija', 'removible'], 'norte', null],
    ['EMP-02', 'Pedro Salas · SINTÉTICO', 'Técnico CAD/CAM', ['tecnico'], ['fija', 'implante'], 'centro', null],
    ['EMP-03', 'Marta Quispe · SINTÉTICA', 'Técnica ceramista', ['tecnico'], ['fija'], 'norte', null],
    ['EMP-04', 'Jorge Rivas · SINTÉTICO', 'Diseñador', ['tecnico'], ['fija', 'implante'], 'centro', 'a0000000-0000-4000-8000-000000000003'],
    ['EMP-05', 'Sofía Núñez · SINTÉTICA', 'Técnica de yesos', ['tecnico'], ['removible'], 'sur', null],
    ['EMP-06', 'Diego Salazar · SINTÉTICO', 'Auxiliar', ['tecnico'], ['removible'], 'sur', null],
    ['EMP-07', 'Rosa Lima · SINTÉTICA', 'Técnica (suspendida)', ['tecnico'], ['fija'], 'norte', null],
    ['INS-01', 'Carlos Díaz · SINTÉTICO', 'Inspector de calidad', ['inspector'], [], 'centro', 'a0000000-0000-4000-8000-000000000004'],
    ['MEN-01', 'Jorge Mora · SINTÉTICO', 'Mensajero', ['mensajero'], [], 'norte', 'a0000000-0000-4000-8000-000000000006'],
    ['MEN-02', 'Raúl Pacheco · SINTÉTICO', 'Mensajero', ['mensajero'], [], 'sur', null],
    ['ALM-01', 'Rosa Méndez · SINTÉTICA', 'Almacenista', ['almacenista'], [], 'centro', 'a0000000-0000-4000-8000-000000000005'],
    ['MTO-01', 'Iván Ortega · SINTÉTICO', 'Técnico de mantenimiento', ['mantenimiento'], [], 'centro', null],
  ];
  for (const [code, name, position, roles, specialties, sede, userId] of personal) {
    await c.query(`INSERT INTO staff_members(laboratory_id,id,user_id,employee_code,display_name,position,operational_roles,specialties,site_id,active)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [lab, sid(`personal:${code}`), userId, code, name, position, roles, specialties, sid(`sede:${sede}`), code !== 'EMP-07']);
  }

  // Catálogos técnicos (Configuración → Catálogos y listas). Valores del prototipo, rotulados como ejemplo.
  const catalogos = {
    tipos_trabajo: [['fija', 'Fija', 'Prótesis fija: coronas, puentes, carillas.'], ['removible', 'Removible', 'Prótesis removible total o parcial.'],
      ['implante', 'Implantología', 'Restauraciones sobre implantes.'], ['ortodoncia', 'Ortodoncia', null], ['guardas', 'Guardas', null], ['servicios', 'Servicios', null]],
    materiales: [['zirconia', 'Zirconia', 'Discos/bloques para CAD/CAM.'], ['metal-ceramica', 'Metal-cerámica', null], ['acrilico', 'Acrílico', null], ['composite', 'Composite', null]],
    colores: [['vita-classical', 'VITA Classical A1–D4', 'Escala clásica de 16 tonos.'], ['vita-3d', 'VITA 3D-Master', null], ['blanco', 'Blanco dental', null]],
    unidades: [['unidad', 'Unidad', 'Conteo de piezas'], ['g', 'Gramo', null], ['ml', 'Mililitro', null], ['disco', 'Disco', null]],
    zonas: [['norte', 'Zona Norte', 'Zona de reparto de ensayo.'], ['centro', 'Zona Centro', null], ['sur', 'Zona Sur', null]],
    causas_retorno: [['ajuste', 'Ajuste insuficiente', null], ['color', 'Color fuera de guía', null], ['fractura', 'Fractura o defecto', null], ['ubicacion', 'Corrección de ubicación', null]],
    categorias_nc: [['ajuste', 'Ajuste', null], ['oclusion', 'Oclusión', null], ['estetica', 'Estética', null], ['material', 'Material', null], ['identificacion', 'Identificación', null]],
    motivos_merma: [['manipulacion', 'Manipulación', null], ['caducidad', 'Caducidad', null], ['contaminacion', 'Contaminación', null], ['mezclado', 'Error de mezclado', null],
      ['equipo', 'Falla de equipo', null], ['rechazo_calidad', 'Rechazo de calidad', null]],
    // D20 (E5-2): motivos de EJEMPLO para el consumo superior a lo estimado; el laboratorio los confirma o cambia.
    motivos_consumo_adicional: [['capa_adicional', 'Capa o aplicación adicional', 'Ejemplo: se aplicó más material del estimado.'],
      ['repeticion', 'Repetición de un paso', 'Ejemplo: un paso se repitió sin abrir retrabajo.'],
      ['sustitucion', 'Material sustituto', 'Material usado en lugar del previsto; la sustitución se autoriza aparte.'],
      ['fuera_de_receta', 'Material fuera de la receta', 'Ejemplo: el trabajo usó un material que su receta no prevé.']],
    tipos_gestion_cobranza: [['llamada', 'Llamada', null], ['correo', 'Correo', null], ['visita', 'Visita', null], ['whatsapp', 'WhatsApp', null]],
    tipos_archivo_cliente: [['contrato', 'Contrato', null], ['acuerdo', 'Acuerdo', null], ['convenio', 'Convenio', null], ['tarifa', 'Tarifa', null],
      ['propuesta', 'Propuesta', null], ['protocolo', 'Protocolo', null], ['preferencias', 'Preferencias', null], ['fiscal', 'Documento fiscal', null]],
  };
  for (const [key, items] of Object.entries(catalogos)) {
    let ord = 0;
    for (const [code, label, description] of items) {
      await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, sid(`catalogo:${key}:${code}`), key, code, label, description, ord += 10]);
    }
  }

  // Reglas de avisos (canal correo: solo preferencia, este entorno no envía).
  for (const [kind, audience, email] of [['orden.aprobada', 'produccion.leer', false], ['orden.requiere_correccion', 'ordenes.leer', true],
    ['orden.entregada', 'ordenes.leer', true], ['calidad.rechazo', 'calidad.leer', true], ['calidad.retrabajo', 'produccion.leer', false],
    ['inventario.reorden', 'inventario.leer', false], ['equipos.falla', 'equipos.leer', true], ['finanzas.vencido', 'finanzas.leer', true]]) {
    await c.query('INSERT INTO notification_rules(laboratory_id,kind,panel,email,audience_permission) VALUES($1,$2,true,$3,$4)', [lab, kind, email, audience]);
  }

  // Configuración de EJEMPLO SINTÉTICA (valores del prototipo); el laboratorio los confirma o cambia en Configuración.
  await ajuste(c, config, 'laboratorio.general', {nombre: 'LAB INOVATECH · ensayo sintético', razon_social: null, rfc: null});
  await ajuste(c, config, 'laboratorio.operacion', {moneda: 'MXN', dia_inicio_semana: 'lunes'});
  await ajuste(c, config, 'ordenes.folio', {prefijo: 'OT-', relleno: 4});
  await ajuste(c, config, 'identidad.marca', {color_primario: '#1a73e8', color_secundario: '#0f4c81', fuente: 'inter'});
  await ajuste(c, config, 'identidad.contacto', {telefono: '+52 00 0000 0000', correo: 'contacto@example.invalid', direccion: 'Dirección de ensayo', horario: 'Lun–Vie 09:00–18:00'});
  await ajuste(c, config, 'accesos.politica', {invitar_usuarios: true, verificacion_automatica: false, expira_sesion_horas: 8});
  await ajuste(c, config, 'clientes.matriz', {activar_matriz: true, matriz_aprueba_ordenes: false});
  await ajuste(c, config, 'clientes.independientes', {permitir_independientes: true, portal_independientes: false});
  await ajuste(c, config, 'clientes.estados', {
    prospecto: {descripcion: 'Sin órdenes aún', bloquea_aprobacion: false}, activo: {descripcion: 'Operación normal', bloquea_aprobacion: false},
    suspendido: {descripcion: 'Pausa temporal de servicio y facturación', bloquea_aprobacion: true}, inactivo: {descripcion: 'No recibe nuevas órdenes', bloquea_aprobacion: true}});
  await ajuste(c, config, 'comercial.precios', {precio_por_segmento: true, redondeo: 'ninguno', mostrar_iva_incluido: false});
  await ajuste(c, config, 'finanzas.credito', {dias_credito_default: 30, avisar_tope_credito: true, bloquear_con_vencido: false});
  await ajuste(c, config, 'produccion.tablero', {avance_automatico_al_liberar: true, permitir_devolucion: true, mostrar_entregadas: false, medir_tiempo_estacion: true});
  await ajuste(c, config, 'produccion.plazos', {dias_por_linea: {fija: 6, removible: 8, implanto: 9, otros: 7}, factor_prioridad: {normal: 1, alta: 0.85, urgente: 0.7},
    umbral_riesgo_horas: 18, umbral_incumplimiento_horas: 6, jornada_horas: 8, dias_habiles_semana: 5});
  await ajuste(c, config, 'produccion.capacidad', {estaciones: {
    escaneo: {capacidad_dia: 16, minutos_estandar: 18, espera_base_horas: 1.2, personal: 1, turno: 'Matutino'},
    recepcion: {capacidad_dia: 18, minutos_estandar: 12, espera_base_horas: 0.8, personal: 1, turno: 'Matutino'},
    diseno: {capacidad_dia: 9, minutos_estandar: 25, espera_base_horas: 4.8, personal: 2, turno: 'Mixto'},
    produccion: {capacidad_dia: 10, minutos_estandar: 55, espera_base_horas: 2.4, personal: 3, turno: 'Mixto'},
    acabado: {capacidad_dia: 12, minutos_estandar: 35, espera_base_horas: 1.9, personal: 2, turno: 'Vespertino'},
    calidad: {capacidad_dia: 14, minutos_estandar: 15, espera_base_horas: 1.1, personal: 1, turno: 'Mixto'},
    entrega: {capacidad_dia: 16, minutos_estandar: 10, espera_base_horas: 0.9, personal: 1, turno: 'Vespertino'}}});
  await ajuste(c, config, 'produccion.restricciones', {pesos: {utilizacion: 45, espera: 25, wip: 15, riesgo: 15}, saturacion: {normal: 60, alta: 85, saturada: 100}, meta_otd: 95});
  await ajuste(c, config, 'produccion.costos', {costo_demora_up_dia: 310, costo_hora_espera_wip: 42, margen_promedio_up: 540, costo_retrabajo_up: 420, costo_hora_restriccion: 1150});
  // Acciones de EJEMPLO tomadas del prototipo; el impacto es una estimación declarada por quien configura, no un cálculo.
  await ajuste(c, config, 'produccion.acciones_restriccion', {estaciones: {
    diseno: [
      {accion: 'Agregar diseñador temporal (turno vespertino) · ejemplo', tipo: 'elevar', esfuerzo: 'medio', impacto: '+6 UP/día (estimado)'},
      {accion: 'Priorizar unidades con riesgo de entrega antes que FIFO · ejemplo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null},
      {accion: 'Plantillas CAD para coronas unitarias · ejemplo', tipo: 'elevar', esfuerzo: 'alto', impacto: null}],
    produccion: [
      {accion: 'Lote de fresado nocturno sin supervisión · ejemplo', tipo: 'elevar', esfuerzo: 'medio', impacto: '+4 UP/día (estimado)'},
      {accion: 'Secuenciar por material para evitar cambios de disco · ejemplo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null}],
    acabado: [{accion: 'Reasignar técnico de Escaneo en horas valle · ejemplo', tipo: 'subordinar', esfuerzo: 'bajo', impacto: null}],
    calidad: [{accion: 'Inspección en origen para coronas unitarias · ejemplo', tipo: 'subordinar', esfuerzo: 'medio', impacto: null}],
    escaneo: [{accion: 'Ventanas de escaneo por clínica · ejemplo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null}],
    recepcion: [{accion: 'Checklist digital de recepción · ejemplo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null}],
    entrega: [{accion: 'Consolidar rutas por zona · ejemplo', tipo: 'explotar', esfuerzo: 'bajo', impacto: null}]}});
  await ajuste(c, config, 'calidad.no_conformidades', {exigir_causa: false, retrabajo_regresa_a_estacion: true, materiales_incompletos: 'advertir'});
  // Sin requisitos técnicos registrados (dato operativo pendiente): la receta estimada no es un mínimo obligatorio (D20).
  await ajuste(c, config, 'calidad.requisitos_tecnicos', {requisitos: []}, 'Sin requisitos técnicos registrados: el laboratorio los define (D20)');
  await ajuste(c, config, 'archivos.politica', {limites_mib: {png: 10, jpg: 10, jpeg: 10, webp: 10, pdf: 10, stl: 60, ply: 60, dcm: 60}, maximo_por_entidad: 20},
    'Escaneos (STL, PLY y DICOM) de hasta 60 MB: decisión de David del 2026-10-05');
  await ajuste(c, config, 'notificaciones.canales', {panel: true, correo: false, push: false});
  await ajuste(c, config, 'seguridad.privacidad', {retencion_anios: 3, anonimizar_pacientes: false, permitir_exportacion: true});
}
