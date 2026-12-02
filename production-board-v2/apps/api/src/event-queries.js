import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ApiError,authFor} from './security.js';
import {parse,uuid} from './contracts.js';
import {requireLabPermission} from './resolutions.js';
import {defaultConsumers,deferredTypes} from './dispatcher.js';
import {EMPTY_RECIPE} from './inventory.js';
import {DemandError,validateSnapshot,CATEGORIES} from './effective-demand.js';
import {projectDispatcherError,projectCode} from './error-projection.js';
import {searchActiveSkus} from './sku-catalog.js';

// Incremento I · consultas administrativas de cuarentena. SOLO LECTURA: cada respuesta sale de una
// transacción REPEATABLE READ READ ONLY; laboratorio y actor del servidor; permiso
// inventario.resolver con alcance laboratorio (F1). Contrato: contracts/inventory-cuarentena.contract.md.
// Ningún texto histórico se devuelve en crudo: errores por catálogo (error-projection.js), campos de
// snapshots y demandas proyectados por tipo y longitud, sin truncar (null + lista de campos).
const PERMISSION='inventario.resolver';
export const MAX_RESPONSE_BYTES=262144;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TS=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const DECIMAL=/^(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const OUTCOME_STATUS=/^[a-z_]{1,40}$/;
const MAX={type:100,schema:20,code:100,unit:100,route:100,consumer:100,name:200,reason:500,decimal:60};
const INT4=2147483647;

// Instante UTC con microsegundos, generado en PostgreSQL (independiente de la zona de sesión).
const ts=expr=>`to_char((${expr}) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
// Token de estado: la ÚNICA definición es la función SQL public.event_state_token (migración 017),
// que también usa authorize_and_resume_v2 al escribir. Aquí solo se invoca sobre una fila con alias
// `a`. Describe el estado leído: no es permiso, firma ni sustituto de autenticación.
export function stateTokenSql(a) {
 return `public.event_state_token(${a}.laboratory_id,${a}.id,${a}.published_at,${a}.quarantined_at,${a}.next_attempt_at,${a}.attempt_count,${a}.selected_resolution_version,${a}.last_error)`;
}
// Argumento seguro para expandir arrays JSON: nunca se llama a jsonb_array_* sin comprobar el tipo.
const arrayOr=expr=>`(CASE WHEN jsonb_typeof(${expr})='array' THEN ${expr} ELSE '[]'::jsonb END)`;
const DEMAND=`(CASE WHEN jsonb_typeof(e.content)='object' THEN e.content->'demand' END)`;

// ── Proyección de campos ────────────────────────────────────────────────────────────────────
// Texto de columna tipada: fuera de contrato → null y nombre en `ooc`.
function dbText(value,max,name,ooc) {
 if(value===null||value===undefined) return null;
 if(typeof value==='string'&&value.length<=max) return value;
 ooc.push(name);return null;
}
// Campos de JSON histórico: tipo incorrecto → `inv`; texto demasiado largo → `ooc`. Nunca crudo.
function jsonText(value,max,name,inv,ooc,{optional=false}={}) {
 if(typeof value==='string') {if(value.length<=max) return value;ooc.push(name);return null;}
 if((value===null||value===undefined)&&optional) return null;
 inv.push(name);return null;
}
function jsonUuid(value,name,inv) {if(typeof value==='string'&&UUID.test(value)) return value;inv.push(name);return null;}
function jsonDecimal(value,name,inv,ooc,{optional=false}={}) {
 if(typeof value==='string'&&DECIMAL.test(value)) {if(value.length<=MAX.decimal) return value;ooc.push(name);return null;}
 if((value===null||value===undefined)&&optional) return null;
 inv.push(name);return null;
}
const smallInt=v=>Number.isInteger(v)&&v>=0&&v<=INT4?v:null;

export function registerEventQueries(app,pool,config,{consumers=defaultConsumers,deferred=deferredTypes}={}) {
 // Misma expresión que dispatcher.js:27 sobre las mismas listas: tipos excluidos de la selección.
 const excluded=deferred.filter(t=>!(Object.hasOwn(consumers,t)&&consumers[t]?.length));
 const registered=type=>Object.hasOwn(consumers,type)&&consumers[type].length>0;

 const cursorParam=z.string().min(1).max(600).regex(/^[A-Za-z0-9_-]+$/).optional();
 const limit=(max,def)=>z.coerce.number().int().min(1).max(max).optional().default(def);
 const eventParams=z.strictObject({eventId:uuid});
 const positive=z.string().regex(/^[1-9][0-9]{0,9}$/).transform(Number).refine(n=>n<=INT4);
 const binding=parts=>createHash('sha256').update(JSON.stringify([config.labId,...parts])).digest('base64url').slice(0,32);
 const encodeCursor=(bind,p)=>Buffer.from(JSON.stringify({v:1,f:bind,p})).toString('base64url');
 const invalidCursor=()=>new ApiError(400,'CURSOR_INVALIDO','Cursor inválido; vuelve a la primera página.');
 function decodeCursor(value,bind,schema) {
  if(value===undefined) return null;
  let raw;
  try {raw=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));} catch {throw invalidCursor();}
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.v!==1||typeof raw.f!=='string') throw invalidCursor();
  if(raw.f!==bind) throw new ApiError(400,'CURSOR_INCOMPATIBLE','El cursor pertenece a otra consulta; vuelve a la primera página.');
  const r=schema.safeParse(raw.p);
  if(!r.success) throw invalidCursor();
  return r.data;
 }
 const P={
  seq:z.strictObject({s:z.string().regex(/^[1-9][0-9]{0,18}$/)}),
  ord:z.strictObject({o:z.number().int().min(1).max(INT4)}),
  ver:z.strictObject({v:z.number().int().min(1).max(INT4)}),
  resLine:z.strictObject({w:z.number().int().min(1).max(INT4),l:z.number().int().min(0).max(INT4)}),
  audit:z.strictObject({t:z.string().regex(TS),k:z.enum(['autorizacion','cierre_intencion','reintento']),i:z.string().regex(UUID),a:z.string().regex(UUID)}),
  reservation:z.strictObject({p:z.number().int().min(1).max(INT4),s:z.string().regex(UUID),i:z.string().regex(UUID)}),
  sku:z.strictObject({i:z.string().regex(UUID)}),
 };

 async function readOnly(fn) {
  const c=await pool.connect();
  try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result=await fn(c);await c.query('COMMIT');return result;}
  catch(e) {await c.query('ROLLBACK').catch(()=>{});throw e;} finally {c.release();}
 }
 // Sesión (401) → permiso (403, sin revelar existencia) → parámetros → cursor → recurso (404).
 // El tamaño se mide en bytes UTF-8 del JSON serializado; nunca se trunca para que quepa.
 function route(path,handler) {
  app.get(path,{config:{acceso:{permisos:[PERMISSION]}}},req=>readOnly(async c=>{
   const auth=await authFor(c,config,req.cookies.innovatech_session);
   requireLabPermission(auth,PERMISSION);
   const result=await handler(c,req);
   if(Buffer.byteLength(JSON.stringify(result),'utf8')>MAX_RESPONSE_BYTES) throw new ApiError(500,'RESPUESTA_EXCEDE_LIMITE','La respuesta excede el límite del contrato.');
   return result;
  }));
 }
 const evaluatedAt=async c=>(await c.query(`SELECT ${ts('clock_timestamp()')} AS t`)).rows[0].t;

 async function loadEvent(c,eventId) {
  const row=(await c.query(`WITH now AS MATERIALIZED (SELECT clock_timestamp() AS t)
   SELECT e.id,e.sequence::text AS sequence,e.type,e.schema_version,e.order_id,${ts('e.created_at')} AS created_at,e.attempt_count,
    ${ts('e.next_attempt_at')} AS next_attempt_at,${ts('e.quarantined_at')} AS quarantined_at,${ts('e.published_at')} AS published_at,
    e.selected_resolution_version,e.last_error,coalesce(e.next_attempt_at>now.t,false) AS backoff_due,${ts('now.t')} AS evaluated_at,
    ${stateTokenSql('e')} AS state_token
   FROM business_events e CROSS JOIN now WHERE e.laboratory_id=$1 AND e.id=$2`,[config.labId,eventId])).rows[0];
  if(!row) throw new ApiError(404,'EVENTO_INEXISTENTE','Evento inexistente.');
  return row;
 }
 function stateOf(r) {
  if(r.published_at) return 'procesado';
  if(r.quarantined_at) return 'cuarentena';
  if(excluded.includes(r.type)) return 'diferido';
  if(r.backoff_due) return 'backoff';
  return 'pendiente';
 }
 const isOrderEvent=r=>r.type==='orden_enviada'&&r.schema_version==='2';
 // Validez estructural con el MISMO validador que usan el consumidor y el comando.
 function snapshotStatus(r,content) {
  if(!isOrderEvent(r)) return {status:'no_aplica',error:null};
  try {validateSnapshot(content);return {status:'valido',error:null};}
  catch(e) {if(e instanceof DemandError) return {status:'invalido',error:projectCode(e.code)};throw e;}
 }
 // Indicador de lectura (F2). No autoriza escrituras: el comando futuro revalida bajo bloqueo.
 const admitted=(r,error,snapshot)=>!r.published_at&&Boolean(r.quarantined_at)&&isOrderEvent(r)&&error?.code==='DEMANDA_CRITICA_VACIA'&&snapshot.status==='valido';
 // H-14 (056): en cuarentena por cualquier otro error se puede reintentar (informativo: el comando revalida bajo bloqueo).
 const retryAdmitted=(r,error)=>!r.published_at&&Boolean(r.quarantined_at)&&error?.code!=='DEMANDA_CRITICA_VACIA';
 const base=e=>({event_id:e.id,evaluated_at:e.evaluated_at,state_token:e.state_token});

 // ── O1 · Bandeja de cuarentena ───────────────────────────────────────────────────────────
 route('/api/v1/inventario/eventos/cuarentena',async(c,req)=>{
  const q=parse(z.strictObject({limit:limit(50,20),cursor:cursorParam}),req.query);
  const bind=binding(['cuarentena']);
  const pos=decodeCursor(q.cursor,bind,P.seq);
  const evaluated_at=await evaluatedAt(c);
  const rows=(await c.query(`SELECT e.id,e.sequence::text AS sequence,e.type,e.schema_version,e.order_id,${ts('e.created_at')} AS created_at,
    ${ts('e.quarantined_at')} AS quarantined_at,${ts('e.published_at')} AS published_at,e.attempt_count,e.last_error,e.selected_resolution_version,
    ${stateTokenSql('e')} AS state_token
   FROM business_events e WHERE e.laboratory_id=$1 AND e.published_at IS NULL AND e.quarantined_at IS NOT NULL
    AND ($2::bigint IS NULL OR e.sequence<$2::bigint) ORDER BY e.sequence DESC LIMIT $3`,[config.labId,pos?.s??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const errors=new Map(page.map(r=>[r.id,projectDispatcherError(r.last_error)]));
  // Solo los candidatos por código necesitan el contenido para validar la estructura.
  const candidates=page.filter(r=>isOrderEvent(r)&&errors.get(r.id)?.code==='DEMANDA_CRITICA_VACIA').map(r=>r.id);
  const contents=new Map(candidates.length?(await c.query('SELECT id,content FROM business_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,candidates])).rows.map(r=>[r.id,r.content]):[]);
  const items=page.map(r=>{
   const ooc=[],error=errors.get(r.id);
   const snapshot=contents.has(r.id)?snapshotStatus(r,contents.get(r.id)):{status:'no_evaluado'};
   return {event_id:r.id,sequence:r.sequence,type:dbText(r.type,MAX.type,'type',ooc),schema_version:dbText(r.schema_version,MAX.schema,'schema_version',ooc),
    order_id:r.order_id,created_at:r.created_at,quarantined_at:r.quarantined_at,attempt_count:r.attempt_count,error,
    resolution_admitted:admitted(r,error,snapshot),retry_admitted:retryAdmitted(r,error),state_token:r.state_token,
    selected_resolution_version:r.selected_resolution_version,out_of_contract_fields:ooc};
  });
  return {evaluated_at,items,next_cursor:rows.length>q.limit?encodeCursor(bind,{s:page.at(-1).sequence}):null};
 });

 // ── O2 · Cabecera del evento ─────────────────────────────────────────────────────────────
 route('/api/v1/inventario/eventos/:eventId',async(c,req)=>{
  const {eventId}=parse(eventParams,req.params);parse(z.strictObject({}),req.query);
  const e=await loadEvent(c,eventId);
  const meta=(await c.query(`SELECT
    CASE WHEN jsonb_typeof(${DEMAND})='array' THEN jsonb_array_length(${DEMAND}) END AS works_total,
    CASE WHEN jsonb_typeof(${DEMAND})='array' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(${arrayOr(DEMAND)}) d
      WHERE jsonb_typeof(d) IS DISTINCT FROM 'object' OR jsonb_typeof(CASE WHEN jsonb_typeof(d)='object' THEN d->'lines' END) IS DISTINCT FROM 'array')
     THEN (SELECT coalesce(sum(CASE WHEN jsonb_typeof(d)='object' AND jsonb_typeof(d->'lines')='array' THEN jsonb_array_length(d->'lines') ELSE 0 END),0)::int
      FROM jsonb_array_elements(${arrayOr(DEMAND)}) d) END AS lines_total,
    (SELECT count(*)::int FROM event_resolutions r WHERE r.laboratory_id=e.laboratory_id AND r.event_id=e.id) AS resolutions,
    (SELECT count(*)::int FROM resume_audit a WHERE a.laboratory_id=e.laboratory_id AND a.event_id=e.id) AS audits,
    (SELECT count(*)::int FROM resolucion_intent_closures x WHERE x.laboratory_id=e.laboratory_id AND x.event_id=e.id) AS closures,
    (SELECT count(*)::int FROM stock_reservations s WHERE s.laboratory_id=e.laboratory_id AND s.source_event_id=e.id) AS reservations,
    (SELECT count(*)::int FROM event_deliveries d WHERE d.laboratory_id=e.laboratory_id AND d.event_id=e.id) AS deliveries,
    CASE WHEN e.type='orden_enviada' AND e.schema_version='2' THEN e.content END AS content
   FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`,[config.labId,eventId])).rows[0];
  const ooc=[],error=projectDispatcherError(e.last_error);
  const snap=snapshotStatus(e,meta.content);
  const names=registered(e.type)?[...new Set(consumers[e.type].map(x=>x.name))]:[];
  const deliveries=names.length?(await c.query(`SELECT consumer,${ts('delivered_at')} AS delivered_at,outcome FROM event_deliveries
    WHERE laboratory_id=$1 AND event_id=$2 AND consumer=ANY($3::text[]) ORDER BY consumer`,[config.labId,eventId,names])).rows:[];
  return {evaluated_at:e.evaluated_at,
   event:{event_id:e.id,sequence:e.sequence,type:dbText(e.type,MAX.type,'type',ooc),schema_version:dbText(e.schema_version,MAX.schema,'schema_version',ooc),order_id:e.order_id,created_at:e.created_at},
   state:{state:stateOf(e),processor:{registered:registered(e.type),deferred:deferred.includes(e.type)},attempt_count:e.attempt_count,next_attempt_at:e.next_attempt_at,
    quarantined_at:e.quarantined_at,published_at:e.published_at,selected_resolution_version:e.selected_resolution_version,state_token:e.state_token},
   error,resolution_admitted:admitted(e,error,snap),retry_admitted:retryAdmitted(e,error),
   snapshot:{status:snap.status,error:snap.error,works_total:isOrderEvent(e)?meta.works_total:null,lines_total:isOrderEvent(e)?meta.lines_total:null},
   totals:{resolutions:meta.resolutions,audits:meta.audits,closures:meta.closures,reservations:meta.reservations,deliveries:meta.deliveries},
   deliveries:deliveries.map(d=>{
    const o=d.outcome&&typeof d.outcome==='object'&&!Array.isArray(d.outcome)?d.outcome:{};
    return {consumer:dbText(d.consumer,MAX.consumer,'consumer',ooc),delivered_at:d.delivered_at,
     outcome:{status:typeof o.status==='string'&&OUTCOME_STATUS.test(o.status)?o.status:null,
      resolution_version:Number.isInteger(o.resolution_version)&&o.resolution_version>=1&&o.resolution_version<=INT4?o.resolution_version:null,
      reserved:smallInt(o.reserved),shortages:smallInt(o.shortages),lines:smallInt(o.lines)}};
   }),
   out_of_contract_fields:[...new Set(ooc)]};
 });

 // ── O2a · Trabajos del snapshot (sin líneas embebidas) ──────────────────────────────────
 route('/api/v1/inventario/eventos/:eventId/trabajos',async(c,req)=>{
  const {eventId}=parse(eventParams,req.params);
  const q=parse(z.strictObject({limit:limit(50,20),cursor:cursorParam}),req.query);
  const bind=binding(['trabajos',eventId]);
  const pos=decodeCursor(q.cursor,bind,P.ord);
  const e=await loadEvent(c,eventId);
  if(!isOrderEvent(e)) return {...base(e),demand_status:'no_aplica',works_total:null,items:[],next_cursor:null};
  const works_total=(await c.query(`SELECT CASE WHEN jsonb_typeof(${DEMAND})='array' THEN jsonb_array_length(${DEMAND}) END AS n
   FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`,[config.labId,eventId])).rows[0].n;
  if(works_total===null) return {...base(e),demand_status:'invalido',works_total:null,items:[],next_cursor:null};
  const rows=(await c.query(`SELECT d.ord::int AS ord,jsonb_typeof(d.elem) AS elem_type,
    CASE WHEN jsonb_typeof(d.elem)='object' THEN d.elem->'work_id' END AS work_id,
    CASE WHEN jsonb_typeof(d.elem)='object' THEN d.elem->'category' END AS category,
    CASE WHEN jsonb_typeof(d.elem)='object' THEN d.elem ? 'warnings' END AS has_warnings,
    CASE WHEN jsonb_typeof(d.elem)='object' THEN d.elem->'warnings' END AS warnings,
    CASE WHEN jsonb_typeof(d.elem)='object' THEN d.elem ? 'lines' END AS has_lines,
    CASE WHEN jsonb_typeof(d.elem)='object' THEN jsonb_typeof(d.elem->'lines') END AS lines_type,
    CASE WHEN jsonb_typeof(d.elem)='object' AND jsonb_typeof(d.elem->'lines')='array' THEN jsonb_array_length(d.elem->'lines') END AS lines_total
   FROM business_events e CROSS JOIN LATERAL jsonb_array_elements(${arrayOr(DEMAND)}) WITH ORDINALITY AS d(elem,ord)
   WHERE e.laboratory_id=$1 AND e.id=$2 AND d.ord>$3 ORDER BY d.ord LIMIT $4`,[config.labId,eventId,pos?.o??0,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const items=page.map(r=>{
   if(r.elem_type!=='object') return {ordinal:r.ord,element_status:'invalido',work_id:null,category:null,warnings:[],warnings_unrecognized:0,lines_status:'invalido',lines_total:null,invalid_fields:['elemento']};
   const inv=[];
   const work_id=jsonUuid(r.work_id,'work_id',inv);
   const category=typeof r.category==='string'&&CATEGORIES.has(r.category)?r.category:(inv.push('category'),null);
   let warnings=[],unrecognized=0;
   if(Array.isArray(r.warnings)) {warnings=[...new Set(r.warnings.filter(w=>w===EMPTY_RECIPE))];unrecognized=r.warnings.filter(w=>w!==EMPTY_RECIPE).length;}
   else if(r.has_warnings) inv.push('warnings');
   const lines_status=r.lines_type==='array'?'lista':r.has_lines?'invalido':'ausente';
   if(lines_status!=='lista') inv.push('lines');
   return {ordinal:r.ord,element_status:'objeto',work_id,category,warnings,warnings_unrecognized:unrecognized,lines_status,lines_total:r.lines_total,invalid_fields:inv};
  });
  return {...base(e),demand_status:'lista',works_total,items,next_cursor:rows.length>q.limit?encodeCursor(bind,{o:page.at(-1).ord}):null};
 });

 // ── O2b · Líneas de un trabajo del snapshot ─────────────────────────────────────────────
 route('/api/v1/inventario/eventos/:eventId/trabajos/:ordinal/lineas',async(c,req)=>{
  const {eventId,ordinal}=parse(z.strictObject({eventId:uuid,ordinal:positive}),req.params);
  const q=parse(z.strictObject({limit:limit(50,50),cursor:cursorParam}),req.query);
  const bind=binding(['lineas',eventId,ordinal]);
  const pos=decodeCursor(q.cursor,bind,P.ord);
  const e=await loadEvent(c,eventId);
  const workSql=`(SELECT CASE WHEN jsonb_typeof(${DEMAND})='array' THEN ${DEMAND}->($3::int-1) END)`;
  const meta=isOrderEvent(e)?(await c.query(`SELECT w IS NOT NULL AS present,jsonb_typeof(w) AS work_type,
    CASE WHEN jsonb_typeof(w)='object' THEN w ? 'lines' END AS has_lines,
    CASE WHEN jsonb_typeof(w)='object' THEN jsonb_typeof(w->'lines') END AS lines_type,
    CASE WHEN jsonb_typeof(w)='object' AND jsonb_typeof(w->'lines')='array' THEN jsonb_array_length(w->'lines') END AS lines_total
   FROM business_events e CROSS JOIN LATERAL (SELECT ${workSql} AS w) x WHERE e.laboratory_id=$1 AND e.id=$2`,[config.labId,eventId,ordinal])).rows[0]:null;
  if(!meta?.present) throw new ApiError(404,'TRABAJO_INEXISTENTE','El snapshot no tiene un trabajo en esa posición.');
  const lines_status=meta.work_type!=='object'?'invalido':meta.lines_type==='array'?'lista':meta.has_lines?'invalido':'ausente';
  const head={...base(e),work_ordinal:ordinal,lines_status,lines_total:meta.lines_total};
  if(lines_status!=='lista') return {...head,items:[],next_cursor:null};
  const rows=(await c.query(`SELECT l.ord::int AS ord,l.line FROM business_events e CROSS JOIN LATERAL (SELECT ${workSql} AS w) x
   CROSS JOIN LATERAL jsonb_array_elements(${arrayOr("(CASE WHEN jsonb_typeof(x.w)='object' THEN x.w->'lines' END)")}) WITH ORDINALITY AS l(line,ord)
   WHERE e.laboratory_id=$1 AND e.id=$2 AND l.ord>$4 ORDER BY l.ord LIMIT $5`,[config.labId,eventId,ordinal,pos?.o??0,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const items=page.map(({ord,line})=>{
   if(!line||typeof line!=='object'||Array.isArray(line))
    return {ordinal:ord,element_status:'invalido',sku_id:null,sku_code:null,quantity:null,unit:null,per_unit:null,route_node:null,invalid_fields:['elemento'],out_of_contract_fields:[]};
   const inv=[],ooc=[];
   return {ordinal:ord,element_status:'objeto',sku_id:jsonUuid(line.sku_id,'sku_id',inv),sku_code:jsonText(line.sku_code,MAX.code,'sku_code',inv,ooc,{optional:true}),
    quantity:jsonDecimal(line.quantity,'quantity',inv,ooc),unit:jsonText(line.unit,MAX.unit,'unit',inv,ooc),
    per_unit:jsonDecimal(line.per_unit,'per_unit',inv,ooc,{optional:true}),route_node:jsonText(line.route_node,MAX.route,'route_node',inv,ooc,{optional:true}),
    invalid_fields:inv,out_of_contract_fields:ooc};
  });
  return {...head,items,next_cursor:rows.length>q.limit?encodeCursor(bind,{o:page.at(-1).ord}):null};
 });

 // ── O3 · Versiones de resolución ─────────────────────────────────────────────────────────
 route('/api/v1/inventario/eventos/:eventId/resoluciones',async(c,req)=>{
  const {eventId}=parse(eventParams,req.params);
  const q=parse(z.strictObject({limit:limit(20,10),cursor:cursorParam}),req.query);
  const bind=binding(['resoluciones',eventId]);
  const pos=decodeCursor(q.cursor,bind,P.ver);
  const e=await loadEvent(c,eventId);
  const D='r.authorized_demand';
  const rows=(await c.query(`SELECT r.version,r.authorized_by,u.display_name,r.reason,${ts('r.authorized_at')} AS authorized_at,
    CASE WHEN jsonb_typeof(${D})='array' THEN jsonb_array_length(${D}) END AS works_total,
    CASE WHEN jsonb_typeof(${D})='array' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(${arrayOr(D)}) w
      WHERE jsonb_typeof(w) IS DISTINCT FROM 'object' OR jsonb_typeof(CASE WHEN jsonb_typeof(w)='object' THEN w->'lines' END) IS DISTINCT FROM 'array')
     THEN (SELECT coalesce(sum(CASE WHEN jsonb_typeof(w)='object' AND jsonb_typeof(w->'lines')='array' THEN jsonb_array_length(w->'lines') ELSE 0 END),0)::int
      FROM jsonb_array_elements(${arrayOr(D)}) w) END AS lines_total,
    (SELECT count(*)::int FROM resolution_rectifications x WHERE (x.laboratory_id,x.event_id,x.version)=(r.laboratory_id,r.event_id,r.version)) AS rectifications_total
   FROM event_resolutions r JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.authorized_by)
   WHERE r.laboratory_id=$1 AND r.event_id=$2 AND ($3::int IS NULL OR r.version<$3) ORDER BY r.version DESC LIMIT $4`,[config.labId,eventId,pos?.v??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const items=page.map(r=>{
   const ooc=[];
   return {version:r.version,selected:r.version===e.selected_resolution_version,
    authorized_by:{user_id:r.authorized_by,display_name:dbText(r.display_name,MAX.name,'authorized_by.display_name',ooc)},
    reason:dbText(r.reason,MAX.reason,'reason',ooc),authorized_at:r.authorized_at,works_total:r.works_total,lines_total:r.lines_total,
    demand_status:r.works_total!==null&&r.lines_total!==null?'lista':'invalido',rectifications_total:r.rectifications_total,out_of_contract_fields:ooc};
  });
  return {...base(e),selected_resolution_version:e.selected_resolution_version,items,next_cursor:rows.length>q.limit?encodeCursor(bind,{v:page.at(-1).version}):null};
 });

 // ── O3a · Contenido de una versión (trabajo, línea; una fila por trabajo sin líneas) ────
 route('/api/v1/inventario/eventos/:eventId/resoluciones/:version/lineas',async(c,req)=>{
  const {eventId,version}=parse(z.strictObject({eventId:uuid,version:positive}),req.params);
  const q=parse(z.strictObject({limit:limit(50,50),cursor:cursorParam}),req.query);
  const bind=binding(['resolucion-lineas',eventId,version]);
  const pos=decodeCursor(q.cursor,bind,P.resLine);
  const e=await loadEvent(c,eventId);
  const exists=(await c.query('SELECT 1 FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 AND version=$3',[config.labId,eventId,version])).rowCount;
  if(!exists) throw new ApiError(404,'RESOLUCION_INEXISTENTE','La versión de resolución no existe para este evento.');
  const rows=(await c.query(`SELECT w.ord::int AS work_ord,jsonb_typeof(w.elem) AS work_type,
    CASE WHEN jsonb_typeof(w.elem)='object' THEN w.elem->'work_id' END AS work_id,
    CASE WHEN jsonb_typeof(w.elem)='object' THEN jsonb_typeof(w.elem->'lines') END AS lines_type,
    coalesce(l.ord,0)::int AS line_ord,l.line
   FROM event_resolutions r CROSS JOIN LATERAL jsonb_array_elements(${arrayOr('r.authorized_demand')}) WITH ORDINALITY AS w(elem,ord)
   LEFT JOIN LATERAL jsonb_array_elements(${arrayOr("(CASE WHEN jsonb_typeof(w.elem)='object' THEN w.elem->'lines' END)")}) WITH ORDINALITY AS l(line,ord) ON true
   WHERE r.laboratory_id=$1 AND r.event_id=$2 AND r.version=$3 AND (w.ord,coalesce(l.ord,0))>($4::bigint,$5::bigint)
   ORDER BY w.ord,coalesce(l.ord,0) LIMIT $6`,[config.labId,eventId,version,pos?.w??0,pos?.l??0,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const items=page.map(r=>{
   const inv=[],ooc=[];
   const work_id=r.work_type==='object'?jsonUuid(r.work_id,'work_id',inv):(inv.push('trabajo'),null);
   if(r.line_ord===0) {
    if(r.work_type==='object'&&r.lines_type!=='array') inv.push('lines');
    return {work_ordinal:r.work_ord,work_id,line_ordinal:null,kind:'trabajo_sin_lineas',element_status:inv.length?'invalido':'objeto',sku_id:null,quantity:null,unit:null,invalid_fields:inv,out_of_contract_fields:ooc};
   }
   const line=r.line;
   if(!line||typeof line!=='object'||Array.isArray(line))
    return {work_ordinal:r.work_ord,work_id,line_ordinal:r.line_ord,kind:'linea',element_status:'invalido',sku_id:null,quantity:null,unit:null,invalid_fields:[...inv,'elemento'],out_of_contract_fields:ooc};
   return {work_ordinal:r.work_ord,work_id,line_ordinal:r.line_ord,kind:'linea',element_status:'objeto',sku_id:jsonUuid(line.sku_id,'sku_id',inv),
    quantity:jsonDecimal(line.quantity,'quantity',inv,ooc),unit:jsonText(line.unit,MAX.unit,'unit',inv,ooc),invalid_fields:inv,out_of_contract_fields:ooc};
  });
  const last=page.at(-1);
  return {...base(e),version,items,next_cursor:rows.length>q.limit?encodeCursor(bind,{w:last.work_ord,l:last.line_ord}):null};
 });

 // ── O4 · Auditoría: autorizaciones, cierres de intención (incremento IV) y reintentos (056) ─
 // Una sola secuencia con tipo explícito. Orden total: (instante DESC, tipo DESC, identificador DESC,
 // actor DESC) con colación "C". El identificador es resume_audit.id (autorización), la clave de la
 // operación (cierre; única junto con el actor) o event_retries.id (reintento). Ni un cierre ni un
 // reintento tienen versión de resolución. La ligadura del cursor cambió ('auditoria-v2'): un cursor
 // anterior responde 400 CURSOR_INCOMPATIBLE. Sumar el tipo «reintento» no cambia el orden: los
 // cursores 'auditoria-v2' siguen valiendo.
 route('/api/v1/inventario/eventos/:eventId/auditoria',async(c,req)=>{
  const {eventId}=parse(eventParams,req.params);
  const q=parse(z.strictObject({limit:limit(20,20),cursor:cursorParam}),req.query);
  const bind=binding(['auditoria-v2',eventId]);
  const pos=decodeCursor(q.cursor,bind,P.audit);
  const e=await loadEvent(c,eventId);
  const rows=(await c.query(`WITH entries AS (
    SELECT 'autorizacion'::text AS kind,a.created_at AS at,a.id::text AS entry_id,a.actor_id,a.operation_id,a.reason,a.previous_selected_version,a.new_selected_version,
     a.previous_attempt_count,a.previous_quarantined_at,a.previous_next_attempt_at,a.previous_last_error
    FROM resume_audit a WHERE a.laboratory_id=$1 AND a.event_id=$2
    UNION ALL
    SELECT 'cierre_intencion',x.closed_at,x.operation_id::text,x.actor_id,x.operation_id,x.reason,NULL,NULL,NULL,NULL,NULL,NULL
    FROM resolucion_intent_closures x WHERE x.laboratory_id=$1 AND x.event_id=$2
    UNION ALL
    SELECT 'reintento',r.created_at,r.id::text,r.actor_id,r.operation_id,r.reason,NULL,NULL,r.previous_attempt_count,r.previous_quarantined_at,
     r.previous_next_attempt_at,r.previous_last_error
    FROM event_retries r WHERE r.laboratory_id=$1 AND r.event_id=$2)
   SELECT n.kind,${ts('n.at')} AS at_text,n.entry_id,n.actor_id,u.display_name,n.operation_id,n.reason,n.previous_selected_version,n.new_selected_version,
    n.previous_attempt_count,${ts('n.previous_quarantined_at')} AS previous_quarantined_at,${ts('n.previous_next_attempt_at')} AS previous_next_attempt_at,n.previous_last_error
   FROM entries n JOIN users u ON (u.laboratory_id,u.id)=($1,n.actor_id)
   WHERE ($3::timestamptz IS NULL OR (n.at,n.kind COLLATE "C",n.entry_id COLLATE "C",n.actor_id)<($3::timestamptz,$4::text COLLATE "C",$5::text COLLATE "C",$6::uuid))
   ORDER BY n.at DESC,n.kind COLLATE "C" DESC,n.entry_id COLLATE "C" DESC,n.actor_id DESC LIMIT $7`,
   [config.labId,eventId,pos?.t??null,pos?.k??null,pos?.i??null,pos?.a??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const items=page.map(r=>{
   const ooc=[],actor={user_id:r.actor_id,display_name:dbText(r.display_name,MAX.name,'actor.display_name',ooc)};
   if(r.kind==='cierre_intencion') return {kind:'cierre_intencion',entry_id:r.entry_id,created_at:r.at_text,actor,operation_id:r.operation_id,
    reason:dbText(r.reason,MAX.reason,'reason',ooc),out_of_contract_fields:ooc};
   // H-14 (056): reintento sin resolución de demanda; el evento volvió a la cola con el contador en cero.
   if(r.kind==='reintento') return {kind:'reintento',entry_id:r.entry_id,created_at:r.at_text,actor,operation_id:r.operation_id,reason:dbText(r.reason,MAX.reason,'reason',ooc),
    previous_attempt_count:r.previous_attempt_count,previous_quarantined_at:r.previous_quarantined_at,previous_next_attempt_at:r.previous_next_attempt_at,
    previous_error:projectDispatcherError(r.previous_last_error),out_of_contract_fields:ooc};
   return {kind:'autorizacion',entry_id:r.entry_id,audit_id:r.entry_id,created_at:r.at_text,actor,operation_id:r.operation_id,reason:dbText(r.reason,MAX.reason,'reason',ooc),
    previous_selected_version:r.previous_selected_version,new_selected_version:r.new_selected_version,previous_attempt_count:r.previous_attempt_count,
    previous_quarantined_at:r.previous_quarantined_at,previous_next_attempt_at:r.previous_next_attempt_at,previous_error:projectDispatcherError(r.previous_last_error),out_of_contract_fields:ooc};
  });
  const last=page.at(-1);
  return {...base(e),items,next_cursor:rows.length>q.limit?encodeCursor(bind,{t:last.at_text,k:last.kind,i:last.entry_id,a:last.actor_id}):null};
 });

 // ── O5 · Reservas creadas por el evento ──────────────────────────────────────────────────
 route('/api/v1/inventario/eventos/:eventId/reservas',async(c,req)=>{
  const {eventId}=parse(eventParams,req.params);
  const q=parse(z.strictObject({limit:limit(50,20),cursor:cursorParam}),req.query);
  const bind=binding(['reservas',eventId]);
  const pos=decodeCursor(q.cursor,bind,P.reservation);
  const e=await loadEvent(c,eventId);
  const rows=(await c.query(`SELECT r.id,r.work_id,w.position,r.sku_id,s.code AS sku_code,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,
    r.unit,r.status,r.warehouse_id
   FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
   WHERE r.laboratory_id=$1 AND r.source_event_id=$2 AND ($3::int IS NULL OR (w.position,r.sku_id,r.id)>($3::int,$4::uuid,$5::uuid))
   ORDER BY w.position,r.sku_id,r.id LIMIT $6`,[config.labId,eventId,pos?.p??null,pos?.s??null,pos?.i??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  const items=page.map(r=>{
   const ooc=[];
   return {reservation_id:r.id,work_id:r.work_id,work_position:r.position,sku_id:r.sku_id,sku_code:dbText(r.sku_code,MAX.code,'sku_code',ooc),
    quantity:r.quantity,fulfilled:r.fulfilled,unit:dbText(r.unit,MAX.unit,'unit',ooc),status:r.status,warehouse_id:r.warehouse_id,out_of_contract_fields:ooc};
  });
  const last=page.at(-1);
  return {...base(e),items,next_cursor:rows.length>q.limit?encodeCursor(bind,{p:last.position,s:last.sku_id,i:last.id}):null};
 });

 // ── O6 · Búsqueda mínima de SKU (F4): solo inventario.resolver; sin almacenes ────────────
 route('/api/v1/inventario/resoluciones/skus',async(c,req)=>{
  const q=parse(z.strictObject({q:z.string().max(100).optional().default(''),limit:limit(50,20),cursor:cursorParam}),req.query);
  const bind=binding(['skus',q.q]);
  const pos=decodeCursor(q.cursor,bind,P.sku);
  let afterCode=null;
  if(pos) {
   afterCode=(await c.query('SELECT code FROM skus WHERE laboratory_id=$1 AND id=$2',[config.labId,pos.i])).rows[0]?.code??null;
   if(afterCode===null) throw invalidCursor();
  }
  const rows=await searchActiveSkus(c,config,{q:q.q,limit:q.limit,afterCode});
  const page=rows.slice(0,q.limit);
  const items=page.map(r=>{
   const ooc=[];
   return {sku_id:r.sku_id,code:dbText(r.code,MAX.code,'code',ooc),name:dbText(r.name,MAX.name,'name',ooc),unit:dbText(r.unit,MAX.unit,'unit',ooc),out_of_contract_fields:ooc};
  });
  return {items,next_cursor:rows.length>q.limit?encodeCursor(bind,{i:page.at(-1).sku_id}):null};
 });
}
