import {proyectarRechazo} from './captura-errors.js';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError,authFor,csrf} from './security.js';
import {parse,uuid} from './contracts.js';
import {commandRunner} from './commands.js';

// Utilidades compartidas por los módulos del tablero (migraciones 019+). Los incrementos anteriores
// conservan sus copias locales y su contrato no cambia. Reglas comunes:
//  - Lecturas en una transacción REPEATABLE READ READ ONLY; laboratorio y actor salen de la sesión.
//  - Orden de comprobación: sesión (401) → permiso del módulo con alcance laboratorio (403, sin revelar
//    si el recurso existe) → parámetros (400) → recurso (404).
//  - Cantidades y dinero viajan como texto y se calculan en numeric de PostgreSQL, nunca en flotante.
//  - Cursores opacos ligados a la ruta y a sus filtros: reutilizados con otros, 400 CURSOR_INCOMPATIBLE.
//  - Políticas de negocio (tarifas, plazos, umbrales, métodos) se leen de la configuración versionada
//    del laboratorio. Sin configuración vigente: 409 CONFIGURACION_PENDIENTE, nunca un valor por defecto.
//  - Toda escritura pasa por runCommand (clave de idempotencia, CSRF, resultado terminal reproducible).

export async function readOnly(pool,fn) {
 const c=await pool.connect();
 // Estado por transacción (p. ej. la huella de catálogo que comparten las cachés de una misma lectura): nace con BEGIN y
 // muere antes de devolver la conexión al pool.
 try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');c.transaccion={huellas:new Map()};const result=await fn(c);await c.query('COMMIT');return result;}
 catch(e) {await c.query('ROLLBACK').catch(()=>{});throw e;} finally {delete c.transaccion;c.release();}
}

// A3 (auditoría a6d120d): negar por defecto. Toda ruta /api y /auth declara en config.acceso quién la usa; la que no declara
// nada responde 403 y queda registrada (app.js, onRoute). Tres formas, siempre explícitas:
//  - {permisos:[...]}: alguno de esos permisos con alcance laboratorio, que la ruta exige (readRoute/commandRoute lo ponen solos);
//  - {sesion:'regla'}: sesión vigente y el manejador decide con la regla escrita (contexto de captura, alcance del dentista…);
//  - {publica:'motivo'}: sin sesión (salud, versión, inicio de sesión…), con su motivo.
export const acceso={
 permisos:(...p)=>({permisos:p.flat()}),
 sesion:regla=>({sesion:regla}),
 publica:motivo=>({publica:motivo}),
};
const texto=v=>typeof v==='string'&&v.trim().length>0;
export function accesoValido(a) {
 if(!a||typeof a!=='object') return false;
 const formas=['permisos','sesion','publica'].filter(k=>k in a);
 if(formas.length!==1) return false;
 if(formas[0]==='permisos') return typeof a.permisos==='function'||(Array.isArray(a.permisos)&&a.permisos.length>0&&a.permisos.every(texto));
 return texto(a[formas[0]]);
}
// Acceso declarado por readRoute y commandRoute a partir de su `permissions` (null: el manejador o authorize deciden).
// Una función de permisos (permisosDe) se declara tal cual: acceso.permisos la envolvería en un arreglo y no valdría.
export const accesoDe=(permissions,regla)=>permissions===null?acceso.sesion(regla):typeof permissions==='function'?{permisos:permissions}:acceso.permisos([permissions].flat());

export function labScope(auth,permission) {return auth.grants.some(g=>g.permission===permission&&g.scope==='laboratorio');}
// Permisos con alcance laboratorio del actor (para la sesión y las proyecciones).
export function labPermissions(auth) {return [...new Set(auth.grants.filter(g=>g.scope==='laboratorio').map(g=>g.permission))].sort();}
export function requireAny(auth,...permissions) {if(!permissions.some(p=>labScope(auth,p))) throw new ApiError(403,'NO_AUTORIZADO');}
// Captura por rol (215): con ordenes.crear, el contexto de recepción nace (o se reactiva) al listar contextos; la función
// vuelve a comprobar la autoridad en la base. Captura pide /order-contexts y /captura/contextos a la vez: si ambas lo crean
// al mismo tiempo, la segunda choca con el índice único y la primera ya lo dejó confirmado.
export async function asegurarRecepcionPorRol(pool,auth) {
 if(!labScope(auth,'ordenes.crear')) return;
 try {await pool.query('SELECT public.capture_ensure_role_reception($1)',[auth.user_id]);}
 catch(e) {if(e.code!=='23505'||e.constraint!=='order_contexts_one_global_reception_per_user') throw e;}
}

