import {randomUUID, createHash} from 'node:crypto';
import {z} from 'zod';
import {ApiError, secret, digest} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {commandRunner} from '../commands.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, fail, audit, guarded, isoText, atText,
  cursorFor, page, cursorParam, limitParam, AT, ID, KEY, percent, currentSettings, requireSettings, preautorizar, requireAny} from '../comun.js';
import {ambito} from '../ajustes/index.js';
import {REGLA_AUTOCONCESION, reglaAutoconcesion} from '../manual-payment-grants.js';
import {registrarRutasPlanificador} from '../planificador.js';
import {CAPTURA_CATALOGOS,guardarCatalogoCaptura,registrarHistoriaCatalogosCaptura} from '../dominio/captura-catalogos-config.js';
import {TEXTO_V317} from '../customer-access.js';

// Configuración (fase 1): usuarios e invitaciones, roles, personal operativo, sedes, catálogos técnicos, reglas de aviso,
// auditoría, segmentos, listas de precios y precios. La configuración versionada por ámbito vive en modulos/ajustes.js
// (aquí solo se añade la lectura del payload de una versión anterior) y el checklist en modulos/calidad.js.
// Reglas:
//  - Autoridad del servidor: lectura con permisos de alcance laboratorio; toda escritura por commandRoute.
//  - users, roles, user_roles y role_permissions siguen protegidas: solo cambian con las funciones SECURITY DEFINER de 020
//    (corregidas en 031), que repiten en la base la autoridad (configuracion.usuarios), prohíben la automodificación y
//    nunca conceden configuracion.usuarios (solo lo concede el propietario).
//  - Datos maestros con revisión optimista (expected_revision → 409 REVISION_CAMBIO); bajas lógicas (active=false),
//    nunca borrados. Los códigos son identidad estable: no se editan.
//  - Importes (precios) como texto y en numeric de PostgreSQL; solo los ve quien tiene economía (finanzas.leer u
//    ordenes.economia), igual que el resto del tablero.
const LEER = ['configuracion.leer'];
const GESTIONAR = ['configuracion.gestionar'];
const ACCESOS_LEER = ['configuracion.leer', 'configuracion.usuarios'];
const ACCESOS = ['configuracion.usuarios'];
const AUDITORIA = ['auditoria.leer'];
const ECONOMIA = ['finanzas.leer', 'ordenes.economia'];
// AUD-107 (David, 2026-10-08; migración 075): permiso propio para apagar la regla de autoconcesión de la facultad de pago manual.
const POLITICA_PAGOS_MANUALES = 'finanzas.politica_pagos_manuales';
const COMERCIAL_LEER = ['configuracion.leer', 'finanzas.leer', 'dentistas.leer', 'ordenes.revisar'];
// Copia de public.protected_permissions() (020), que el runtime no puede ejecutar. Solo se usa para PRESENTAR; la base
// vuelve a imponerlo en cada función controlada.
const PROTEGIDOS = ['configuracion.usuarios'];
const ROLES_OPERATIVOS = ['tecnico', 'inspector', 'mensajero', 'almacenista', 'mantenimiento', 'coordinador', 'recepcion', 'administrativo'];
const ESPECIALIDADES = ['fija', 'removible', 'implante', 'ortodoncia', 'guardas', 'servicios'];

// Catálogos técnicos administrables desde Configuración (tech_catalog_items). Cada catálogo declara quién lo lee y quién lo
// edita; los módulos dueños conservan su permiso de configuración.
export const CATALOGOS = Object.freeze({
  ...CAPTURA_CATALOGOS,
  tipos_trabajo: {titulo: 'Tipos de trabajo', leer: LEER, escribir: GESTIONAR},
  materiales: {titulo: 'Materiales', leer: [...LEER, 'inventario.leer'], escribir: GESTIONAR},
  colores: {titulo: 'Colores dentales', leer: LEER, escribir: GESTIONAR},
  unidades: {titulo: 'Unidades de medida', leer: [...LEER, 'inventario.leer'], escribir: [...GESTIONAR, 'inventario.configurar']},
  zonas: {titulo: 'Zonas de entrega', leer: [...LEER, 'logistica.leer'], escribir: [...GESTIONAR, 'logistica.configurar']},
  categorias_nc: {titulo: 'Categorías de no conformidad', leer: [...LEER, 'calidad.leer'], escribir: [...GESTIONAR, 'calidad.configurar']},
  causas_retorno: {titulo: 'Causas de regreso de estación', leer: [...LEER, 'produccion.leer'], escribir: [...GESTIONAR, 'produccion.configurar']},
  motivos_merma: {titulo: 'Motivos de merma', leer: [...LEER, 'inventario.leer'], escribir: [...GESTIONAR, 'inventario.configurar']},
  // D20 (E5-2): el consumo superior a lo estimado por la receta exige uno de estos motivos.
  // Configuración de Producción: la hoja de consumo recibe los motivos por /inventario/catalogos.
  motivos_consumo_adicional: {titulo: 'Motivos de consumo superior a lo estimado', leer: [...LEER, 'produccion.leer'],
    escribir: [...GESTIONAR, 'produccion.configurar']},
  tipos_gestion_cobranza: {titulo: 'Tipos de gestión de cobranza', leer: [...LEER, 'finanzas.leer'], escribir: [...GESTIONAR, 'finanzas.configurar']},
  tipos_archivo_cliente: {titulo: 'Tipos de archivo de cliente', leer: [...LEER, 'dentistas.leer'], escribir: [...GESTIONAR, 'dentistas.gestionar']},
  // Fase 2: catálogos de Equipos (027) y Logística (incidencias de entrega).
  tipos_equipo: {titulo: 'Tipos de equipo', leer: [...LEER, 'equipos.leer'], escribir: [...GESTIONAR, 'equipos.configurar']},
  incidencias_logistica: {titulo: 'Tipos de incidencia de entrega', leer: [...LEER, 'logistica.leer'], escribir: [...GESTIONAR, 'logistica.configurar']},
  // Fase 3: categorías de artículos de Inventarios (026; las valida el alta de artículos y de solicitudes de compra).
  categorias_inventario: {titulo: 'Categorías de inventario', leer: [...LEER, 'inventario.leer'], escribir: [...GESTIONAR, 'inventario.configurar']},
});

const puede = (auth, permisos) => permisos.some(p => labScope(auth, p));

// ── Importes en la bitácora (AUD-03, David 2026-10-06; H-07, SEG-01, REQ-11; AUD-40, 2026-10-07) ──────────────────────
// La bitácora muestra cada importe solo a quien ya lo ve en su módulo: quién, qué y cuándo siguen visibles con
// auditoria.leer, pero las claves de dinero o costo de `data` se retiran, en cualquier nivel (objetos y listas), si quien
// lee no tiene el permiso del módulo. La entrada lo dice en `data.importes_ocultos` (sin el valor). Las reglas nombran
// las claves que cada módulo escribe hoy con audit(); la última es una red para módulos futuros.
const PAGOS_Y_COSTOS = 'requiere «Pagos y costos»';
const CLAVE_COSTO = /(^|_)(cost|costs|costo|costos)(_|$)/;
// AUD-40 (David, 2026-10-07; R18): otra excepción acotada de DEC-5, como AUD-21. Los precios de compra de Inventarios (el de cada
// cotización de una solicitud y los capturados en una OC) los ve también quien tiene el permiso de cuentas por pagar: es el
// precio de lo que paga, el mismo que ve en Finanzas › Compras y CxP. Los demás costos (la referencia de los artículos, los
// lotes, la valuación) siguen solo con el permiso de costos.
const PRECIOS_COMPRA = e => e.module === 'inventarios' && ['solicitud_compra', 'orden_compra'].includes(e.entity);
const SIN_IMPORTE = new Set(['without_cost', 'con_importe', 'amount_source']);
const DINERO_GENERICO = new Set(['amount', 'importe', 'importes', 'monto', 'montos', 'precio', 'price', 'unit_price', 'saldo', 'balance', 'tarifa', 'pagado']);
const IMPORTES_BITACORA = Object.freeze([
  // Nómina y destajo: con «Pagos y costos» (nomina.leer), DEC-5.
  {aplica: e => e.module === 'nomina' || e.module === 'destajo', permisos: ['nomina.leer'], requiere: PAGOS_Y_COSTOS,
    clave: k => DINERO_GENERICO.has(k) || k === 'total'},
  // Costos (inventario): con el permiso de costos. Equipos tiene su propia regla.
  {aplica: e => e.module !== 'equipos' && !PRECIOS_COMPRA(e), permisos: ['inventario.costos'], requiere: PAGOS_Y_COSTOS,
    clave: k => CLAVE_COSTO.test(k) || k === 'fingerprint'},
  // Precios de compra (solicitudes y OC): con el permiso de costos o con el de cuentas por pagar (AUD-40).
  {aplica: PRECIOS_COMPRA, permisos: ['inventario.costos', 'finanzas.cxp'], requiere: 'requiere «Pagos y costos» o el permiso de cuentas por pagar',
    clave: k => CLAVE_COSTO.test(k) || k === 'fingerprint'},
  // Finanzas (cobranza, pagos, notas, CxP): con la lectura de Finanzas.
  {aplica: e => e.module === 'finanzas', permisos: ['finanzas.leer'], requiere: 'requiere ver Finanzas',
    clave: k => DINERO_GENERICO.has(k) || ['applied', 'unapplied', 'promise_amount', 'total'].includes(k)},
  // Caja de Logística: con el permiso de caja (o la lectura de Finanzas), como /logistica/caja.
  {aplica: e => e.module === 'logistica', permisos: ['logistica.caja', 'finanzas.leer'], requiere: 'requiere la Caja de Logística',
    clave: k => DINERO_GENERICO.has(k) || ['declarado', 'contado', 'diferencia'].includes(k)},
  // Importes de las órdenes (aprobación, cancelación con nota de crédito): con la economía de las órdenes.
  {aplica: e => e.module === 'ordenes' || e.module === 'produccion', permisos: ECONOMIA, requiere: 'requiere ver la economía de las órdenes',
    clave: k => DINERO_GENERICO.has(k)},
  // Precios de lista (Configuración › Precios): con economía, como la lectura de precios.
  {aplica: e => e.module === 'configuracion' && e.entity === 'lista_precios', permisos: ECONOMIA, requiere: 'requiere ver la economía de las órdenes',
    clave: k => ['antes', 'despues', 'price', 'precio'].includes(k)},
  // Equipos: importes con finanzas.leer o finanzas.activos (como el módulo).
  {aplica: e => e.module === 'equipos', permisos: ['finanzas.leer', 'finanzas.activos'], requiere: 'requiere ver los importes de Equipos',
    clave: k => DINERO_GENERICO.has(k) || CLAVE_COSTO.test(k)},
  // Red para módulos sin regla propia: cualquier importe con la lectura de Finanzas.
  {aplica: e => !['nomina', 'destajo', 'finanzas', 'logistica', 'ordenes', 'produccion', 'equipos'].includes(e.module),
    permisos: ['finanzas.leer'], requiere: 'requiere ver Finanzas', clave: k => DINERO_GENERICO.has(k)},
]);
function retirarClaves(valor, esOculta, ocultas) {
  if (Array.isArray(valor)) return valor.map(v => retirarClaves(v, esOculta, ocultas));
  if (!valor || typeof valor !== 'object') return valor;
  const out = {};
  for (const [k, v] of Object.entries(valor)) {
    if (!SIN_IMPORTE.has(k) && esOculta(k)) {ocultas.add(k); continue;}
    out[k] = retirarClaves(v, esOculta, ocultas);
  }
  return out;
}
// Proyección de una entrada para quien lee: data sin los importes que no ve; `importes_ocultos` dice qué falta y por qué.
export function proyectarBitacora(entrada, auth) {
  const reglas = IMPORTES_BITACORA.filter(r => r.aplica(entrada) && !puede(auth, r.permisos));
  if (!reglas.length || !entrada.data || typeof entrada.data !== 'object') return entrada;
  const ocultas = new Set(), motivos = new Set();
  const esOculta = k => {
    const r = reglas.find(x => x.clave(k));
    if (r) motivos.add(r.requiere);
    return Boolean(r);
  };
  const data = retirarClaves(entrada.data, esOculta, ocultas);
  if (ocultas.size) data.importes_ocultos = `${[...ocultas].sort().join(', ')}: ${[...motivos].join('; ')}`;
  return {...entrada, data};
}
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}$/;
const nulo = max => z.string().trim().max(max).nullable().optional().default(null).transform(v => (v === '' ? null : v));
const correoNulo = max => nulo(max).refine(v => v === null || EMAIL.test(v), 'correo inválido');
const idParam = z.strictObject({id: uuid});
const unicos = arr => new Set(arr).size === arr.length;
const permisoCodigo = z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/).max(80);
// Precio de lista: numeric(14,2) ≥ 0 (restricción de 021). Texto con hasta 12 enteros y 2 decimales, sin signo.
const precio = z.string().max(15).regex(/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/);
const like = v => (v ? `%${v.replace(/[\\%_]/g, m => `\\${m}`)}%` : null);
const DB = {
  '23505': [409, 'CODIGO_DUPLICADO', 'ya existe un registro con ese código'],
  '23503': [422, 'REFERENCIA_INEXISTENTE', 'la referencia indicada no existe'],
  '23514': [422, 'DATOS_INVALIDOS', 'valor fuera de las reglas del registro'],
};

