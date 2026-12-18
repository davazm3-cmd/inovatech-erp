import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError,authFor} from '../security.js';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {mensajeNombreArchivoLargo} from '../../../../shared/captura-textos.mjs';
import {commandRunner} from '../commands.js';
import {commandRoute,readRoute,readOnly,preautorizar,receiptFrom,labScope,guarded,notify} from '../comun.js';
import {eventoOrden} from '../dominio/ordenes.js';
import {autorizarActorCaptura,customerContext} from '../customer-access.js';
import {cuerpoBorradorCaptura,archivosDeclaradosCaptura,notaInternaAltaCaptura,prioridadAltaCaptura} from '../dominio/captura-ordenes-contrato.js';
import {guardarOrdenCaptura} from '../dominio/captura-ordenes.js';
import {validarSolicitudCaptura} from '../dominio/captura-validacion-agregada.js';
import {guardarNuevoPedidoPortal,autoridadCostoNuevoPortal} from '../dominio/captura-portal-cotizacion.js';
import {guardarCotizacionCaptura} from '../dominio/captura-cotizacion-registro.js';
import {publicarPresupuestoCaptura} from '../dominio/captura-presupuesto-ciclo.js';
import {aceptarPedidoCaptura,propuestasFechasOrdenCaptura} from '../dominio/captura-revision.js';
import {aplicarAccionCiclo,ERRORES_CICLO_CAPTURA} from '../dominio/captura-ciclo.js';
import {exigirElementoCaptura} from '../dominio/captura-elementos.js';
import {exigirDatosBarraCaptura} from '../dominio/captura-barras.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {requireSettingsCaptura} from '../dominio/captura-configuracion.js';
import {crearAlmacenamientoArchivos} from '../dominio/almacenamiento-archivos.js';
import {bloquearClaveDuplicadoCaptura,comprobarDuplicadosCaptura,registrarRechazoDuplicadoCaptura,rechazarDuplicadoCaptura} from '../dominio/captura-duplicados.js';
import {TIPOS,extension} from '../dominio/archivos.js';
import {procesarFotoCaptura} from '../dominio/procesarFotoCaptura.js';
import {textoContenidoNoCoincide,textoLimiteArchivos} from '../../../../shared/captura-textos-archivos.mjs';
import {validarEnlaceEscaneo} from '../dominio/captura-archivos.js';

const MAX_BYTES=73400320;
const prepParams=z.strictObject({id:uuid});
const prepBody=z.strictObject({context_id:uuid,customer_id:uuid,requesting_dentist_id:uuid});
const fileMeta=z.strictObject({nombre:textoCaptura(200,mensajeNombreArchivoLargo).min(1).refine(v=>!/[\\/]/.test(v)&&!v.startsWith('.')),visibilidad:z.enum(['compartida','comercial','interna']),categoria:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional()});
const linkBody=z.strictObject({context_id:uuid,url:z.string().min(1),additional:z.boolean().optional().default(false),replaces_link_id:uuid.nullable().optional().default(null)});
const discardBody=z.strictObject({context_id:uuid});
// David (2026-12-18): la orden que levanta el laboratorio nace aceptada. Recepción puede fijar la fecha compromiso de un trabajo; si
// no la fija (committed_due_date null), se usa la fecha propuesta por los días hábiles del concepto, y la respuesta a la fecha deseada
// (requested_due_date_response null) se deduce de ella.
const commitment=z.strictObject({client_work_key:uuid,committed_due_date:z.iso.date().nullable().default(null),requested_due_date_response:z.enum(['aceptada','contrapropuesta']).nullable().default(null),
 reason_code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).nullable().default(null),reason:motivoCaptura().min(1).nullable().default(null)});
const acceptance=z.strictObject({priority:z.enum(['normal','alta']),site_id:uuid.nullable(),observations:textoCaptura(4000).min(1).nullable(),
 commitments:z.array(commitment).max(100).default([])});