// Ruta de lectura: abre la transacción de solo lectura, autentica y exige alguno de los permisos antes de
// llamar al manejador handler(c,req,auth,reply). Los parámetros se validan dentro del manejador.
export function readRoute(app,pool,config) {
 return (path,permissions,handler)=>app.get(path,{config:{acceso:accesoDe(permissions,'el manejador comprueba el permiso según lo pedido')}},(req,reply)=>readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  // permissions=null: el manejador decide (p. ej. permiso según el ámbito pedido); nunca se omite la sesión.
  if(permissions!==null) requireAny(auth,...permissions);
  return handler(c,req,auth,reply);
 }));
}

// Ruta de comando. La identidad hasheada de la operación incluye los parámetros de ruta y el cuerpo, así una
// misma clave con el mismo cuerpo sobre otro recurso es OPERACION_REUTILIZADA y nunca reproduce otro resultado.
//  - schema: zod estricto del cuerpo; params: zod de los parámetros de ruta (por defecto, sin parámetros).
//  - permissions: alguno, con alcance laboratorio; se evalúa sin bloqueos y otra vez bajo bloqueo.
//  - authorize (opcional): comprobaciones adicionales de autoridad, con la misma firma de runCommand + params.
//  - execute({client,auth,key,params,body}) → {status,result,reference}; un ApiError es rechazo terminal.
//  - receipt: proyección cerrada del resultado (receiptFrom).
//  - csrfPrimero: la ruta tiene un gancho preValidation propio que busca la orden o autoriza antes del manejador; el gancho
//    global de app.js comprueba sesión y CSRF antes que ese (403 CSRF_INVALIDO y no 404/403 genérico, CA-004).
// Antes de validar un comando (ERP-DISENO §3, 401 → 403 → 400): sesión vigente, alguno de los permisos (si se dan; una
// función se evalúa al momento, p. ej. la unión de los módulos registrados) y CSRF. Quien no pasa no conoce el contrato
// del cuerpo. runCommand vuelve a autorizar sin y con bloqueo; la autorización que necesita el cuerpo va después.
const permisosDe=permissions=>typeof permissions==='function'?permissions():permissions;
export async function preautorizar(pool,config,req,permissions=null) {
 await readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  if(permissions!==null) requireAny(auth,...permisosDe(permissions));
  csrf(req,auth,config);
 });
}

export function commandRoute(app,pool,config) {
 const runCommand=commandRunner(pool,config);
 const postCommand=(path,limit,handler,csrfPrimero,acceso)=>{
  const opts={...(limit===null?{}:{bodyLimit:limit}),config:{acceso,...(csrfPrimero?{csrfPrimero:true}:{})}};
  return app.post(path,opts,handler);
 };
 return (path,{name,schema,params:paramsSchema=z.strictObject({}),permissions,authorize,execute,receipt,isolation=null,record={},onRejected=null,bodyLimit=null,csrfPrimero=false})=>postCommand(path,bodyLimit,async(req,reply)=>{
  await preautorizar(pool,config,req,permissions);
  const params=parse(paramsSchema,req.params??{}),body=parse(schema,req.body),key=parse(uuid,req.headers['idempotency-key']);
  return runCommand({req,reply,name,key,body:{params,body},receipt,isolation,
   record:typeof record==='function'?ctx=>record({...ctx,params,body,req}):record,
   authorize:async ctx=>{
    if(permissions!==null) requireAny(ctx.auth,...permisosDe(permissions));
    else if(!authorize) throw new ApiError(403,'NO_AUTORIZADO');
    if(authorize) await authorize({...ctx,params,body});
   },
   execute:ctx=>execute({...ctx,params,body}),
   onRejected:onRejected?ctx=>onRejected({...ctx,params,body}):null,
  });
 },csrfPrimero,accesoDe(permissions,'authorize del comando decide'));
}

