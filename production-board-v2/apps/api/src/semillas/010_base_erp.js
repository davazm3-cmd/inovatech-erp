import {randomUUID} from 'node:crypto';
import {IDENTIDADES} from './identidades.js';
import {ADMIN_ID, FINANZAS_ID, sid, ajuste} from './_util.js';
import {ROLES, permisosAdministracion, permisosDeRol} from '../roles-propuestos.js';
import {crearReglasDeFabrica} from '../avisos-catalogo.js';
import {crearTerminacionesDeFabrica} from '../terminaciones-fabrica.js';
import {asegurarUsuarioSistema} from '../usuario-sistema.js';
import {AJUSTES_DE_FABRICA} from '../ajustes-fabrica.js';

// Semilla base del entorno de desarrollo: roles, personal, sedes, catálogos técnicos y configuración de EJEMPLO. Los roles
// salen de src/roles-propuestos.js (los mismos que propone la instalación real). En esta semilla nadie recibe «Pagos y costos»
// por defecto (David, 2026-12-08): Recepción ve Órdenes, Logística y Dentistas, nada de Finanzas ni Inventarios. Las pruebas que
// necesitan ese rol lo asignan al usuario que usan (el administrador del laboratorio puede dárselo a cualquiera, DEC-5).
export {PAGOS_Y_COSTOS, ROLES} from '../roles-propuestos.js';
// Quién recibe «Pagos y costos» en esta semilla (DEC-5): nadie. Hasta 2026-12-08 era la cuenta de Recepción; David lo quitó
// («Recepción debe ver Órdenes, Logística y Dentistas»; antecedente ACC-01 del laboratorio).
const CON_PAGOS_Y_COSTOS = [];

export async function sembrar(c, config) {
  const lab = config.labId;
  const todos = await permisosAdministracion(c);
  for (const [key, rol] of Object.entries(ROLES)) {
    const roleId = sid(`rol:${key}`);
    await c.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, roleId, rol.label]);
    for (const p of permisosDeRol(rol, todos)) {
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
  // AUD-121 (David, 2026-10-08; 078): la cuenta «Sistema (planificador)», como la crea la instalación real (no es un dato de ejemplo).
  await asegurarUsuarioSistema(c, lab);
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
    ['MEN-02', 'Raúl Pacheco · SINTÉTICO', 'Mensajero', ['mensajero'], [], 'sur', 'a0000000-0000-4000-8000-000000000012'],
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
      ['implante', 'Implantología', 'Restauraciones sobre implantes.'], ['barras', 'Barras', 'Barras sobre implantes (All on X).'],
      ['modelos', 'Modelos', 'Modelos impresos: minimodelo, unilateral o bilateral.']],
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

  // Reglas de avisos: una por tipo que emite el código, con su audiencia de fábrica (AUD-47: el mismo catálogo que usa la
  // instalación real, src/avisos-catalogo.js; las demás semillas ya no crean reglas). De EJEMPLO, la preferencia de correo
  // encendida en cinco tipos (canal correo: solo preferencia, este entorno no envía).
  await crearReglasDeFabrica(c, lab, {correo: ['orden.requiere_correccion', 'orden.entregada', 'calidad.rechazo', 'equipos.falla', 'finanzas.vencido']});
  // 219: las terminaciones cervicales de fábrica, las mismas de la instalación real (terminaciones-fabrica.js).
  await crearTerminacionesDeFabrica(c, lab);

  // Configuración de EJEMPLO SINTÉTICA (valores del prototipo); el laboratorio los confirma o cambia en Configuración.
  await ajuste(c, config, 'laboratorio.general', {nombre: 'Mancilla InovvaTech · ensayo sintético', razon_social: null, rfc: null});
  await ajuste(c, config, 'laboratorio.operacion', {moneda: 'MXN', dia_inicio_semana: 'lunes'});
  await ajuste(c, config, 'ordenes.folio', {prefijo: 'OT-', relleno: 4});
  await ajuste(c, config, 'identidad.marca', {color_primario: '#1a73e8', color_secundario: '#0f4c81', fuente: 'inter'});
  await ajuste(c, config, 'accesos.politica', {invitar_usuarios: true, verificacion_automatica: false});
  await ajuste(c, config, 'clientes.matriz', {activar_matriz: true});
  await ajuste(c, config, 'clientes.independientes', {permitir_independientes: true, portal_independientes: false});
  await ajuste(c, config, 'clientes.estados', AJUSTES_DE_FABRICA['clientes.estados']);
  await ajuste(c, config, 'comercial.precios', {redondeo: 'ninguno', mostrar_iva_incluido: false});
  // Ejemplo de desarrollo: el porcentaje real lo da el laboratorio (C2, sin valor de fábrica).
  await ajuste(c, config, 'comercial.pago_anticipado', {pct: 10});
  await ajuste(c, config, 'finanzas.credito', AJUSTES_DE_FABRICA['finanzas.credito']);
  await ajuste(c, config, 'produccion.tablero', {avance_automatico_al_liberar: true, permitir_devolucion: true, mostrar_entregadas: false, medir_tiempo_estacion: true});
  // PRO-08 (David, 2026-11-10): plazos de 5, 7 y 10 días para fija, removible e implanto; «otros» es ejemplo de desarrollo.
  await ajuste(c, config, 'produccion.plazos', {dias_por_linea: {fija: 5, removible: 7, implanto: 10, otros: 7}, factor_prioridad: {normal: 1, alta: 0.85},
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
  // CX-04: la instalación real (ajustes-fabrica.js) nace estricta; esta semilla de desarrollo queda permisiva a propósito porque
  // ~40 suites de API aprueban inspecciones sin materiales (con justificación) y abren no conformidades sin categoría.
  // Sin requisitos técnicos registrados (dato operativo pendiente): la receta estimada no es un mínimo obligatorio (D20).
  await ajuste(c, config, 'calidad.requisitos_tecnicos', {requisitos: []}, 'Sin requisitos técnicos registrados: el laboratorio los define (D20)');
  await ajuste(c, config, 'archivos.politica', {limites_mib: {png: 10, jpg: 10, jpeg: 10, webp: 10, pdf: 10, stl: 70, ply: 70, dcm: 70}, maximo_por_entidad: 20},
    'Escaneos (STL, PLY y DICOM) de hasta 70 MiB: decisión de David, 2026-10-22 (antes 60 MB, 2026-10-05)');
  await ajuste(c, config, 'notificaciones.canales', {panel: true, correo: false, push: false});
  await ajuste(c, config, 'seguridad.privacidad', {retencion_anios: 3, anonimizar_pacientes: false, permitir_exportacion: true});
}