// «Se solicita aprobación por parte de Coordinación» (David, 2026-12-18): la orden queda Por aceptar, el motivo va a notas internas y
// Coordinación recibe un aviso fijo.
const approvalRequest=z.strictObject({reason:textoCaptura(1000).min(1)});
const directBody=cuerpoBorradorCaptura.extend({preparation_id:uuid,...archivosDeclaradosCaptura,...notaInternaAltaCaptura,...prioridadAltaCaptura,
 action:z.enum(['registrar','enviar','publicar','registrar_aceptar']),quote_reference:z.string().min(1).max(4096).optional(),acceptance:acceptance.optional(),
 approval_request:approvalRequest.optional()});
const prepReceipt=receiptFrom({operation_id:z.string(),preparation_id:z.string(),expires_at:z.string()});
const fileReceipt=receiptFrom({operation_id:z.string(),attachment_id:z.string(),file_name:z.string(),byte_size:z.string(),sha256:z.string()});
const linkReceipt=receiptFrom({operation_id:z.string(),link_id:z.string()});
const directReceipt=receiptFrom({operation_id:z.string(),order_id:z.string(),revision:z.string(),header_revision:z.string(),
 works:z.array(z.object({client_work_key:z.string(),work_id:z.string(),work_revision:z.string()})),folio:z.string().nullable(),
 review_status:z.string(),published_at:z.unknown(),quote_valid_until:z.string().nullable(),warnings:z.array(z.unknown()).optional(),suggestions:z.array(z.unknown()).optional(),
 request_id:z.string().optional(),review_id:z.string().optional(),acceptance_errors:z.array(z.object({code:z.string(),message:z.string()}).passthrough()).optional()});
const invalidMedia='Los archivos o enlaces preparados cambiaron. Vuelve a consultarlos antes de continuar.';
const tokenHash=(key,suffix)=>createHash('sha256').update(`${key}:${suffix}`).digest('hex');

async function preparation(c,config,auth,id,contextId,{lock=false,write=false}={}){
 const row=(await c.query(`SELECT * FROM capture_preparations WHERE laboratory_id=$1 AND id=$2 AND actor_id=$3 AND context_id=$4 ${lock?'FOR UPDATE':''}`,
  [config.labId,id,auth.user_id,contextId])).rows[0];
 if(!row)throw new ApiError(404,'NO_ENCONTRADO');
 await autorizarActorCaptura(c,config,auth,{context_id:row.context_id,customer_id:row.customer_id,requesting_dentist_id:row.requesting_dentist_id},{lock:false});
 if(write){
  if(row.consumed_at)throw new ApiError(409,'PREPARACION_CONSUMIDA','Esta preparación ya se registró. Recupera su resultado.');
  if(row.discarded_at)throw new ApiError(409,'PREPARACION_DESCARTADA','Esta preparación fue descartada. Crea una nueva.');
  if(new Date(row.expires_at).getTime()<=Date.now())throw new ApiError(409,'PREPARACION_VENCIDA','La preparación venció. Crea una nueva.');
 }
 return row;
}
function exact(declared,rows){const present=new Set(rows.map(row=>row.id));return declared.length===present.size&&new Set(declared).size===declared.length&&declared.every(id=>present.has(id));}
function mediaError(fields){const e=new ApiError(422,'ARCHIVOS_DESACTUALIZADOS',invalidMedia);e.field_errors=fields.map(campo=>({campo,codigo:e.code,mensaje:invalidMedia}));return e;}
async function suboperation(c,config,{auth,key,command,body,orderId=null}){
 const id=randomUUID();
 await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,contract_version,customer_id,context_id,requesting_dentist_id,capture_schema,order_id)
 VALUES($1,$2,$3,$4,$5,2,$6,$7,$8,'captura-v1',$9)`,[config.labId,auth.user_id,id,command,tokenHash(key,command),body.customer_id,body.context_id,body.header.requesting_dentist_id,orderId]);
 return id;
}
async function completeSuboperation(c,config,auth,id,orderId,result){
 await c.query(`UPDATE operations SET status='confirmed',http_status=200,result=$4,order_id=$5 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3`,
  [config.labId,auth.user_id,id,result,orderId]);
}
async function copyMedia(c,config,{auth,key,body,orderId,files,links,storage=null}){
 for(const f of files){
  await c.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,category,uploaded_by,operation_id,context_id)
   VALUES($1,$2,'orden',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,f.id,orderId,f.file_name,f.media_type,f.byte_size,f.sha256,f.visibility,f.category,auth.user_id,key,body.context_id]);
  if(storage){
   // Con almacenamiento externo (disco o S3) el archivo preparado pasa al mismo destino que una subida directa; el staging
   // sigue en la base solo mientras dura la preparación. Un objeto huérfano por reversión no se borra aquí (misma política).
   const staged=(await c.query('SELECT content FROM capture_prepared_file_contents WHERE laboratory_id=$1 AND preparation_id=$2 AND attachment_id=$3',[config.labId,body.preparation_id,f.id])).rows[0]?.content;
   if(!staged)throw mediaError(['attachment_ids']);
   const o=await storage.put({laboratoryId:config.labId,content:staged,sha256:f.sha256});
   await c.query(`INSERT INTO attachment_objects(laboratory_id,attachment_id,storage_target,object_key,version_id,byte_size,sha256)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[config.labId,f.id,o.storage_target,o.object_key,o.version_id,o.byte_size,o.sha256]);
  }else await c.query(`INSERT INTO attachment_contents(laboratory_id,attachment_id,content)
   SELECT laboratory_id,attachment_id,content FROM capture_prepared_file_contents WHERE laboratory_id=$1 AND preparation_id=$2 AND attachment_id=$3`,[config.labId,body.preparation_id,f.id]);
 }
 for(const l of links){
  const linkOp=await suboperation(c,config,{auth,key,command:'agregarEnlaceEscaneo',body,orderId});
  await c.query(`INSERT INTO order_scan_links(laboratory_id,id,order_id,url,added_by,context_id,operation_id)
   VALUES($1,$2,$3,$4,$5,$6,$7)`,[config.labId,l.id,orderId,l.url,auth.user_id,body.context_id,linkOp]);
  await completeSuboperation(c,config,auth,linkOp,orderId,{operation_id:linkOp,order_id:orderId,link_id:l.id});
 }
}