// Proyección cerrada del resultado de un comando, también en replay: solo las claves declaradas (zod descarta
// el resto). Un rechazo terminal se reduce a {code,message,operation_id}.
export function receiptFrom(shape) {
 const schema=z.object(shape).partial();
 return result=>{
  if(result?.code) return proyectarRechazo(result);
  const r=schema.safeParse(result);
  return r.success?r.data:{code:'RESULTADO_ILEGIBLE',message:'El resultado almacenado no coincide con el contrato vigente.',operation_id:typeof result?.operation_id==='string'?result.operation_id:null};
 };
}

// Errores de restricciones de PostgreSQL dentro de execute: una violación conocida se convierte en rechazo de
// negocio (terminal y reproducible); cualquier otra sigue siendo técnica y revierte todo.
//   map: {nombre_restriccion:[status,code,mensaje]}; también admite claves por SQLSTATE ('23505', '23514'…).
export function mapDbError(e,map) {
 if(e instanceof ApiError) return e;
 const hit=map[e?.constraint]??map[e?.code];
 if(hit) return new ApiError(hit[0],hit[1],`${hit[1]}: ${hit[2]}`);
 return e;
}
export async function guarded(map,fn) {try {return await fn();} catch(e) {throw mapDbError(e,map);}}

export function fail(status,code,detail) {throw new ApiError(status,code,detail?`${code}: ${detail}`:code);}
// Transición de estado declarada por el módulo; la base repite la regla con un disparador.
export function transition(map,from,to,code='TRANSICION_INVALIDA') {
 if(!map[from]?.includes(to)) fail(409,code,`${from} → ${to} no permitido`);
}

// ── Parámetros comunes ─────────────────────────────────────────────────────────────────────────────
export const revision=z.string().regex(/^(0|[1-9][0-9]*)$/).max(18);
export const shortText=(max=200)=>z.string().trim().min(1).max(max);
export const optionalText=(max=2000)=>z.string().trim().max(max).nullable().optional().default(null);
export const code=z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/);
export const isoDate=z.iso.date();
// Cantidad: hasta 10 enteros y 4 decimales, sin signo ni exponente (mismo formato que inventario).
export const QUANTITY=/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;
export const quantity=z.string().max(15).regex(QUANTITY);
export const positiveQuantity=quantity.refine(v=>/[1-9]/.test(v),'cantidad no positiva');
// Dinero: hasta 12 enteros y 4 decimales, sin signo; el signo lo fija el tipo de documento, nunca el texto.
export const MONEY=/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,4})?$/;
export const money=z.string().max(17).regex(MONEY);
export const positiveMoney=money.refine(v=>/[1-9]/.test(v),'importe no positivo');
// Porcentaje como texto: 0 a 100 con hasta 4 decimales.
export const percent=z.string().max(8).regex(/^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/);