// Errores de las funciones controladas de 020 (RAISE EXCEPTION con el código al inicio del mensaje).
const CODIGOS_BD = {NO_AUTORIZADO: 403, AUTOMODIFICACION_NO_PERMITIDA: 403, PERMISO_PROTEGIDO: 403, ROL_NO_ADMINISTRABLE: 403,
  USUARIO_INEXISTENTE: 404, ROL_INEXISTENTE: 404, PERMISO_INEXISTENTE: 422, DATOS_INVALIDOS: 422,
  INVITACION_INEXISTENTE: 404, INVITACION_NO_PENDIENTE: 409, INVITACION_INVALIDA: 422,
  NO_ENCONTRADO: 404, ROL_INVALIDO: 422, DENTISTA_INVALIDO: 422, ALCANCE_INVALIDO: 422, OPCION_NO_DISPONIBLE: 422,
  // AUD-121 (078): la cuenta del sistema no se reactiva ni recibe roles (guard_system_user, guard_system_user_link).
  USUARIO_SISTEMA: 409};
async function controlada(fn) {
  try {return await fn();} catch (e) {
    const m = e?.code === 'P0001' ? /^([A-Z_]+): ?([\s\S]*)$/.exec(String(e.message)) : null;
    // V-317 (decisión de David, 2026-10-21): el alta en el portal de un independiente con el portal apagado usa su texto.
    if (m && m[1] === 'OPCION_NO_DISPONIBLE' && m[2].startsWith('portal independiente apagado')) throw new ApiError(422, m[1], TEXTO_V317);
    if (m && CODIGOS_BD[m[1]]) throw new ApiError(CODIGOS_BD[m[1]], m[1], `${m[1]}: ${m[2]}`);
    throw e;
  }
}

// Firma de un rol (etiqueta + permisos con alcance): concurrencia optimista sin columna de revisión en `roles`.
function firmaRol(label, permisos) {
  const lista = permisos.map(p => `${p.permission}:${p.scope}:${p.dentist_id ?? ''}`).sort();
  return createHash('sha256').update(JSON.stringify([label, lista])).digest('hex').slice(0, 24);
}