export async function registrar({app,pool,config,options={}}){
 const storage=options.almacenamientoArchivos??await crearAlmacenamientoArchivos(config.almacenamientoArchivos);
 if(storage)app.addHook('onClose',async()=>storage.close());
 const command=commandRoute(app,pool,config),read=readRoute(app,pool,config),run=commandRunner(pool,config);
 const bodyContextRoutes=new Set(['/api/v1/captura/preparaciones','/api/v1/captura/preparaciones/:id/escaneos',
  '/api/v1/captura/preparaciones/:id/descartar','/api/v1/captura/ordenes/alta-directa']);
 app.addHook('preValidation',async req=>{
  if(!bodyContextRoutes.has(req.routeOptions.url))return;
  const selected=req.headers['x-order-context'];
  if(selected&&req.body?.context_id&&selected!==req.body.context_id)throw new ApiError(403,'NO_AUTORIZADO');
 });
 command('/api/v1/captura/preparaciones',{name:'prepararAltaCaptura',schema:prepBody,permissions:null,receipt:prepReceipt,
  authorize:({client:c,auth,body,lock})=>autorizarActorCaptura(c,config,auth,body,{lock}),
  record:({body})=>({contract_version:2,customer_id:body.customer_id,context_id:body.context_id,requesting_dentist_id:body.requesting_dentist_id,capture_schema:'captura-v1'}),
  execute:async({client:c,auth,key,body})=>{
   await c.query(`DELETE FROM capture_prepared_file_contents WHERE (laboratory_id,preparation_id) IN
    (SELECT laboratory_id,id FROM capture_preparations WHERE laboratory_id=$1 AND (expires_at<clock_timestamp() OR discarded_at IS NOT NULL OR consumed_at IS NOT NULL) LIMIT 100)`,[config.labId]);
   const id=randomUUID(),r=(await c.query(`INSERT INTO capture_preparations(laboratory_id,id,actor_id,context_id,customer_id,requesting_dentist_id,operation_id,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+interval '24 hours') RETURNING expires_at`,[config.labId,id,auth.user_id,body.context_id,body.customer_id,body.requesting_dentist_id,key])).rows[0];
   return {status:201,result:{operation_id:key,preparation_id:id,expires_at:r.expires_at.toISOString()}};
  }});
 read('/api/v1/captura/preparaciones/:id',null,async(c,req,auth)=>{
  const {id}=parse(prepParams,req.params),contextId=parse(uuid,req.headers['x-order-context']);
  const row=await preparation(c,config,auth,id,contextId),files=(await c.query(`SELECT id,file_name,byte_size,sha256,visibility,category
   FROM capture_prepared_files WHERE laboratory_id=$1 AND preparation_id=$2 ORDER BY uploaded_at,id`,[config.labId,id])).rows,
   links=(await c.query(`SELECT id,url FROM capture_prepared_links WHERE laboratory_id=$1 AND preparation_id=$2 ORDER BY added_at,id`,[config.labId,id])).rows;
  const file_policy=(await requireSettingsCaptura(c,config,'archivos.politica')).payload;
  return {preparation_id:id,expires_at:row.expires_at.toISOString(),consumed_at:row.consumed_at?.toISOString()??null,
   discarded_at:row.discarded_at?.toISOString()??null,order_id:row.order_id,files,links,file_policy};
 });
 command('/api/v1/captura/preparaciones/:id/descartar',{name:'descartarPreparacionCaptura',params:prepParams,schema:discardBody,permissions:null,
  receipt:receiptFrom({operation_id:z.string(),preparation_id:z.string(),discarded_at:z.string()}),
  authorize:({client:c,auth,params,body,lock})=>preparation(c,config,auth,params.id,body.context_id,{lock}),
  execute:async({client:c,auth,key,params,body})=>{
   const row=await preparation(c,config,auth,params.id,body.context_id,{lock:true});
   if(row.consumed_at)throw new ApiError(409,'PREPARACION_CONSUMIDA');
   if(row.discarded_at)throw new ApiError(409,'PREPARACION_DESCARTADA');
   const updated=(await c.query('UPDATE capture_preparations SET discarded_at=clock_timestamp() WHERE laboratory_id=$1 AND id=$2 RETURNING discarded_at',[config.labId,params.id])).rows[0];
   await c.query('DELETE FROM capture_prepared_file_contents WHERE laboratory_id=$1 AND preparation_id=$2',[config.labId,params.id]);
   return {status:200,result:{operation_id:key,preparation_id:params.id,discarded_at:updated.discarded_at.toISOString()}};
  }});
 command('/api/v1/captura/preparaciones/:id/escaneos',{name:'agregarEnlacePreparadoCaptura',params:prepParams,schema:linkBody,permissions:null,receipt:linkReceipt,
  authorize:({client:c,auth,operation,params,body,lock})=>preparation(c,config,auth,params.id,body.context_id,{lock,write:!operation}),
  execute:async({client:c,auth,key,params,body})=>{
   if(body.replaces_link_id!==null)throw new ApiError(422,'ENLACE_NO_VIGENTE','Una preparación nueva no tiene enlaces para reemplazar.');
   validarEnlaceEscaneo(body.url);
   const id=randomUUID();await c.query(`INSERT INTO capture_prepared_links(laboratory_id,preparation_id,id,url,upload_operation_id)
    VALUES($1,$2,$3,$4,$5)`,[config.labId,params.id,id,body.url,key]);
   return {status:201,result:{operation_id:key,link_id:id}};
  }});
 app.post('/api/v1/captura/preparaciones/:id/archivos',{config:{acceso:{sesion:'preparación del contexto de captura con escritura'}},bodyLimit:MAX_BYTES,onRequest:async req=>{
  await preautorizar(pool,config,req,null);const {id}=parse(prepParams,req.params),contextId=parse(uuid,req.headers['x-order-context']);
  await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session);await preparation(c,config,auth,id,contextId,{write:true});});
 }},async(req,reply)=>{
  const {id}=parse(prepParams,req.params),contextId=parse(uuid,req.headers['x-order-context']);
  const meta=parse(fileMeta,req.query),key=parse(uuid,req.headers['idempotency-key']),content=req.body;
  if(!Buffer.isBuffer(content)||!content.length)throw new ApiError(400,'DATOS_INVALIDOS','El archivo está vacío.');
  const sha=createHash('sha256').update(content).digest('hex');
  return run({req,reply,name:'subirArchivoPreparadoCaptura',key,body:{params:{id},meta,context_id:contextId,sha256:sha,byte_size:String(content.length)},receipt:fileReceipt,
   record:async({client:c,auth})=>{const row=await preparation(c,config,auth,id,contextId);return {contract_version:2,customer_id:row.customer_id,context_id:contextId,requesting_dentist_id:row.requesting_dentist_id,capture_schema:'captura-v1'};},
   authorize:({client:c,auth,operation,lock})=>preparation(c,config,auth,id,contextId,{lock,write:!operation}),
   execute:async({client:c,auth,key:op})=>{
    const ctx=(await customerContext(c,auth,contextId)).context;
    const portal=!['lab_staff','lab_admin','technician'].includes(ctx.kind);
    if(portal&&meta.visibilidad==='interna')throw new ApiError(403,'NO_AUTORIZADO');
    const economy=portal?['independent_dentist','clinic_admin'].includes(ctx.kind)&&ctx.permissions.includes('orders.economy.read'):
     Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
    if(meta.visibilidad==='comercial'&&!economy)throw new ApiError(403,'NO_AUTORIZADO');
    const policy=(await requireSettingsCaptura(c,config,'archivos.politica')).payload,ext=extension(meta.nombre),type=TIPOS[ext],configured=policy.limites_mib?.[ext],limit=configured?Math.min(configured,70):null;
    if(!type)throw new ApiError(415,'TIPO_NO_ADMITIDO');
    if(!limit)throw new ApiError(409,'CONFIGURACION_PENDIENTE');
    if(content.length>limit*1048576)throw new ApiError(413,'ARCHIVO_DEMASIADO_GRANDE');
    if(!type.firma(content))throw new ApiError(422,'CONTENIDO_NO_COINCIDE',textoContenidoNoCoincide({archivo:meta.nombre,tipo:ext}));
    const scan=['stl','ply','dcm'].includes(ext),category=scan?'escaneo':meta.categoria??null;
    if(meta.categoria==='escaneo'&&!scan)throw new ApiError(422,'CONTENIDO_NO_COINCIDE');
    const stored=await procesarFotoCaptura(content,type.mime);
    if(stored.length>limit*1048576)throw new ApiError(413,'ARCHIVO_DEMASIADO_GRANDE');
    const count=Number((await c.query('SELECT count(*) FROM capture_prepared_files WHERE laboratory_id=$1 AND preparation_id=$2',[config.labId,id])).rows[0].count);
    if(count>=policy.maximo_por_entidad)throw new ApiError(409,'LIMITE_ARCHIVOS',textoLimiteArchivos({maximo:policy.maximo_por_entidad}));
    const fileId=randomUUID(),storedHash=createHash('sha256').update(stored).digest('hex');
    await c.query(`INSERT INTO capture_prepared_files(laboratory_id,preparation_id,id,file_name,media_type,byte_size,sha256,visibility,category,upload_operation_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,id,fileId,meta.nombre,type.mime,stored.length,storedHash,meta.visibilidad,category,op]);
    await c.query(`INSERT INTO capture_prepared_file_contents(laboratory_id,preparation_id,attachment_id,content)
     VALUES($1,$2,$3,$4)`,[config.labId,id,fileId,stored]);
    return {status:201,result:{operation_id:op,attachment_id:fileId,file_name:meta.nombre,byte_size:String(stored.length),sha256:storedHash}};
   }});
 });
 command('/api/v1/captura/ordenes/alta-directa',{name:'altaDirectaCaptura',schema:directBody,permissions:null,receipt:directReceipt,
  authorize:async({client:c,auth,body,lock})=>{
   const allowed=await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock});
   const lab=['lab_staff','lab_admin','technician'].includes(allowed.context.kind);
   if(body.action==='enviar'?lab:!lab)throw new ApiError(403,'NO_AUTORIZADO');
   if(body.action==='publicar'&&!Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer')))throw new ApiError(403,'NO_AUTORIZADO');
   if(body.action==='registrar_aceptar'&&!labScope(auth,'ordenes.revisar'))throw new ApiError(403,'NO_AUTORIZADO');
   if((body.action==='registrar_aceptar')!==Boolean(body.acceptance))throw new ApiError(422,'DATOS_INVALIDOS','La aceptación requiere sus datos completos.');
   if(body.approval_request&&body.action!=='registrar')throw new ApiError(422,'DATOS_INVALIDOS','La solicitud de aprobación solo acompaña a «Registrar orden».');
   const monetary=!lab&&['independent_dentist','clinic_admin'].includes(allowed.context.kind)&&allowed.context.permissions.includes('orders.economy.read');
   if(body.action==='enviar'&&monetary&&!body.quote_reference)throw new ApiError(409,'COTIZACION_REQUERIDA');
   if(body.quote_reference&&!(body.action==='enviar'&&monetary))throw new ApiError(403,'NO_AUTORIZADO');
   const row=await preparation(c,config,auth,body.preparation_id,body.context_id);
   if(row.customer_id!==body.customer_id||row.requesting_dentist_id!==body.header.requesting_dentist_id)throw new ApiError(403,'NO_AUTORIZADO');
  },
  record:({body})=>({contract_version:2,customer_id:body.customer_id,context_id:body.context_id,requesting_dentist_id:body.header.requesting_dentist_id,capture_schema:'captura-v1'}),
  onRejected:async({client:c,auth,key,error})=>{if(error.duplicateRejection)await registrarRechazoDuplicadoCaptura(c,config,auth,{key,rejection:error.duplicateRejection});},
  execute:async({client:c,auth,key,body})=>{
   const batch=await preparation(c,config,auth,body.preparation_id,body.context_id,{lock:true,write:true});
   if(batch.customer_id!==body.customer_id||batch.requesting_dentist_id!==body.header.requesting_dentist_id)throw new ApiError(403,'NO_AUTORIZADO');
   const files=(await c.query('SELECT id,file_name,media_type,byte_size,sha256,visibility,category FROM capture_prepared_files WHERE laboratory_id=$1 AND preparation_id=$2 ORDER BY uploaded_at,id',[config.labId,batch.id])).rows;
   const links=(await c.query('SELECT id,url FROM capture_prepared_links WHERE laboratory_id=$1 AND preparation_id=$2 ORDER BY added_at,id',[config.labId,batch.id])).rows;
   const bad=[];if(!exact(body.attachment_ids,files))bad.push('attachment_ids');if(!exact(body.scan_link_ids,links))bad.push('scan_link_ids');
   if(bad.length)throw mediaError(bad);
   if(files.length&&(await c.query(`SELECT count(*) FROM capture_prepared_file_contents x
    JOIN capture_prepared_files f ON(f.laboratory_id,f.preparation_id,f.id)=(x.laboratory_id,x.preparation_id,x.attachment_id)
    WHERE x.laboratory_id=$1 AND x.preparation_id=$2 AND octet_length(x.content)=f.byte_size`,[config.labId,batch.id])).rows[0].count!==String(files.length))throw mediaError(['attachment_ids']);
   const policy=(await requireSettingsCaptura(c,config,'archivos.politica')).payload;
   if(files.length>policy.maximo_por_entidad)throw new ApiError(409,'LIMITE_ARCHIVOS',textoLimiteArchivos({maximo:policy.maximo_por_entidad}));
   for(const f of files){const ext=extension(f.file_name),limit=policy.limites_mib?.[ext];
    if(!limit)throw new ApiError(409,'CONFIGURACION_PENDIENTE');
    if(f.byte_size>Math.min(limit,70)*1048576)throw new ApiError(413,'ARCHIVO_DEMASIADO_GRANDE');}
   const {preparation_id,attachment_ids,scan_link_ids,action,quote_reference,acceptance,approval_request,internal_note:notaInterna=null,priority:prioridad=null,...clinicalRaw}=body;
   const clinical=await validarSolicitudCaptura(c,config,cuerpoBorradorCaptura,clinicalRaw);
   await bloquearClaveDuplicadoCaptura(c,config,{dentistId:body.header.requesting_dentist_id,patientReference:body.header.patient_reference});
   const draftOp=await suboperation(c,config,{auth,key,command:'guardarBorradorCaptura',body:clinical});
   if(action==='enviar'&&(notaInterna?.trim()||prioridad))throw new ApiError(403,'NO_AUTORIZADO');
   const draft=action==='enviar'?await guardarNuevoPedidoPortal(c,config,{auth,key:draftOp,body:clinical,quoteReference:quote_reference}):
    await guardarOrdenCaptura(c,config,{auth,key:draftOp,body:clinical,notaInterna,prioridad});
   await copyMedia(c,config,{auth,key,body,orderId:draft.order_id,files,links,storage});
   if(action!=='publicar'){exigirDatosBarraCaptura(await leerOrdenCaptura(c,config,auth,draft.order_id,body.context_id)); // BAR-11
    await exigirElementoCaptura(c,config,{orderId:draft.order_id,auth,contextId:body.context_id});}
   await autoridadCostoNuevoPortal(c,config,auth,clinical,{lock:true});
   rechazarDuplicadoCaptura(await comprobarDuplicadosCaptura(c,config,auth,{orderId:draft.order_id,contextId:body.context_id}));
   await completeSuboperation(c,config,auth,draftOp,draft.order_id,draft);
   let quote=null;
   if(['publicar','registrar_aceptar'].includes(action)){
    const initialAcceptance=action==='registrar_aceptar';
    const quoteOp=await suboperation(c,config,{auth,key,command:initialAcceptance?'cotizarAltaAceptacionCaptura':'guardarCotizacionCaptura',body:clinical,orderId:draft.order_id});
    const admin=(await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,draft.order_id])).rows[0];
    quote=await guardarCotizacionCaptura(c,config,{auth,key:quoteOp,orderId:draft.order_id,contextId:body.context_id,
     kind:'guardada',reason:null,expectedRevision:admin.revision,compoundInitialAcceptance:initialAcceptance});
    await completeSuboperation(c,config,auth,quoteOp,draft.order_id,{operation_id:quoteOp,quote_revision:quote.quote_revision});
   }
   let result;
   if(action==='publicar'){
    const publishOp=await suboperation(c,config,{auth,key,command:'publicarPresupuestoCaptura',body:clinical,orderId:draft.order_id});
    result=await guarded(ERRORES_CICLO_CAPTURA,()=>publicarPresupuestoCaptura(c,config,{auth,key:publishOp,orderId:draft.order_id,
     body:{context_id:body.context_id,expected_revision:draft.revision,quote_revision:quote.quote_revision,attachment_ids,scan_link_ids}}));
    await completeSuboperation(c,config,auth,publishOp,draft.order_id,result);
   }else{
    const sendOp=await suboperation(c,config,{auth,key,command:'enviarBorradorCaptura',body:clinical,orderId:draft.order_id});
    // guardarNuevoPedidoPortal ya validó la referencia y persistió la cotización
    // aceptada en esta transacción; no hay edición intermedia que recotizar.
    result=await guarded(ERRORES_CICLO_CAPTURA,()=>aplicarAccionCiclo(c,config,{auth,key:sendOp,orderId:draft.order_id,
     expected_revision:draft.revision,action:'enviar',context_id:body.context_id,attachment_ids,scan_link_ids}));
    await completeSuboperation(c,config,auth,sendOp,draft.order_id,result);
    if(action==='registrar_aceptar'){
     const mapped=new Map(draft.works.map(w=>[w.client_work_key,w.work_id]));
     const supplied=new Map(acceptance.commitments.map(row=>[mapped.get(row.client_work_key),row]));
     if(supplied.has(undefined)||supplied.size!==acceptance.commitments.length)throw new ApiError(422,'COMPROMISOS_INCOMPLETOS');
     // Sin fecha de Recepción: la propuesta por días hábiles (con la recepción que el registro acaba de sellar).
     const vigente=await leerOrdenCaptura(c,config,auth,draft.order_id,body.context_id);
     const propuestas=new Map((await propuestasFechasOrdenCaptura(c,config,vigente)).map(p=>[p.work_id,p.proposed_due_date]));
     const commitments=vigente.works.map(w=>{const row=supplied.get(w.work_id)??{},fecha=row.committed_due_date??propuestas.get(w.work_id)??null;
      const requested=w.requested_due_date??vigente.header.requested_due_date??null;
      return {work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:row.requested_due_date_response??(requested?(requested===fecha?'aceptada':'contrapropuesta'):null),
       reason_code:row.reason_code??null,reason:row.reason??null};});
     // Si la orden no cumple lo que pide aceptar (calendario, estado del cliente, precios, fechas…), se registra igual y queda Por
     // aceptar: el recibo dice qué faltó (David, 2026-12-18: registrar nunca se bloquea por la aceptación).
     const sinFecha=commitments.findIndex(row=>!row.committed_due_date);
     await c.query('SAVEPOINT aceptacion_alta');
     try{
      if(sinFecha>=0)throw new ApiError(422,'COMPROMISOS_INCOMPLETOS',`Trabajo ${sinFecha+1}: no hay fecha propuesta; fija su fecha compromiso al aceptarla.`);
      const acceptOp=await suboperation(c,config,{auth,key,command:'aceptarPedidoCaptura',body:clinical,orderId:draft.order_id});
      const admin=(await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,draft.order_id])).rows[0];
      const accepted=await aceptarPedidoCaptura(c,config,{auth,key:acceptOp,orderId:draft.order_id,
       body:{context_id:body.context_id,expected_revision:admin.revision,expected_order_revision:result.revision,
        quote_revision:quote.quote_revision,priority:acceptance.priority,site_id:acceptance.site_id,
        observations:acceptance.observations,commitments}});
      await completeSuboperation(c,config,auth,acceptOp,draft.order_id,accepted);
      await c.query('RELEASE SAVEPOINT aceptacion_alta');
      result={...result,review_status:'revisada_conforme',review_id:accepted.review_id};
     }catch(e){
      if(!(e instanceof ApiError)||![409,422].includes(e.status)||e.duplicate)throw e;
      await c.query('ROLLBACK TO SAVEPOINT aceptacion_alta');
      result={...result,review_status:'en_revision',acceptance_errors:e.acceptance_errors??[{code:e.code,message:e.message}]};
     }
    }
   }
   if(approval_request){
    const folio=result.folio??(await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,draft.order_id])).rows[0]?.folio??null;
    const texto=`Se solicita aprobación por parte de Coordinación: ${approval_request.reason.trim()}`;
    await c.query(`INSERT INTO order_notes(laboratory_id,id,order_id,body,category,type,priority,created_by,updated_by)
     VALUES($1,$2,$3,$4,'coordinacion','aviso','alta',$5,$5)`,[config.labId,randomUUID(),draft.order_id,texto.slice(0,4000),auth.user_id]);
    await eventoOrden(c,config,{orderId:draft.order_id,actor:auth.user_id,type:'nota_creada',title:'Nota interna (aviso)',detail:texto.slice(0,200)});
    await notify(c,config,{kind:'captura.aprobacion_solicitada',severity:'advertencia',module:'orden',title:`Se solicita aprobación de la orden ${folio??''}`.trim(),
     body:approval_request.reason.trim().slice(0,500),entity:'orden',entityId:draft.order_id,audience:'produccion.supervisar',exceptUserId:auth.user_id});
   }
   await c.query('UPDATE capture_preparations SET consumed_at=clock_timestamp(),order_id=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,batch.id,draft.order_id]);
   await c.query('DELETE FROM capture_prepared_file_contents WHERE laboratory_id=$1 AND preparation_id=$2',[config.labId,batch.id]);
   return {status:201,result:{...draft,...result,operation_id:key,works:draft.works,header_revision:draft.header_revision},reference:draft.order_id};
  }});
}