// ── Paginación y cursores ──────────────────────────────────────────────────────────────────────────
export const cursorParam=z.string().max(600).regex(/^[A-Za-z0-9_-]+$/).optional();
export const limitParam=(max=50,def=20)=>z.coerce.number().int().min(1).max(max).optional().default(def);
export const AT=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00$/;
export const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const KEY=/^[\s\S]{0,300}$/;
export const INT=/^-?[0-9]{1,19}$/;
// Instante como texto UTC de PostgreSQL, apto para cursores sin perder microsegundos en JavaScript.
export const atText=column=>`((${column}) AT TIME ZONE 'UTC')::text||'+00'`;
// Instante ISO UTC con microsegundos generado en PostgreSQL (independiente de la zona de sesión).
export const isoText=column=>`to_char((${column}) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const fingerprint=filters=>createHash('sha256').update(JSON.stringify(Object.entries(filters).filter(([,v])=>v!==undefined&&v!==null).sort())).digest('base64url').slice(0,22);
// Cursor opaco [partes…, huella]. `shape` son expresiones regulares por parte; todas las partes son texto.
export function cursorFor(filters) {
 const fp=fingerprint(filters);
 return {
  encode:parts=>Buffer.from(JSON.stringify([...parts.map(String),fp])).toString('base64url'),
  decode(value,shape) {
   if(value===undefined||value===null) return null;
   let parts;
   try {parts=JSON.parse(Buffer.from(value,'base64url').toString());} catch {throw new ApiError(400,'DATOS_INVALIDOS','Cursor inválido.');}
   if(!Array.isArray(parts)||parts.length!==shape.length+1||!parts.every(p=>typeof p==='string')||!shape.every((re,i)=>re.test(parts[i]))) throw new ApiError(400,'DATOS_INVALIDOS','Cursor inválido.');
   if(parts.at(-1)!==fp) throw new ApiError(400,'CURSOR_INCOMPATIBLE','El cursor pertenece a otra consulta; vuelve a la primera página.');
   return parts.slice(0,-1);
  },
 };
}
// Página a partir de limit+1 filas; `last` produce las partes del cursor desde la última fila visible.
export function page(rows,limit,codec,last,strip=[]) {
 const items=rows.slice(0,limit);
 const clean=items.map(r=>{if(!strip.length) return r;const o={...r};for(const k of strip) delete o[k];return o;});
 return {items:clean,next_cursor:rows.length>limit?codec.encode(last(items.at(-1))):null};
}

// ── Configuración versionada (019) ─────────────────────────────────────────────────────────────────
// Valores vigentes de un ámbito (`produccion.sla`, `finanzas.credito`…) o null si nunca se configuró.
export async function currentSettings(c,config,scope) {
 return (await c.query(`SELECT v.revision::text AS revision,v.payload,v.created_at FROM settings_current s
  JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
  WHERE s.laboratory_id=$1 AND s.scope=$2`,[config.labId,scope])).rows[0]??null;
}
export async function requireSettings(c,config,scope) {
 const s=await currentSettings(c,config,scope);
 if(!s) fail(409,'CONFIGURACION_PENDIENTE',`el laboratorio no ha configurado ${scope}`);
 return s;
}

// ── Auditoría y notificaciones (019) ───────────────────────────────────────────────────────────────
// Registro append-only en la misma transacción del comando. `data` es un resumen cerrado que arma el
// módulo (identificadores, estados, importes como texto); nunca el cuerpo crudo de la petición.
export async function audit(c,config,{actor,operation=null,module,entity,entityId=null,action,data={}}) {
 await c.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[config.labId,randomUUID(),actor,operation,module,entity,entityId,action,data]);
}
// Aviso visible para quienes tengan `audience` (permiso con alcance laboratorio). Una regla configurada
// puede deshabilitar el tipo; sin regla el aviso se registra con su audiencia declarada.
// AUD-23 (065): con `audienceUserId` el aviso va dirigido a esa persona y solo ella lo ve; la audiencia de una regla no lo
// redirige (sí lo apaga una regla sin panel). Un aviso dirigido no lleva montos.
// AUD-31 (066): un aviso por permiso puede dejar fuera a una persona (`exceptUserId`, p. ej., quien pidió la cancelación que
// anuncia): no lo ve ni lo cuenta, con la audiencia de la regla o la declarada. No aplica a un aviso dirigido.
// AUD-48 y AUD-51 (068): hasta dos personas fuera (`exceptUserIds`, junto con `exceptUserId` si se da; las repetidas cuentan una
// vez), p. ej., quien pidió una solicitud de compra y quien eligió su cotización. Más de dos es un error del código que llama.
// El tipo de aviso (`kind`) y su audiencia de fábrica están en avisos-catalogo.js (AUD-47); la prueba del catálogo lo exige.
export async function notify(c,config,{kind,severity='info',module,title,body=null,entity=null,entityId=null,audience=null,audienceUserId=null,exceptUserId=null,exceptUserIds=[]}) {
 const fuera=audienceUserId?[]:[...new Set([exceptUserId,...exceptUserIds].filter(Boolean))];
 if(fuera.length>2) throw new Error(`aviso ${kind}: deja fuera a dos personas como máximo (068)`);
 // Canal «panel» desactivado en la configuración del laboratorio: no se registran avisos.
 const canales=(await currentSettings(c,config,'notificaciones.canales'))?.payload;
 if(canales&&canales.panel===false) return null;
 const rule=(await c.query('SELECT panel,audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind=$2',[config.labId,kind])).rows[0];
 if(rule&&!rule.panel) return null;
 const id=randomUUID();
 await c.query(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,body,entity,entity_id,audience_permission,audience_user_id,audience_except_user_id,
  audience_except_user_id_2) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[config.labId,id,kind,severity,module,title,body,entity,entityId,
  audienceUserId?null:rule?.audience_permission??audience,audienceUserId,fuera[0]??null,fuera[1]??null]);
 return id;
}
// AUD-48 (David, 2026-10-07): los avisos de un tipo sobre una entidad que ya no piden nada (p. ej., la solicitud de cancelación que
// anunciaban se resolvió) quedan como leídos para todos sus destinatarios: quien hoy los ve (usuario activo con su permiso de
// audiencia con alcance laboratorio, directo o por rol, como en authFor, o la persona a la que van dirigidos), menos quien dejan
// fuera. La marca es la de cada persona (notification_reads, 019), así que cada quien puede volver a dejarlo «no leído».
// AUD-96 (David, 2026-10-08; 071): además los marca como resueltos (notification_resolutions), y el panel muestra leído un aviso
// resuelto a cualquiera que lo vea, también a quien recibió el permiso de su audiencia después (src/modulos/avisos.js). Una
// resolución nueva retira los «no leído» que cada quien había dejado en esos avisos (notification_unread_marks): quedan leídos otra
// vez para todos, como con las marcas por persona. Devuelve cuántas marcas de lectura nuevas quedaron.
export async function marcarLeidoParaTodos(c,config,{kind,entity,entityId}) {
 const avisos=(await c.query(`SELECT id FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND entity=$3 AND entity_id=$4`,
  [config.labId,kind,entity,entityId])).rows.map(r=>r.id);
 if(!avisos.length) return 0;
 await c.query(`INSERT INTO notification_resolutions(laboratory_id,notification_id) SELECT $1,x FROM unnest($2::uuid[]) x ON CONFLICT DO NOTHING`,
  [config.labId,avisos]);
 await c.query('DELETE FROM notification_unread_marks WHERE laboratory_id=$1 AND notification_id=ANY($2::uuid[])',[config.labId,avisos]);
 return (await c.query(`INSERT INTO notification_reads(laboratory_id,notification_id,user_id)
  SELECT n.laboratory_id,n.id,u.id FROM notifications n JOIN users u ON u.laboratory_id=n.laboratory_id AND u.active
  WHERE n.laboratory_id=$1 AND n.kind=$2 AND n.entity=$3 AND n.entity_id=$4
   AND (u.id=n.audience_user_id OR EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id
     AND g.permission=n.audience_permission AND g.scope='laboratorio')
    OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
     WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission=n.audience_permission AND rp.scope='laboratorio'))
   AND u.id IS DISTINCT FROM n.audience_except_user_id AND u.id IS DISTINCT FROM n.audience_except_user_id_2
  ON CONFLICT DO NOTHING`,[config.labId,kind,entity,entityId])).rowCount;
}

// Fecha del laboratorio de un instante (zona IANA configurada, nunca la del navegador ni la de sesión).
export async function labToday(c,config) {
 return (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d',[config.laboratoryTimezone])).rows[0].d;
}
// Folio legible a partir de una columna IDENTITY: prefijo + número con relleno; solo presentación.
// El ancho es un mínimo: lpad truncaría un número más largo (folios repetidos a partir de 10^ancho).
export const folioSql=(prefix,column,width=5)=>`'${prefix}-'||lpad((${column})::text,greatest(${width},length((${column})::text)),'0')`;