export async function registrar({app, pool, config}) {
  await registrarHistoriaCatalogosCaptura({app,pool,config});
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  // AUD-100: ajuste y ejecuciones del planificador (Configuración › Notificaciones › Planificador).
  registrarRutasPlanificador({app, read, command, config});
  const lab = config.labId;

  // ── Configuración versionada: payload de una versión (consulta, comparación o «restaurar» como versión nueva) ───────
  read('/api/v1/configuracion/ambitos/:scope/versiones/:revision', null, async (c, req, auth) => {
    const p = parse(z.strictObject({scope: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/).max(80), revision: z.string().regex(/^[1-9][0-9]{0,17}$/)}), req.params);
    const def = ambito(p.scope);
    if (!def || !puede(auth, def.leer)) throw new ApiError(403, 'NO_AUTORIZADO');
    const v = (await c.query(`SELECT v.revision::text AS revision,v.payload,v.reason,${isoText('v.created_at')} AS created_at,u.display_name AS actor
      FROM settings_versions v JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id) WHERE v.laboratory_id=$1 AND v.scope=$2 AND v.revision=$3`,
    [lab, p.scope, p.revision])).rows[0];
    if (!v) throw new ApiError(404, 'NO_ENCONTRADO');
    return {scope: p.scope, ...v};
  });

  // ── Usuarios ──────────────────────────────────────────────────────────────────────────────────────────────────────
  // AUD-121 (David, 2026-10-08; 078): la cuenta «Sistema (planificador)» (users.system_kind) no aparece en Usuarios, ni en su
  // resumen, ni entre las cuentas que se vinculan a una ficha de Personal. Los demás selectores de personas ya la dejan fuera:
  // está inactiva y no tiene roles ni permisos.
  const usuariosQuery = z.strictObject({q: z.string().trim().max(120).optional(), estado: z.enum(['activos', 'suspendidos', 'todos']).optional().default('todos'),
    rol: uuid.optional(), cursor: cursorParam, limit: limitParam(200, 100)});
  read('/api/v1/configuracion/usuarios', ACCESOS_LEER, async (c, req, auth) => {
    const q = parse(usuariosQuery, req.query ?? {});
    const codec = cursorFor({route: 'cfg-usuarios', q: q.q || null, estado: q.estado, rol: q.rol});
    const after = codec.decode(q.cursor, [KEY, ID]);
    const rows = (await c.query(`SELECT u.id,u.display_name,u.active,u.auth_revision::text AS auth_revision,lower(u.display_name) AS k_name,
        p.position,p.contact_email,
        (SELECT ${isoText('max(s.last_seen_at)')} FROM sessions s WHERE s.laboratory_id=u.laboratory_id AND s.user_id=u.id) AS last_seen_at,
        EXISTS(SELECT 1 FROM user_identities i WHERE i.laboratory_id=u.laboratory_id AND i.user_id=u.id) AS identidad_vinculada,
        coalesce((SELECT json_agg(json_build_object('id',r.id,'label',r.label) ORDER BY r.label) FROM user_roles ur
          JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id) WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id),'[]'::json) AS roles,
        (EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id AND g.permission=ANY($8::text[]))
          OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
            WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission=ANY($8::text[]))) AS administra_accesos,
        sm.employee_code AS personal_codigo,
        (SELECT json_build_object('context_id',ctx.id,'active',ctx.active) FROM order_contexts ctx
          WHERE ctx.laboratory_id=u.laboratory_id AND ctx.user_id=u.id AND ctx.kind='lab_staff'
            AND ctx.customer_id IS NULL AND ctx.capture_duty='reception') AS recepcion_global
      FROM users u LEFT JOIN user_profiles p ON (p.laboratory_id,p.user_id)=(u.laboratory_id,u.id)
      LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.user_id)=(u.laboratory_id,u.id)
      WHERE u.laboratory_id=$1 AND u.system_kind IS NULL
        AND ($2::text IS NULL OR u.display_name ILIKE $2 OR p.contact_email ILIKE $2)
        AND ($3::text='todos' OR ($3='activos' AND u.active) OR ($3='suspendidos' AND NOT u.active))
        AND ($4::uuid IS NULL OR EXISTS(SELECT 1 FROM user_roles x WHERE x.laboratory_id=u.laboratory_id AND x.user_id=u.id AND x.role_id=$4))
        AND ($5::text IS NULL OR (lower(u.display_name),u.id)>($5::text,$6::uuid))
      ORDER BY lower(u.display_name),u.id LIMIT $7`,
    [lab, like(q.q), q.estado, q.rol ?? null, after?.[0] ?? null, after?.[1] ?? null, q.limit + 1, PROTEGIDOS])).rows;
    const resumen = (await c.query(`SELECT count(*)::text AS total,count(*) FILTER (WHERE active)::text AS activos,count(*) FILTER (WHERE NOT active)::text AS suspendidos
      FROM users WHERE laboratory_id=$1 AND system_kind IS NULL`, [lab])).rows[0];
    return {...page(rows, q.limit, codec, r => [r.k_name, r.id], ['k_name']), resumen, actor_id: auth.user_id, puede_gestionar: puede(auth, ACCESOS)};
  });

  command('/api/v1/configuracion/usuarios/:id/estado', {
    name: 'cambiarEstadoUsuario', params: idParam, permissions: ACCESOS,
    schema: z.strictObject({activo: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), user_id: z.string(), activo: z.boolean(), changed: z.boolean(), revoked_sessions: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const r = (await controlada(() => c.query('SELECT changed,revoked_sessions FROM admin_set_user_active($1,$2,$3,$4)', [auth.user_id, key, params.id, body.activo]))).rows[0];
      return {status: 200, result: {operation_id: key, user_id: params.id, activo: body.activo, changed: r.changed, revoked_sessions: String(r.revoked_sessions)}};
    },
  });

  command('/api/v1/configuracion/usuarios/:id/roles', {
    name: 'asignarRol', params: idParam, permissions: ACCESOS,
    schema: z.strictObject({role_id: uuid, miembro: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), user_id: z.string(), role_id: z.string(), miembro: z.boolean(), changed: z.boolean(), auth_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const r = (await controlada(() => c.query('SELECT changed,auth_revision::text AS auth_revision FROM admin_set_role_membership($1,$2,$3,$4,$5)',
        [auth.user_id, key, params.id, body.role_id, body.miembro]))).rows[0];
      return {status: 200, result: {operation_id: key, user_id: params.id, role_id: body.role_id, miembro: body.miembro, changed: r.changed, auth_revision: r.auth_revision}};
    },
  });

  // CA-027: la asignación explícita del contexto global es independiente del rol ordenes.crear.
  command('/api/v1/configuracion/usuarios/:id/recepcion-global', {
    name: 'asignarRecepcionGlobal', params: idParam, permissions: ACCESOS,
    schema: z.strictObject({active: z.boolean(), reason: z.string().trim().min(1).max(500)}),
    receipt: receiptFrom({operation_id: uuid, user_id: uuid, context_id: uuid.nullable(), active: z.boolean(), changed: z.boolean()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const row = (await controlada(() => c.query(
        'SELECT context_id,changed,active FROM admin_set_global_reception($1,$2,$3,$4,$5)',
        [auth.user_id,key,params.id,body.active,body.reason]))).rows[0];
      return {status: 200, result: {operation_id: key, user_id: params.id, ...row}};
    },
  });

  // ── Invitaciones (AUD-18, H-03): Administración invita y el sistema da un CÓDIGO de un solo uso (vence a las 72 h) que
  //    Administración entrega a mano (no hay correo autorizado). La persona abre /auth/invitacion#<código>, entra con su
  //    cuenta del proveedor de identidad y el callback la vincula con accept_user_invitation (057): usuario, identidad,
  //    roles de la invitación, invitación «vinculada» y bitácora. La base guarda solo la huella del código. ──────────────
  read('/api/v1/configuracion/invitaciones', ACCESOS_LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['pendiente', 'cancelada', 'vinculada', 'todas']).optional().default('pendiente')}), req.query ?? {});
    const items = (await c.query(`SELECT i.id,i.email,i.display_name,i.status,i.proposed_global_reception AS recepcion_global,${isoText('i.created_at')} AS created_at,${isoText('i.cancelled_at')} AS cancelled_at,
        inv.display_name AS invited_by,can.display_name AS cancelled_by,i.linked_user_id,lu.display_name AS linked_user,${isoText('i.linked_at')} AS linked_at,
        ${isoText('i.code_expires_at')} AS code_expires_at,coalesce(i.status='pendiente' AND i.code_expires_at>clock_timestamp(),false) AS codigo_vigente,
        coalesce((SELECT json_agg(json_build_object('id',r.id,'label',r.label) ORDER BY r.label) FROM roles r
          WHERE r.laboratory_id=i.laboratory_id AND r.id=ANY(i.proposed_role_ids)),'[]'::json) AS roles
      FROM user_invitations i JOIN users inv ON (inv.laboratory_id,inv.id)=(i.laboratory_id,i.invited_by)
      LEFT JOIN users can ON (can.laboratory_id,can.id)=(i.laboratory_id,i.cancelled_by)
      LEFT JOIN users lu ON (lu.laboratory_id,lu.id)=(i.laboratory_id,i.linked_user_id)
      WHERE i.laboratory_id=$1 AND ($2::text='todas' OR i.status=$2) ORDER BY i.created_at DESC,i.id LIMIT 200`, [lab, q.estado])).rows;
    const politica = (await currentSettings(c, config, 'accesos.politica'))?.payload ?? null;
    return {items, politica: {configurada: Boolean(politica), invitar_usuarios: politica?.invitar_usuarios ?? null}, puede_gestionar: puede(auth, ACCESOS),
      vigencia_codigo_horas: '72'};
  });

  // Comandos que entregan un código: el código viaja SOLO en la respuesta de la ejecución que lo generó. El resultado
  // guardado de la operación (el que se reproduce si se repite la clave de idempotencia) no lo contiene y la base solo
  // guarda su huella; una repetición o una respuesta perdida no lo vuelven a mostrar: se genera uno nuevo.
  const runCommand = commandRunner(pool, config);
  const invitacionReceipt = receiptFrom({operation_id: z.string(), invitation_id: z.string(), status: z.string(), vence_en: z.string()});
  function comandoConCodigo(path, {name, schema, params: paramsSchema = z.strictObject({}), execute}) {
    app.post(path, async (req, reply) => {
      await preautorizar(pool, config, req, ACCESOS);
      const params = parse(paramsSchema, req.params ?? {}), body = parse(schema, req.body), key = parse(uuid, req.headers['idempotency-key']);
      let entregado = null;
      return runCommand({req, reply, name, key, body: {params, body},
        receipt: r => {
          const base = invitacionReceipt(r);
          return entregado && !base.code && base.invitation_id === entregado.invitation_id ? {...base, codigo: entregado.codigo, enlace: entregado.enlace} : base;
        },
        authorize: async ({auth}) => requireAny(auth, ...ACCESOS),
        execute: async ctx => {
          const codigo = secret();
          const out = await execute({...ctx, params, body, huella: digest(codigo)});
          entregado = {invitation_id: out.result.invitation_id, codigo, enlace: `${config.origin}/auth/invitacion#${codigo}`};
          return out;
        },
      });
    });
  }
  const emitirCodigo = async (c, auth, key, invitationId, huella) => {
    const r = (await controlada(() => c.query('SELECT vence_en FROM admin_issue_invitation_code($1,$2,$3,$4)', [auth.user_id, key, invitationId, huella]))).rows[0];
    return new Date(r.vence_en).toISOString();
  };

  comandoConCodigo('/api/v1/configuracion/invitaciones', {
    name: 'invitarUsuario',
    schema: z.strictObject({email: z.string().trim().max(255).regex(EMAIL), display_name: shortText(160), role_ids: z.array(uuid).max(20).optional().default([]),
      recepcion_global: z.boolean().optional().default(false),
      portal: z.strictObject({customer_id: uuid, kind: z.enum(['clinic_admin','clinic_dentist','clinic_staff','independent_dentist']),
        dentist_id: uuid.nullable().default(null), dentist_ids: z.array(uuid).max(100).default([]), branch_ids: z.array(uuid).max(100).default([]),
        dentist_restricted: z.boolean().default(false), branch_restricted: z.boolean().default(false), reason: shortText(500)}).nullable().optional().default(null)})
      .refine(v => unicos(v.role_ids), 'roles repetidos'),
    execute: async ({client: c, auth, key, body, huella}) => {
      // Política de acceso del laboratorio (configuración versionada): sin versión vigente no se invita.
      const politica = (await requireSettings(c, config, 'accesos.politica')).payload;
      if (politica.invitar_usuarios !== true) fail(409, 'INVITACIONES_DESHABILITADAS', 'la política de acceso no permite invitar usuarios');
      if (body.role_ids.length) {
        const roles = (await c.query(`SELECT r.id,EXISTS(SELECT 1 FROM role_permissions p WHERE p.laboratory_id=r.laboratory_id AND p.role_id=r.id
            AND (p.permission=ANY($3::text[]) OR p.scope<>'laboratorio')) AS restringido
          FROM roles r WHERE r.laboratory_id=$1 AND r.id=ANY($2::uuid[])`, [lab, body.role_ids, PROTEGIDOS])).rows;
        if (roles.length !== body.role_ids.length) fail(422, 'ROL_INEXISTENTE', 'algún rol propuesto no existe');
        if (roles.some(r => r.restringido)) fail(403, 'PERMISO_PROTEGIDO', 'un rol propuesto incluye permisos que solo concede el propietario');
      }
      // CA-027 (188): la recepción global se propone como los roles y se activa al aceptar; nunca en una cuenta del portal.
      if (body.portal && body.recepcion_global) fail(403, 'PERMISO_PROTEGIDO', 'una cuenta del portal no recibe la recepción global');
      const id = randomUUID();
      await guarded({user_invitations_pending_email: [409, 'INVITACION_DUPLICADA', 'ya hay una invitación pendiente para ese correo'], ...DB},
        () => c.query('INSERT INTO user_invitations(laboratory_id,id,email,display_name,proposed_role_ids,invited_by,operation_id,proposed_global_reception) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [lab, id, body.email, body.display_name, body.role_ids, auth.user_id, key, body.recepcion_global]));
      if (body.portal) {
        if (body.role_ids.length) fail(403, 'PERMISO_PROTEGIDO', 'una cuenta del portal no recibe roles internos');
        const p = body.portal;
        await controlada(() => c.query('SELECT capture_prepare_portal_invitation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [auth.user_id,key,id,randomUUID(),p.customer_id,p.kind,p.dentist_id,p.dentist_ids,p.branch_ids,p.dentist_restricted,p.branch_restricted,p.reason]));
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'invitacion', entityId: id, action: 'usuario_invitado',
        data: {roles_propuestos: String(body.role_ids.length), recepcion_global: String(body.recepcion_global)}});
      const vence = await emitirCodigo(c, auth, key, id, huella);
      return {status: 201, result: {operation_id: key, invitation_id: id, status: 'pendiente', vence_en: vence}};
    },
  });

  // Código nuevo para una invitación pendiente (el anterior deja de servir): respuesta perdida, código vencido o entregado
  // a quien no era.
  comandoConCodigo('/api/v1/configuracion/invitaciones/:id/codigo', {
    name: 'renovarCodigoInvitacion', params: idParam, schema: z.strictObject({}),
    execute: async ({client: c, auth, key, params, huella}) => {
      const vence = await emitirCodigo(c, auth, key, params.id, huella);
      return {status: 200, result: {operation_id: key, invitation_id: params.id, status: 'pendiente', vence_en: vence}};
    },
  });

  command('/api/v1/configuracion/invitaciones/:id/cancelacion', {
    name: 'cancelarInvitacion', params: idParam, permissions: ACCESOS, schema: z.strictObject({}),
    receipt: receiptFrom({operation_id: z.string(), invitation_id: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params}) => {
      const cur = (await c.query('SELECT status FROM user_invitations WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.status !== 'pendiente') fail(409, 'INVITACION_NO_PENDIENTE', `la invitación está ${cur.status}`);
      await c.query("UPDATE user_invitations SET status='cancelada',cancelled_at=clock_timestamp(),cancelled_by=$3 WHERE laboratory_id=$1 AND id=$2", [lab, params.id, auth.user_id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'invitacion', entityId: params.id, action: 'invitacion_cancelada'});
      return {status: 200, result: {operation_id: key, invitation_id: params.id, status: 'cancelada'}};
    },
  });

  // ── Roles y permisos ──────────────────────────────────────────────────────────────────────────────────────────────
  async function rolesDetalle(c) {
    return (await c.query(`SELECT r.id,r.label,
        coalesce((SELECT json_agg(json_build_object('permission',p.permission,'scope',p.scope,'dentist_id',p.dentist_id) ORDER BY p.permission,p.scope)
          FROM role_permissions p WHERE p.laboratory_id=r.laboratory_id AND p.role_id=r.id),'[]'::json) AS permisos,
        coalesce((SELECT json_agg(json_build_object('user_id',u.id,'display_name',u.display_name,'active',u.active) ORDER BY u.display_name)
          FROM user_roles ur JOIN users u ON (u.laboratory_id,u.id)=(ur.laboratory_id,ur.user_id) WHERE ur.laboratory_id=r.laboratory_id AND ur.role_id=r.id),'[]'::json) AS miembros
      FROM roles r WHERE r.laboratory_id=$1 ORDER BY r.label,r.id`, [lab])).rows;
  }
  read('/api/v1/configuracion/roles', ACCESOS_LEER, async (c, req, auth) => {
    const roles = await rolesDetalle(c);
    const permisos = (await c.query('SELECT code FROM permissions ORDER BY code')).rows.map(r => r.code);
    // AUD-111: concesiones directas de alcance laboratorio por persona (aviso de «Política de conteos» y «Ajustar inventario»).
    const directos = (await c.query(`SELECT g.user_id,u.display_name,array_agg(DISTINCT g.permission ORDER BY g.permission) AS permisos
      FROM user_grants g JOIN users u ON (u.laboratory_id,u.id)=(g.laboratory_id,g.user_id)
      WHERE g.laboratory_id=$1 AND g.scope='laboratorio' GROUP BY g.user_id,u.display_name ORDER BY u.display_name,g.user_id`, [lab])).rows;
    const items = roles.map(r => {
      const labPerms = r.permisos.filter(p => p.scope === 'laboratorio').map(p => p.permission);
      const otros = r.permisos.length - labPerms.length;
      const protegido = labPerms.some(p => PROTEGIDOS.includes(p));
      const miembro = r.miembros.some(m => m.user_id === auth.user_id);
      const motivo = protegido ? 'PERMISO_PROTEGIDO' : otros ? 'ALCANCE_NO_LABORATORIO' : miembro ? 'MIEMBRO_PROPIO' : null;
      return {id: r.id, label: r.label, permisos: labPerms, otros_alcances: String(otros), miembros: r.miembros,
        administrable: !motivo, motivo_no_administrable: motivo, asignable: !protegido && !otros, firma: firmaRol(r.label, r.permisos)};
    });
    return {items, permisos: permisos.map(code => ({code, protegido: PROTEGIDOS.includes(code)})), directos, actor_id: auth.user_id, puede_gestionar: puede(auth, ACCESOS)};
  });

  // Serializa las definiciones de roles (operación poco frecuente) para que la firma y la etiqueta única se comprueben
  // sin carreras: el runtime no puede bloquear filas de `roles` (solo tiene SELECT).
  const bloqueoRoles = c => c.query("SELECT pg_advisory_xact_lock(hashtext('configuracion.roles'))");
  async function etiquetaLibre(c, label, exceptId) {
    const dup = await c.query('SELECT 1 FROM roles WHERE laboratory_id=$1 AND lower(btrim(label))=lower(btrim($2)) AND ($3::uuid IS NULL OR id<>$3)', [lab, label, exceptId]);
    if (dup.rowCount) fail(409, 'ROL_DUPLICADO', 'ya existe un rol con esa etiqueta');
  }
  const rolSchema = {label: shortText(80), permisos: z.array(permisoCodigo).max(200)};
  const rolReceipt = receiptFrom({operation_id: z.string(), role_id: z.string(), created: z.boolean(), members: z.string()});

  command('/api/v1/configuracion/roles', {
    name: 'definirRol', permissions: ACCESOS,
    schema: z.strictObject(rolSchema).refine(v => unicos(v.permisos), 'permisos repetidos'),
    receipt: rolReceipt,
    execute: async ({client: c, auth, key, body}) => {
      await bloqueoRoles(c);
      await etiquetaLibre(c, body.label, null);
      const id = randomUUID();
      const r = (await controlada(() => c.query('SELECT created,members FROM admin_define_role($1,$2,$3,$4,$5::text[])', [auth.user_id, key, id, body.label, body.permisos]))).rows[0];
      return {status: 201, result: {operation_id: key, role_id: id, created: r.created, members: String(r.members)}};
    },
  });

  command('/api/v1/configuracion/roles/:id', {
    name: 'definirRol', params: idParam, permissions: ACCESOS,
    schema: z.strictObject({expected_firma: z.string().regex(/^[0-9a-f]{24}$/), ...rolSchema}).refine(v => unicos(v.permisos), 'permisos repetidos'),
    receipt: rolReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      await bloqueoRoles(c);
      const actual = (await rolesDetalle(c)).find(r => r.id === params.id);
      // Sin este 404 la función controlada CREARÍA un rol con el id de la ruta.
      if (!actual) fail(404, 'NO_ENCONTRADO');
      if (firmaRol(actual.label, actual.permisos) !== body.expected_firma) fail(409, 'REVISION_CAMBIO', 'el rol cambió; recargue antes de guardar');
      await etiquetaLibre(c, body.label, params.id);
      const r = (await controlada(() => c.query('SELECT created,members FROM admin_define_role($1,$2,$3,$4,$5::text[])', [auth.user_id, key, params.id, body.label, body.permisos]))).rows[0];
      return {status: 200, result: {operation_id: key, role_id: params.id, created: r.created, members: String(r.members)}};
    },
  });

  // ── Personal operativo (staff_members): personas que ejecutan trabajo; el vínculo con un usuario NO concede permisos ─
  const personalCampos = {display_name: shortText(160), position: nulo(120),
    operational_roles: z.array(z.enum(ROLES_OPERATIVOS)).max(ROLES_OPERATIVOS.length).optional().default([]),
    specialties: z.array(z.enum(ESPECIALIDADES)).max(ESPECIALIDADES.length).optional().default([]),
    site_id: uuid.nullable().optional().default(null), phone: nulo(40), email: correoNulo(200), user_id: uuid.nullable().optional().default(null)};
  const personalUnico = v => unicos(v.operational_roles) && unicos(v.specialties);
  const PERSONAL_BD = {staff_members_user: [409, 'USUARIO_YA_VINCULADO', 'el usuario ya está vinculado a otra persona'], ...DB};
  async function sedeActiva(c, siteId, anterior = null) {
    if (!siteId || siteId === anterior) return;
    const s = (await c.query('SELECT active FROM sites WHERE laboratory_id=$1 AND id=$2', [lab, siteId])).rows[0];
    if (!s) fail(422, 'REFERENCIA_INEXISTENTE', 'la sede no existe');
    if (!s.active) fail(422, 'SEDE_INACTIVA', 'la sede está dada de baja');
  }

  read('/api/v1/configuracion/personal', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['activos', 'bajas', 'todos']).optional().default('todos'), rol: z.enum(ROLES_OPERATIVOS).optional(),
      q: z.string().trim().max(120).optional()}), req.query ?? {});
    const items = (await c.query(`SELECT sm.id,sm.employee_code,sm.display_name,sm.position,sm.operational_roles,sm.specialties,sm.site_id,si.display_name AS site_name,
        sm.phone,sm.email,sm.user_id,u.display_name AS user_display_name,sm.active,sm.revision::text AS revision
      FROM staff_members sm LEFT JOIN sites si ON (si.laboratory_id,si.id)=(sm.laboratory_id,sm.site_id)
      LEFT JOIN users u ON (u.laboratory_id,u.id)=(sm.laboratory_id,sm.user_id)
      WHERE sm.laboratory_id=$1 AND ($2::text='todos' OR ($2='activos' AND sm.active) OR ($2='bajas' AND NOT sm.active))
        AND ($3::text IS NULL OR $3=ANY(sm.operational_roles))
        AND ($4::text IS NULL OR sm.display_name ILIKE $4 OR sm.employee_code ILIKE $4)
      ORDER BY sm.active DESC,sm.employee_code`, [lab, q.estado, q.rol ?? null, like(q.q)])).rows;
    const sedes = (await c.query('SELECT id,code,display_name,active FROM sites WHERE laboratory_id=$1 ORDER BY active DESC,display_name', [lab])).rows;
    const usuarios = (await c.query(`SELECT u.id,u.display_name,u.active,sm.id AS staff_id FROM users u
      LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.user_id)=(u.laboratory_id,u.id) WHERE u.laboratory_id=$1 AND u.system_kind IS NULL
      ORDER BY lower(u.display_name)`, [lab])).rows;
    return {items, opciones: {roles_operativos: ROLES_OPERATIVOS, especialidades: ESPECIALIDADES, sedes, usuarios}, puede_gestionar: puede(auth, GESTIONAR)};
  });

  command('/api/v1/configuracion/personal', {
    name: 'guardarPersonal', permissions: GESTIONAR,
    schema: z.strictObject({employee_code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/), ...personalCampos}).refine(personalUnico, 'valores repetidos'),
    receipt: receiptFrom({operation_id: z.string(), staff_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      await sedeActiva(c, body.site_id);
      const id = randomUUID();
      await guarded(PERSONAL_BD, () => c.query(`INSERT INTO staff_members(laboratory_id,id,user_id,employee_code,display_name,position,operational_roles,specialties,site_id,phone,email)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [lab, id, body.user_id, body.employee_code, body.display_name, body.position, body.operational_roles,
        body.specialties, body.site_id, body.phone, body.email]));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'personal', entityId: id, action: 'personal_alta',
        data: {employee_code: body.employee_code, vinculado: Boolean(body.user_id)}});
      return {status: 201, result: {operation_id: key, staff_id: id, revision: '1'}};
    },
  });

  command('/api/v1/configuracion/personal/:id', {
    name: 'guardarPersonal', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, ...personalCampos, active: z.boolean()}).refine(personalUnico, 'valores repetidos'),
    receipt: receiptFrom({operation_id: z.string(), staff_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query(`SELECT employee_code,display_name,position,operational_roles,specialties,site_id,phone,email,user_id,active,revision::text AS revision
        FROM staff_members WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [lab, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la persona cambió (revisión vigente ${cur.revision})`);
      await sedeActiva(c, body.site_id, cur.site_id);
      const campos = ['display_name', 'position', 'operational_roles', 'specialties', 'site_id', 'phone', 'email', 'user_id', 'active']
        .filter(k => JSON.stringify(cur[k] ?? null) !== JSON.stringify(body[k] ?? null));
      if (!campos.length) return {status: 200, result: {operation_id: key, staff_id: params.id, revision: cur.revision}};
      await guarded(PERSONAL_BD, () => c.query(`UPDATE staff_members SET display_name=$3,position=$4,operational_roles=$5,specialties=$6,site_id=$7,phone=$8,email=$9,user_id=$10,
        active=$11,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, params.id, body.display_name, body.position, body.operational_roles, body.specialties,
        body.site_id, body.phone, body.email, body.user_id, body.active]));
      const accion = cur.active && !body.active ? 'personal_baja' : !cur.active && body.active ? 'personal_reactivado' : 'personal_actualizado';
      const next = String(Number(cur.revision) + 1);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'personal', entityId: params.id, action: accion,
        data: {employee_code: cur.employee_code, campos, revision: next}});
      return {status: 200, result: {operation_id: key, staff_id: params.id, revision: next}};
    },
  });

  // ── Sedes ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/configuracion/sedes', LEER, async (c, req, auth) => {
    const items = (await c.query(`SELECT s.id,s.code,s.display_name,s.address,s.active,s.revision::text AS revision,
        (SELECT count(*) FROM staff_members sm WHERE sm.laboratory_id=s.laboratory_id AND sm.site_id=s.id AND sm.active)::text AS personal_activo,
        (SELECT count(*) FROM customer_profiles cp WHERE cp.laboratory_id=s.laboratory_id AND cp.site_id=s.id)::text AS clientes
      FROM sites s WHERE s.laboratory_id=$1 ORDER BY s.active DESC,s.display_name`, [lab])).rows;
    return {items, puede_gestionar: puede(auth, GESTIONAR)};
  });

  command('/api/v1/configuracion/sedes', {
    name: 'guardarSede', permissions: GESTIONAR,
    schema: z.strictObject({code: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), display_name: shortText(120), address: nulo(500)}),
    receipt: receiptFrom({operation_id: z.string(), site_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const id = randomUUID();
      await guarded(DB, () => c.query('INSERT INTO sites(laboratory_id,id,code,display_name,address) VALUES($1,$2,$3,$4,$5)', [lab, id, body.code, body.display_name, body.address]));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'sede', entityId: id, action: 'sede_alta', data: {code: body.code}});
      return {status: 201, result: {operation_id: key, site_id: id, revision: '1'}};
    },
  });

  command('/api/v1/configuracion/sedes/:id', {
    name: 'guardarSede', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, display_name: shortText(120), address: nulo(500), active: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), site_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT code,display_name,address,active,revision::text AS revision FROM sites WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la sede cambió (revisión vigente ${cur.revision})`);
      const campos = ['display_name', 'address', 'active'].filter(k => (cur[k] ?? null) !== (body[k] ?? null));
      if (!campos.length) return {status: 200, result: {operation_id: key, site_id: params.id, revision: cur.revision}};
      await guarded(DB, () => c.query('UPDATE sites SET display_name=$3,address=$4,active=$5,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',
        [lab, params.id, body.display_name, body.address, body.active]));
      const next = String(Number(cur.revision) + 1);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'sede', entityId: params.id,
        action: cur.active && !body.active ? 'sede_baja' : !cur.active && body.active ? 'sede_reactivada' : 'sede_actualizada', data: {code: cur.code, campos, revision: next}});
      return {status: 200, result: {operation_id: key, site_id: params.id, revision: next}};
    },
  });

  // ── Catálogos técnicos ────────────────────────────────────────────────────────────────────────────────────────────
  const claveParam = z.strictObject({clave: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/)});
  const catalogo = (auth, clave, accion) => {
    const def = CATALOGOS[clave];
    // Catálogo desconocido o sin permiso: 403 sin revelar cuáles existen.
    if (!def || !puede(auth, def[accion])) throw new ApiError(403, 'NO_AUTORIZADO');
    return def;
  };
  read('/api/v1/configuracion/catalogos', null, async (c, req, auth) => {
    const visibles = Object.entries(CATALOGOS).filter(([, d]) => puede(auth, d.leer));
    if (!visibles.length) throw new ApiError(403, 'NO_AUTORIZADO');
    const counts = Object.fromEntries((await c.query(`SELECT catalog_key,count(*) FILTER (WHERE active)::text AS activos,count(*)::text AS total FROM tech_catalog_items
      WHERE laboratory_id=$1 GROUP BY catalog_key`, [lab])).rows.map(r => [r.catalog_key, r]));
    return {items: visibles.map(([clave, d]) => ({clave, titulo: d.titulo, activos: counts[clave]?.activos ?? '0', total: counts[clave]?.total ?? '0',
      puede_editar: puede(auth, d.escribir), code_interno: d.codeInterno===true}))};
  });

  read('/api/v1/configuracion/catalogos/:clave', null, async (c, req, auth) => {
    const {clave} = parse(claveParam, req.params);
    const def = catalogo(auth, clave, 'leer');
    const q = parse(z.strictObject({inactivos: z.enum(['0', '1']).optional().default('1')}), req.query ?? {});
    const items = (await c.query(`SELECT id,code,label,description,ordinal,attributes,active,revision::text AS revision FROM tech_catalog_items
      WHERE laboratory_id=$1 AND catalog_key=$2 AND ($3::boolean OR active) ORDER BY ordinal,code`, [lab, clave, q.inactivos === '1'])).rows;
    return {clave, titulo: def.titulo, items, puede_editar: puede(auth, def.escribir), code_interno:def.codeInterno===true};
  });

  const catalogoCampos = {label: shortText(160), description: nulo(1000), ordinal: z.number().int().min(0).max(100000).optional()};
  command('/api/v1/configuracion/catalogos/:clave', {
    name: 'guardarElementoCatalogo', params: claveParam, permissions: null,
    authorize: async ({auth, params}) => {catalogo(auth, params.clave, 'escribir');},
    schema: z.strictObject({code: z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional(), attributes:z.record(z.string(),z.unknown()).optional(), ...catalogoCampos}),
    receipt: receiptFrom({operation_id: z.string(), item_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      if(CAPTURA_CATALOGOS[params.clave])return guardarCatalogoCaptura(c,config,{auth,key,clave:params.clave,body});
      if(!body.code||body.attributes!==undefined)throw new ApiError(400,'DATOS_INVALIDOS');
      const ordinal = body.ordinal ?? (await c.query('SELECT coalesce(max(ordinal),0)+10 AS n FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2', [lab, params.clave])).rows[0].n;
      const id = randomUUID();
      await guarded(DB, () => c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, id, params.clave, body.code, body.label, body.description, Math.min(ordinal, 100000)]));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'catalogo', entityId: id, action: 'catalogo_alta',
        data: {catalogo: params.clave, code: body.code}});
      return {status: 201, result: {operation_id: key, item_id: id, revision: '1'}};
    },
  });

  command('/api/v1/configuracion/catalogos/:clave/:id', {
    name: 'guardarElementoCatalogo', params: claveParam.extend({id: uuid}), permissions: null,
    authorize: async ({auth, params}) => {catalogo(auth, params.clave, 'escribir');},
    schema: z.strictObject({expected_revision: revision, ...catalogoCampos, attributes:z.record(z.string(),z.unknown()).optional(), active: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), item_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      if(CAPTURA_CATALOGOS[params.clave])return guardarCatalogoCaptura(c,config,{auth,key,clave:params.clave,id:params.id,body});
      if(body.attributes!==undefined)throw new ApiError(400,'DATOS_INVALIDOS');
      const cur = (await c.query(`SELECT code,label,description,ordinal,active,revision::text AS revision FROM tech_catalog_items
        WHERE laboratory_id=$1 AND catalog_key=$2 AND id=$3 FOR UPDATE`, [lab, params.clave, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el elemento cambió (revisión vigente ${cur.revision})`);
      const next = {label: body.label, description: body.description, ordinal: body.ordinal ?? cur.ordinal, active: body.active};
      const campos = Object.keys(next).filter(k => (cur[k] ?? null) !== (next[k] ?? null));
      if (!campos.length) return {status: 200, result: {operation_id: key, item_id: params.id, revision: cur.revision}};
      await guarded(DB, () => c.query('UPDATE tech_catalog_items SET label=$4,description=$5,ordinal=$6,active=$7,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key=$2 AND id=$3',
        [lab, params.clave, params.id, next.label, next.description, next.ordinal, next.active]));
      const rev = String(Number(cur.revision) + 1);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'catalogo', entityId: params.id,
        action: cur.active && !body.active ? 'catalogo_baja' : !cur.active && body.active ? 'catalogo_reactivado' : 'catalogo_actualizado',
        data: {catalogo: params.clave, code: cur.code, campos, revision: rev}});
      return {status: 200, result: {operation_id: key, item_id: params.id, revision: rev}};
    },
  });

  // ── Reglas de aviso (notification_rules): el tipo de aviso lo define el código de cada módulo; aquí solo se ajustan los
  //    canales y la audiencia. El correo se guarda como preferencia: este entorno no envía correo. ──────────────────────
  read('/api/v1/configuracion/avisos/reglas', LEER, async (c, req, auth) => {
    const items = (await c.query(`SELECT kind,panel,email,audience_permission,revision::text AS revision,${isoText('updated_at')} AS updated_at
      FROM notification_rules WHERE laboratory_id=$1 ORDER BY kind`, [lab])).rows;
    const audiencias = (await c.query('SELECT code FROM permissions WHERE NOT (code=ANY($1::text[])) ORDER BY code', [PROTEGIDOS])).rows.map(r => r.code);
    return {items, audiencias, puede_gestionar: puede(auth, GESTIONAR)};
  });

  command('/api/v1/configuracion/avisos/reglas/:kind', {
    name: 'guardarReglaAviso', params: z.strictObject({kind: z.string().regex(/^[a-z][a-z0-9_.]{1,80}$/)}), permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, panel: z.boolean(), email: z.boolean(), audience_permission: permisoCodigo.nullable()}),
    receipt: receiptFrom({operation_id: z.string(), kind: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT panel,email,audience_permission,revision::text AS revision FROM notification_rules WHERE laboratory_id=$1 AND kind=$2 FOR UPDATE',
        [lab, params.kind])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la regla cambió (revisión vigente ${cur.revision})`);
      if (body.audience_permission && PROTEGIDOS.includes(body.audience_permission)) fail(422, 'DATOS_INVALIDOS', 'audiencia no admitida');
      const campos = ['panel', 'email', 'audience_permission'].filter(k => (cur[k] ?? null) !== (body[k] ?? null));
      if (!campos.length) return {status: 200, result: {operation_id: key, kind: params.kind, revision: cur.revision}};
      await guarded({...DB, '23503': [422, 'PERMISO_INEXISTENTE', 'la audiencia no es un permiso existente']},
        () => c.query('UPDATE notification_rules SET panel=$3,email=$4,audience_permission=$5,revision=revision+1 WHERE laboratory_id=$1 AND kind=$2',
          [lab, params.kind, body.panel, body.email, body.audience_permission]));
      const next = String(Number(cur.revision) + 1);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'regla_aviso', action: 'regla_aviso_actualizada',
        data: {kind: params.kind, campos, panel: body.panel, email: body.email, audiencia: body.audience_permission, revision: next}});
      return {status: 200, result: {operation_id: key, kind: params.kind, revision: next}};
    },
  });

  // ── Auditoría (append-only): consulta filtrable con cursor; fechas en la zona del laboratorio ────────────────────────
  const auditoriaQuery = z.strictObject({modulo: z.string().regex(/^[a-z_]{1,40}$/).optional(), entidad: z.string().regex(/^[a-z_]{1,60}$/).optional(),
    accion: z.string().regex(/^[a-z_]{1,60}$/).optional(), actor: uuid.optional(), entidad_id: uuid.optional(),
    desde: z.iso.date().optional(), hasta: z.iso.date().optional(), cursor: cursorParam, limit: limitParam(100, 50)})
    .refine(v => !v.desde || !v.hasta || v.desde <= v.hasta, 'rango de fechas invertido');
  read('/api/v1/configuracion/auditoria', AUDITORIA, async (c, req, auth) => {
    const q = parse(auditoriaQuery, req.query ?? {});
    const filtros = {modulo: q.modulo, entidad: q.entidad, accion: q.accion, actor: q.actor, entidad_id: q.entidad_id, desde: q.desde, hasta: q.hasta};
    const codec = cursorFor({route: 'cfg-auditoria', ...filtros});
    const after = codec.decode(q.cursor, [AT, ID]);
    const rows = (await c.query(`SELECT a.id,${isoText('a.occurred_at')} AS occurred_at,${atText('a.occurred_at')} AS k_at,a.actor_id,u.display_name AS actor_name,
        a.operation_id,a.module,a.entity,a.entity_id,a.action,a.data
      FROM audit_entries a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.actor_id)
      WHERE a.laboratory_id=$1 AND ($2::text IS NULL OR a.module=$2) AND ($3::text IS NULL OR a.entity=$3) AND ($4::text IS NULL OR a.action=$4)
        AND ($5::uuid IS NULL OR a.actor_id=$5) AND ($6::uuid IS NULL OR a.entity_id=$6)
        AND ($7::date IS NULL OR a.occurred_at>=($7::date::timestamp AT TIME ZONE $9))
        AND ($8::date IS NULL OR a.occurred_at<(($8::date+1)::timestamp AT TIME ZONE $9))
        AND ($10::timestamptz IS NULL OR (a.occurred_at,a.id)<($10::timestamptz,$11::uuid))
      ORDER BY a.occurred_at DESC,a.id DESC LIMIT $12`,
    [lab, q.modulo ?? null, q.entidad ?? null, q.accion ?? null, q.actor ?? null, q.entidad_id ?? null, q.desde ?? null, q.hasta ?? null,
      config.laboratoryTimezone, after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    const result = page(rows, q.limit, codec, r => [r.k_at, r.id], ['k_at']);
    // AUD-03: cada importe solo para quien ya lo ve en su módulo (en todas las páginas).
    result.items = result.items.map(e => proyectarBitacora(e, auth));
    // Opciones de filtro solo en la primera página (valores presentes en el registro).
    if (!q.cursor) {
      const op = (await c.query(`SELECT coalesce((SELECT json_agg(DISTINCT module) FROM audit_entries WHERE laboratory_id=$1),'[]'::json) AS modulos,
        coalesce((SELECT json_agg(DISTINCT entity) FROM audit_entries WHERE laboratory_id=$1),'[]'::json) AS entidades,
        coalesce((SELECT json_agg(DISTINCT action) FROM audit_entries WHERE laboratory_id=$1),'[]'::json) AS acciones,
        coalesce((SELECT json_agg(json_build_object('id',x.id,'display_name',x.display_name) ORDER BY x.display_name) FROM
          (SELECT DISTINCT u.id,u.display_name FROM audit_entries a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.actor_id) WHERE a.laboratory_id=$1) x),'[]'::json) AS actores`,
      [lab])).rows[0];
      result.opciones = {modulos: [...op.modulos].sort(), entidades: [...op.entidades].sort(), acciones: [...op.acciones].sort(), actores: op.actores};
    }
    return {...result, laboratory_timezone: config.laboratoryTimezone};
  });

  // ── Segmentos de cliente ──────────────────────────────────────────────────────────────────────────────────────────
  async function listaUsable(c, listId, anterior = null) {
    if (!listId || listId === anterior) return;
    const l = (await c.query('SELECT active FROM price_lists WHERE laboratory_id=$1 AND id=$2', [lab, listId])).rows[0];
    if (!l) fail(422, 'REFERENCIA_INEXISTENTE', 'la lista de precios no existe');
    if (!l.active) fail(422, 'LISTA_INACTIVA', 'la lista de precios está dada de baja');
  }
  read('/api/v1/configuracion/segmentos', COMERCIAL_LEER, async (c, req, auth) => {
    const items = (await c.query(`SELECT s.id,s.code,s.name,s.description,s.discount_pct::text AS discount_pct,s.price_list_id,pl.name AS price_list_name,
        s.active,s.revision::text AS revision,
        (SELECT count(*) FROM customer_profiles cp WHERE cp.laboratory_id=s.laboratory_id AND cp.segment_id=s.id)::text AS clientes
      FROM customer_segments s LEFT JOIN price_lists pl ON (pl.laboratory_id,pl.id)=(s.laboratory_id,s.price_list_id)
      WHERE s.laboratory_id=$1 ORDER BY s.active DESC,s.name`, [lab])).rows;
    const listas = (await c.query('SELECT id,code,name,is_default,active FROM price_lists WHERE laboratory_id=$1 ORDER BY is_default DESC,name', [lab])).rows;
    // R-101: clientes que perderían el segmento al darlo de baja (el segmento aplicado es el del cliente responsable).
    const afectados = (await c.query(`SELECT cp.segment_id,cu.display_name FROM customer_profiles cp JOIN customers cu ON (cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id)
      WHERE cp.laboratory_id=$1 AND cp.segment_id IS NOT NULL ORDER BY cu.display_name`, [lab])).rows;
    // R-97: excepción = precio propio en la lista del segmento; si la lista predeterminada baja por debajo, queda por revisar.
    const excepciones = (await c.query(`SELECT s.id AS segment_id,v.display_name,e.price::text AS excepcion,d.price::text AS lista,(d.price<e.price) AS por_revisar
      FROM customer_segments s
      JOIN price_list_items e ON (e.laboratory_id,e.price_list_id)=(s.laboratory_id,s.price_list_id) AND e.retired_at IS NULL
      JOIN catalog_items i ON (i.laboratory_id,i.id)=(e.laboratory_id,e.catalog_item_id)
      JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      LEFT JOIN price_lists dl ON dl.laboratory_id=s.laboratory_id AND dl.is_default AND dl.active
      LEFT JOIN price_list_items d ON (d.laboratory_id,d.price_list_id,d.catalog_item_id,d.price_key)=(e.laboratory_id,dl.id,e.catalog_item_id,e.price_key) AND d.retired_at IS NULL
      WHERE s.laboratory_id=$1 AND s.price_list_id IS NOT NULL AND (s.price_list_id<>dl.id OR dl.id IS NULL) ORDER BY v.display_name`, [lab])).rows;
    for (const s of items) {
      s.clientes_afectados = afectados.filter(a => a.segment_id === s.id).map(a => a.display_name);
      const ex = excepciones.filter(e => e.segment_id === s.id);
      s.excepciones = ex.length;
      s.excepciones_por_revisar = ex.filter(e => e.por_revisar).map(e => ({concepto: e.display_name, excepcion: e.excepcion, lista: e.lista}));
    }
    return {items, listas, puede_gestionar: puede(auth, GESTIONAR)};
  });

  const segmentoCampos = {name: shortText(120), description: nulo(500), discount_pct: percent, price_list_id: uuid.nullable().optional().default(null)};
  command('/api/v1/configuracion/segmentos', {
    name: 'guardarSegmento', permissions: GESTIONAR,
    schema: z.strictObject({code: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), ...segmentoCampos}),
    receipt: receiptFrom({operation_id: z.string(), segment_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      await listaUsable(c, body.price_list_id);
      const id = randomUUID();
      await guarded(DB, () => c.query('INSERT INTO customer_segments(laboratory_id,id,code,name,description,discount_pct,price_list_id) VALUES($1,$2,$3,$4,$5,$6::numeric,$7)',
        [lab, id, body.code, body.name, body.description, body.discount_pct, body.price_list_id]));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'segmento', entityId: id, action: 'segmento_alta',
        data: {code: body.code, discount_pct: body.discount_pct, price_list_id: body.price_list_id}});
      return {status: 201, result: {operation_id: key, segment_id: id, revision: '1'}};
    },
  });

  command('/api/v1/configuracion/segmentos/:id', {
    name: 'guardarSegmento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, ...segmentoCampos, active: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), segment_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query(`SELECT code,name,description,discount_pct,price_list_id,active,revision::text AS revision FROM customer_segments
        WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [lab, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el segmento cambió (revisión vigente ${cur.revision})`);
      await listaUsable(c, body.price_list_id, cur.price_list_id);
      const mismoDescuento = (await c.query('SELECT $1::numeric=$2::numeric AS igual', [cur.discount_pct, body.discount_pct])).rows[0].igual;
      const campos = ['name', 'description', 'price_list_id', 'active'].filter(k => (cur[k] ?? null) !== (body[k] ?? null)).concat(mismoDescuento ? [] : ['discount_pct']);
      if (!campos.length) return {status: 200, result: {operation_id: key, segment_id: params.id, revision: cur.revision}};
      await guarded(DB, () => c.query(`UPDATE customer_segments SET name=$3,description=$4,discount_pct=$5::numeric,price_list_id=$6,active=$7,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [lab, params.id, body.name, body.description, body.discount_pct, body.price_list_id, body.active]));
      const next = String(Number(cur.revision) + 1);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'segmento', entityId: params.id,
        action: cur.active && !body.active ? 'segmento_baja' : !cur.active && body.active ? 'segmento_reactivado' : 'segmento_actualizado',
        data: {code: cur.code, campos, discount_pct: body.discount_pct, revision: next}});
      return {status: 200, result: {operation_id: key, segment_id: params.id, revision: next}};
    },
  });

  // ── Listas de precios y precios ───────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/configuracion/listas-precios', COMERCIAL_LEER, async (c, req, auth) => {
    const items = (await c.query(`SELECT pl.id,pl.code,pl.name,pl.currency,pl.is_default,pl.active,pl.revision::text AS revision,
        (SELECT count(*) FROM price_list_items i WHERE i.laboratory_id=pl.laboratory_id AND i.price_list_id=pl.id AND i.retired_at IS NULL)::text AS precios,
        (SELECT count(*) FROM customer_segments s WHERE s.laboratory_id=pl.laboratory_id AND s.price_list_id=pl.id AND s.active)::text AS segmentos,
        (SELECT count(*) FROM customer_profiles cp WHERE cp.laboratory_id=pl.laboratory_id AND cp.price_list_id=pl.id)::text AS clientes
      FROM price_lists pl WHERE pl.laboratory_id=$1 ORDER BY pl.is_default DESC,pl.active DESC,pl.name`, [lab])).rows;
    return {items, puede_gestionar: puede(auth, GESTIONAR), puede_ver_precios: puede(auth, ECONOMIA)};
  });

  // Una sola lista predeterminada activa (índice de 021): marcar otra la desmarca en la misma transacción.
  async function desmarcarPredeterminada(c, auth, key, exceptId) {
    const prev = (await c.query('SELECT id,code FROM price_lists WHERE laboratory_id=$1 AND is_default AND ($2::uuid IS NULL OR id<>$2) FOR UPDATE', [lab, exceptId])).rows;
    for (const p of prev) {
      await c.query('UPDATE price_lists SET is_default=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, p.id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'lista_precios', entityId: p.id, action: 'lista_predeterminada_retirada',
        data: {code: p.code}});
    }
  }

  command('/api/v1/configuracion/listas-precios', {
    name: 'guardarListaPrecios', permissions: GESTIONAR,
    schema: z.strictObject({code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/), name: shortText(120), is_default: z.boolean().optional().default(false)}),
    receipt: receiptFrom({operation_id: z.string(), price_list_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      if (body.is_default) await desmarcarPredeterminada(c, auth, key, null);
      const id = randomUUID();
      await guarded(DB, () => c.query('INSERT INTO price_lists(laboratory_id,id,code,name,is_default) VALUES($1,$2,$3,$4,$5)', [lab, id, body.code, body.name, body.is_default]));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'lista_precios', entityId: id, action: 'lista_alta',
        data: {code: body.code, predeterminada: body.is_default}});
      return {status: 201, result: {operation_id: key, price_list_id: id, revision: '1'}};
    },
  });

  command('/api/v1/configuracion/listas-precios/:id', {
    name: 'guardarListaPrecios', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, name: shortText(120), is_default: z.boolean(), active: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), price_list_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT code,name,is_default,active,revision::text AS revision FROM price_lists WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la lista cambió (revisión vigente ${cur.revision})`);
      if (body.is_default && !body.active) fail(409, 'LISTA_PREDETERMINADA_INACTIVA', 'la lista predeterminada debe estar activa');
      // La predeterminada no se retira directamente: se marca otra (evita quedarse sin lista de respaldo por descuido).
      if (cur.is_default && !body.is_default) fail(409, 'LISTA_PREDETERMINADA_REQUERIDA', 'marque otra lista como predeterminada');
      if (cur.active && !body.active) {
        // La cotización usa la lista del cliente o del segmento aunque esté inactiva: no se da de baja mientras se use.
        const uso = (await c.query(`SELECT (SELECT count(*) FROM customer_segments s WHERE s.laboratory_id=$1 AND s.price_list_id=$2 AND s.active)::int AS segmentos,
          (SELECT count(*) FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.price_list_id=$2)::int AS clientes`, [lab, params.id])).rows[0];
        if (uso.segmentos || uso.clientes) fail(409, 'LISTA_EN_USO', `la usan ${uso.segmentos} segmento(s) activo(s) y ${uso.clientes} cliente(s)`);
      }
      const campos = ['name', 'is_default', 'active'].filter(k => cur[k] !== body[k]);
      if (!campos.length) return {status: 200, result: {operation_id: key, price_list_id: params.id, revision: cur.revision}};
      if (body.is_default && !cur.is_default) await desmarcarPredeterminada(c, auth, key, params.id);
      await guarded(DB, () => c.query('UPDATE price_lists SET name=$3,is_default=$4,active=$5,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',
        [lab, params.id, body.name, body.is_default, body.active]));
      const next = String(Number(cur.revision) + 1);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'lista_precios', entityId: params.id,
        action: cur.active && !body.active ? 'lista_baja' : !cur.active && body.active ? 'lista_reactivada' : 'lista_actualizada',
        data: {code: cur.code, campos, revision: next}});
      return {status: 200, result: {operation_id: key, price_list_id: params.id, revision: next}};
    },
  });

  // Matriz de precios (variante de catálogo × lista). Importes: solo con economía.
  read('/api/v1/configuracion/precios', ECONOMIA, async (c, req, auth) => {
    const listas = (await c.query('SELECT id,code,name,is_default,active,revision::text AS revision FROM price_lists WHERE laboratory_id=$1 ORDER BY is_default DESC,active DESC,name', [lab])).rows;
    const variantes = (await c.query(`SELECT i.id AS catalog_item_id,v.display_name,i.category,v.unit,v.enabled,
        r.id IS NOT NULL AS por_revisar,r.from_unit AS por_revisar_de,r.to_unit AS por_revisar_a
      FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      LEFT JOIN catalog_price_reviews r ON (r.laboratory_id,r.item_id)=(i.laboratory_id,i.id) AND r.resolved_at IS NULL
      WHERE i.laboratory_id=$1 ORDER BY i.category,v.display_name`, [lab])).rows;
    const precios = (await c.query(`SELECT price_list_id,catalog_item_id,price::text AS price,revision::text AS revision,retire_reason,${isoText('retired_at')} AS retired_at
      FROM price_list_items WHERE laboratory_id=$1 AND price_key='unico'`, [lab])).rows;
    // Un precio retirado (037) no cotiza: va aparte, con su motivo y la revisión con la que se vuelve a capturar.
    const porVariante = new Map(variantes.map(v => [v.catalog_item_id, {...v, precios: {}, retirados: {}}]));
    for (const p of precios) {
      const v = porVariante.get(p.catalog_item_id);
      if (!v) continue;
      if (p.retired_at) v.retirados[p.price_list_id] = {price: p.price, revision: p.revision, reason: p.retire_reason, at: p.retired_at};
      else v.precios[p.price_list_id] = {price: p.price, revision: p.revision};
    }
    return {listas, variantes: [...porVariante.values()], puede_editar: puede(auth, GESTIONAR)};
  });

  command('/api/v1/configuracion/precios', {
    name: 'guardarPrecio', permissions: GESTIONAR,
    // Además de gestionar, quien cambia importes debe poder verlos (economía).
    authorize: async ({auth}) => {if (!puede(auth, ECONOMIA)) throw new ApiError(403, 'NO_AUTORIZADO');},
    schema: z.strictObject({reason: shortText(500), cambios: z.array(z.strictObject({price_list_id: uuid, catalog_item_id: uuid, expected_revision: revision, price: precio}))
      .min(1).max(200)}).refine(v => unicos(v.cambios.map(x => `${x.price_list_id}:${x.catalog_item_id}`)), 'cambios repetidos'),
    receipt: receiptFrom({operation_id: z.string(), aplicados: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const listas = new Map((await c.query('SELECT id,code,active FROM price_lists WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',
        [lab, [...new Set(body.cambios.map(x => x.price_list_id))]])).rows.map(l => [l.id, l]));
      // Orden estable: dos lotes concurrentes bloquean las filas en el mismo orden (sin interbloqueos).
      const cambios = [...body.cambios].sort((a, b) => `${a.price_list_id}${a.catalog_item_id}`.localeCompare(`${b.price_list_id}${b.catalog_item_id}`));
      let aplicados = 0;
      for (const x of cambios) {
        const lista = listas.get(x.price_list_id);
        if (!lista) fail(422, 'REFERENCIA_INEXISTENTE', 'la lista de precios no existe');
        if (!lista.active) fail(409, 'LISTA_INACTIVA', `la lista ${lista.code} está dada de baja`);
        const cur = (await c.query(`SELECT price::text AS price,revision::text AS revision,(retired_at IS NOT NULL) AS retirado FROM price_list_items
          WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico' FOR UPDATE`, [lab, x.price_list_id, x.catalog_item_id])).rows[0];
        const actual = cur?.revision ?? '0';
        if (actual !== x.expected_revision) fail(409, 'REVISION_CAMBIO', `un precio de la lista ${lista.code} cambió (revisión vigente ${actual}); recargue`);
        let changed;
        if (!cur) {
          await guarded({...DB, '23503': [422, 'REFERENCIA_INEXISTENTE', 'la variante de catálogo no existe']},
            () => c.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price) VALUES($1,$2,$3,$4::numeric)', [lab, x.price_list_id, x.catalog_item_id, x.price]));
          changed = true;
        } else {
          // Capturar un precio retirado lo reactiva (como volver a agregarlo), aunque el importe sea el mismo.
          changed = (await c.query(`UPDATE price_list_items SET price=$4::numeric,retired_at=NULL,retired_by=NULL,retire_reason=NULL,retire_operation_id=NULL,
            revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico' AND (price IS DISTINCT FROM $4::numeric OR retired_at IS NOT NULL)`,
          [lab, x.price_list_id, x.catalog_item_id, x.price])).rowCount === 1;
        }
        // R-91: capturar o confirmar un precio del concepto resuelve su marca «por revisar».
        await c.query('UPDATE catalog_price_reviews SET resolved_at=clock_timestamp() WHERE laboratory_id=$1 AND item_id=$2 AND resolved_at IS NULL', [lab, x.catalog_item_id]);
        if (!changed) continue;
        aplicados += 1;
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'lista_precios', entityId: x.price_list_id,
          action: !cur ? 'precio_alta' : cur.retirado ? 'precio_reactivado' : 'precio_actualizado', data: {lista: lista.code, catalog_item_id: x.catalog_item_id,
            antes: cur && !cur.retirado ? cur.price : null,
            despues: x.price, motivo: body.reason}});
      }
      return {status: 200, result: {operation_id: key, aplicados: String(aplicados)}};
    },
  });

  // AUD-09 (David, 2026-10-06), facultades: regla «nadie se concede ni se retira a sí mismo la facultad de pago manual»
  // (manual-payment-grants.js). Viene encendida (sin versión guardada cuenta como encendida); si el laboratorio no tiene dos
  // personas, se apaga, y se vuelve a encender, con motivo obligatorio: cada cambio es una versión inmutable de
  // «facultades.pago_manual» (settings_versions, con su motivo) y una entrada de la bitácora.
  // AUD-107 (David, 2026-10-08): apagarla exige además el permiso propio «Política de pagos manuales» (POLITICA_PAGOS_MANUALES,
  // migración 075), como «Política de nómina» (AUD-23): quien solo gestiona la configuración puede ser la persona sujeta a la
  // regla. Encenderla sigue con configuracion.gestionar. De fábrica lo tiene solo Administración. Dar a una segunda persona la
  // facultad de delegar (payments.manual.delegate) sigue siendo del propietario: aquí no se toca.
  read('/api/v1/configuracion/facultades/pago-manual', [...LEER, ...GESTIONAR], async (c, req, auth) => {
    const regla = await reglaAutoconcesion(c, config);
    const versiones = (await c.query(`SELECT v.revision::text AS revision,(v.payload->>$3)<>'false' AS activa,v.reason,${isoText('v.created_at')} AS created_at,
      u.display_name AS actor FROM settings_versions v JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id)
      WHERE v.laboratory_id=$1 AND v.scope=$2 ORDER BY v.revision DESC LIMIT 20`, [lab, REGLA_AUTOCONCESION.scope, REGLA_AUTOCONCESION.clave])).rows;
    return {regla: REGLA_AUTOCONCESION.texto, activa: regla.activa, revision: regla.revision, versiones, puede_editar: puede(auth, GESTIONAR),
      // AUD-107: apagarla exige además «Política de pagos manuales»; la interfaz no ofrece apagarla sin él (el servidor lo rechaza).
      apagar_exige: {permiso: POLITICA_PAGOS_MANUALES, etiqueta: 'Política de pagos manuales', puede: labScope(auth, POLITICA_PAGOS_MANUALES)}};
  });
  command('/api/v1/configuracion/facultades/pago-manual', {
    name: 'guardarReglaAutoconcesionPago', permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, activa: z.boolean(), reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), activa: z.boolean(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const cur = (await c.query('SELECT revision::text AS revision FROM settings_current WHERE laboratory_id=$1 AND scope=$2 FOR UPDATE',
        [lab, REGLA_AUTOCONCESION.scope])).rows[0];
      const actual = cur?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la regla cambió (revisión vigente ${actual}); recargue`);
      // AUD-107: pasar de encendida (la vigente, leída bajo el mismo bloqueo) a apagada exige «Política de pagos manuales».
      if (!body.activa && (await reglaAutoconcesion(c, config)).activa && !labScope(auth, POLITICA_PAGOS_MANUALES)) {
        fail(403, 'APAGAR_REGLA_NO_AUTORIZADO', `apagar «${REGLA_AUTOCONCESION.texto}» exige el permiso «Política de pagos manuales» (${POLITICA_PAGOS_MANUALES}), `
          + 'que asigna Administración en Configuración › Roles y permisos; encender la regla no lo exige');
      }
      const next = String(Number(actual) + 1);
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, REGLA_AUTOCONCESION.scope, next, {[REGLA_AUTOCONCESION.clave]: body.activa}, auth.user_id, key, body.reason]);
      if (cur) await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2', [lab, REGLA_AUTOCONCESION.scope, next]);
      else await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3)', [lab, REGLA_AUTOCONCESION.scope, next]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'configuracion', action: 'configuracion_guardada',
        data: {scope: REGLA_AUTOCONCESION.scope, revision: next, regla: REGLA_AUTOCONCESION.texto, activa: body.activa, reason: body.reason}});
      return {status: 200, result: {operation_id: key, activa: body.activa, revision: next}};
    },
  });

  // Retirar precios de una lista (037): retiro lógico con motivo y auditoría, nunca borrado. La cotización los trata como
  // faltantes (importe manual con motivo) y capturarlos de nuevo los reactiva. Mismos permisos que cambiar importes.
  command('/api/v1/configuracion/precios/retiro', {
    name: 'retirarPrecio', permissions: GESTIONAR,
    authorize: async ({auth}) => {if (!puede(auth, ECONOMIA)) throw new ApiError(403, 'NO_AUTORIZADO');},
    schema: z.strictObject({reason: shortText(500), retiros: z.array(z.strictObject({price_list_id: uuid, catalog_item_id: uuid, expected_revision: revision}))
      .min(1).max(200)}).refine(v => unicos(v.retiros.map(x => `${x.price_list_id}:${x.catalog_item_id}`)), 'retiros repetidos'),
    receipt: receiptFrom({operation_id: z.string(), retirados: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const listas = new Map((await c.query('SELECT id,code,active FROM price_lists WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',
        [lab, [...new Set(body.retiros.map(x => x.price_list_id))]])).rows.map(l => [l.id, l]));
      const retiros = [...body.retiros].sort((a, b) => `${a.price_list_id}${a.catalog_item_id}`.localeCompare(`${b.price_list_id}${b.catalog_item_id}`));
      for (const x of retiros) {
        const lista = listas.get(x.price_list_id);
        if (!lista) fail(422, 'REFERENCIA_INEXISTENTE', 'la lista de precios no existe');
        if (!lista.active) fail(409, 'LISTA_INACTIVA', `la lista ${lista.code} está dada de baja`);
        const cur = (await c.query(`SELECT price::text AS price,revision::text AS revision,(retired_at IS NOT NULL) AS retirado FROM price_list_items
          WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico' FOR UPDATE`, [lab, x.price_list_id, x.catalog_item_id])).rows[0];
        if (!cur) fail(404, 'NO_ENCONTRADO', `la variante no tiene precio en la lista ${lista.code}`);
        if (cur.revision !== x.expected_revision) fail(409, 'REVISION_CAMBIO', `un precio de la lista ${lista.code} cambió (revisión vigente ${cur.revision}); recargue`);
        if (cur.retirado) fail(409, 'PRECIO_RETIRADO', `el precio ya está retirado de la lista ${lista.code}`);
        await c.query(`UPDATE price_list_items SET retired_at=clock_timestamp(),retired_by=$4,retire_reason=$5,retire_operation_id=$6,revision=revision+1
          WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'`, [lab, x.price_list_id, x.catalog_item_id, auth.user_id, body.reason, key]);
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'lista_precios', entityId: x.price_list_id,
          action: 'precio_retirado', data: {lista: lista.code, catalog_item_id: x.catalog_item_id, antes: cur.price, motivo: body.reason}});
      }
      return {status: 200, result: {operation_id: key, retirados: String(retiros.length)}};
    },
  });
}
