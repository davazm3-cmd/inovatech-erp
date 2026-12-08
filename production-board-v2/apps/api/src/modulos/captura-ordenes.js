import {validarSolicitudCaptura} from '../dominio/captura-validacion-agregada.js';
import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {bloquearClaveDuplicadoCaptura,comprobarDuplicadosCaptura,rechazarDuplicadoCaptura,registrarRechazoDuplicadoCaptura} from '../dominio/captura-duplicados.js';
import {exigirElementoCaptura} from '../dominio/captura-elementos.js';
import {exigirDatosBarraCaptura} from '../dominio/captura-barras.js';
import {AMBITOS_AVISO_CAPTURA} from '../../../../shared/captura-textos-configuracion.mjs';
import {listarConectoresMayores} from './captura-conectores-mayores.js';
import {z} from 'zod';
import {fold,foldText} from '../dominio/crm.js';
import {ApiError,authFor} from '../security.js';
import {uuid,parse} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,labToday,audit,guarded,readOnly,currentSettings,labScope,asegurarRecepcionPorRol,limitParam} from '../comun.js';
import {customerContext,autorizarActorCaptura,autorizarContextoClienteCaptura} from '../customer-access.js';
import {dentroAlcancePersonal} from '../dominio/captura-actores.js';
import {cuerpoBorradorCaptura,cuerpoEditarBorradorCaptura,cuerpoAccionBorradorCaptura,archivosDeclaradosCaptura,notaInternaAltaCaptura,prioridadAltaCaptura} from '../dominio/captura-ordenes-contrato.js';
import {guardarNuevoPedidoPortal,autoridadCostoNuevoPortal,aceptarCostoAlEnviarNuevoPortal}from '../dominio/captura-portal-cotizacion.js';
import {leerOrdenCaptura,guardarOrdenCaptura} from '../dominio/captura-ordenes.js';
import {agregarImplanteCaptura,CATALOGOS_ALTA_CAPTURA} from '../dominio/captura-catalogos-config.js';
import {aplicarAccionCiclo,ERRORES_CICLO_CAPTURA} from '../dominio/captura-ciclo.js';
const idParams=z.strictObject({id:uuid});
const receipt=receiptFrom({...reporteClinicoReceiptShape,operation_id:z.string(),order_id:z.string(),revision:z.string(),request_id:z.string().optional(),header_revision:z.string(),works:z.array(z.object({client_work_key:z.string(),work_id:z.string(),work_revision:z.string()})),review_status:z.string(),folio:z.string().nullable(),published_at:z.unknown(),quote_valid_until:z.string().nullable(),discarded_at:z.unknown()});
const contextId=(req,body=null)=>{
 const selected=req.headers['x-order-context'];
 if(body&&selected&&selected!==body.context_id)throw new ApiError(403,'NO_AUTORIZADO');
 return selected||body?.context_id;
};
export async function registrar({app,pool,config}){
 // Solo estas rutas: autorizar contexto antes del DTO, sin modificar el cuerpo.
 app.addHook('preValidation',async req=>{
  const route=req.routeOptions.url;
  if(!new Set(['/api/v1/captura/ordenes','/api/v1/captura/ordenes/:id','/api/v1/captura/ordenes/:id/enviar','/api/v1/captura/ordenes/:id/descartar','/api/v1/captura/ordenes/:id/restaurar']).has(route))return;
  await readOnly(pool,async c=>{
   const auth=await authFor(c,config,req.cookies.innovatech_session);
   const selected=contextId(req,req.method==='POST'?req.body:null);
   const ctx=(await customerContext(c,auth,selected)).context;
   const permission=req.method==='POST'?'orders.create':'orders.read';
   if(!ctx?.permissions.includes(permission))throw new ApiError(403,'NO_AUTORIZADO');
  });
 });
 // Captura por rol (215): como /order-contexts, la recepción nace (o se reactiva) antes de la lectura de contextos. Si no,
 // la primera visita a Captura (que pide ambas listas a la vez) podía leer antes de que naciera y no ofrecerla.
 app.addHook('preValidation',async req=>{
  if(req.routeOptions.url!=='/api/v1/captura/contextos')return;
  await asegurarRecepcionPorRol(pool,await authFor(pool,config,req.cookies.innovatech_session));
 });
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 read('/api/v1/captura/contextos',null,async(c,req,auth)=>{
  const rows=(await c.query('SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND active ORDER BY id',[config.labId,auth.user_id])).rows,items=[];
  for(const row of rows){
   try{const resolved=await customerContext(c,auth,row.id),ctx=resolved.context;if(!ctx?.permissions.some(p=>['orders.read','orders.create'].includes(p)))continue;
    if(!ctx.customer_id&&!(ctx.kind==='lab_staff'&&ctx.capture_all_customers))continue;
    items.push({context_id:ctx.id,kind:ctx.kind,permissions:ctx.permissions.filter(p=>['orders.read','orders.create','orders.economy.read'].includes(p)),can_capture:ctx.permissions.includes('orders.create')&&(ctx.kind==='lab_staff'?ctx.capture_duty==='reception'&&labScope(auth,'ordenes.crear'):['independent_dentist','clinic_dentist','clinic_admin','clinic_staff'].includes(ctx.kind)),customer:resolved.customer?{id:resolved.customer.id,display_name:resolved.customer.display_name,kind:resolved.customer.kind}:null});
   }catch(e){if(e instanceof ApiError&&e.status===403)continue;throw e;}
  }
  return {items};
 });
 // Pestaña «Borradores» de Órdenes de trabajo (David, 2026-10-19). R-163/DEC-CAP-79: un borrador es privado de quien lo
 // capturó y no tiene folio, así que la lista es solo de la persona de la sesión, con paciente, dentista y fecha. Cada
 // borrador trae el contexto activo de esa persona con el que se abre (el de su cliente o la recepción global); sin él,
 // context_id es null y la pantalla lo muestra sin abrir.
 read('/api/v1/captura/borradores',null,async(c,req,auth)=>{
  const items=(await c.query(`SELECT o.id AS order_id,h.patient_reference,d.display_name AS dentist_name,cu.display_name AS customer_name,
    o.created_at,oa.published_at IS NOT NULL AS published,ctx.id AS context_id,count(*) OVER()::int AS total
   FROM orders o JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
   LEFT JOIN dentists d ON(d.laboratory_id,d.id)=(o.laboratory_id,h.requesting_dentist_id)
   LEFT JOIN LATERAL(SELECT oc.id FROM order_contexts oc WHERE oc.laboratory_id=o.laboratory_id AND oc.user_id=$2 AND oc.active
    AND(oc.customer_id=o.customer_id OR oc.kind='lab_staff' AND oc.customer_id IS NULL AND oc.capture_duty='reception')
    ORDER BY oc.customer_id IS NULL,oc.id LIMIT 1) ctx ON true
   WHERE o.laboratory_id=$1 AND o.capture_schema='captura-v1' AND o.captured_by=$2 AND o.submitted_at IS NULL
    AND oa.review_status='borrador' AND oa.discarded_at IS NULL
   ORDER BY o.created_at DESC,o.id LIMIT 200`,[config.labId,auth.user_id])).rows;
  return {items:items.map(({total,...r})=>r),total:items[0]?.total??0};
 });
 // ARR-06 (David, 2026-11-09): búsqueda de dentistas en el servidor, con límite. Mismo acceso y alcance que tenían las referencias.
 read('/api/v1/captura/dentistas',null,async(c,req,auth)=>{
  const selected=contextId(req),resolved=await customerContext(c,auth,selected),ctx=resolved.context;
  if(!ctx?.permissions.some(p=>['orders.read','orders.create'].includes(p))||ctx.kind==='lab_staff'&&(ctx.capture_duty!=='reception'||!labScope(auth,'ordenes.crear')))throw new ApiError(403,'NO_AUTORIZADO');
  const q=parse(z.strictObject({context_id:uuid,customer_id:uuid.optional(),q:z.string().trim().max(100).optional(),id:uuid.optional(),limit:limitParam(50,20)}),req.query);
  if(q.context_id!==selected||ctx.customer_id&&q.customer_id&&ctx.customer_id!==q.customer_id)throw new ApiError(403,'NO_AUTORIZADO');
  const global=!ctx.customer_id&&ctx.kind==='lab_staff'&&ctx.capture_all_customers;
  if(!ctx.customer_id&&!global)throw new ApiError(403,'NO_AUTORIZADO');
  const target=ctx.customer_id??q.customer_id;
  const term=q.q?foldText(q.q)||null:null;
  const restrictDent=ctx.kind==='clinic_staff'&&ctx.dentist_scope_restricted?(ctx.allowed_dentist_ids??[]):null;
  const restrictBranch=ctx.kind==='clinic_staff'&&ctx.branch_scope_restricted?(ctx.allowed_branch_ids??[]):null;
  const rows=(await c.query(`SELECT d.id,d.display_name,cd.customer_id,cu.display_name AS customer_name,cu.kind AS customer_kind,cd.customer_branch_id,b.name AS branch_name
    FROM customer_dentists cd JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) JOIN customers cu ON(cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
    LEFT JOIN customer_branches b ON(b.laboratory_id,b.customer_id,b.id)=(cd.laboratory_id,cd.customer_id,cd.customer_branch_id)
    WHERE cd.laboratory_id=$1 AND cd.active AND d.active AND cu.active
     AND ($2::uuid IS NULL OR cd.customer_id=$2) AND ($3::uuid IS NULL OR d.id=$3) AND ($4::uuid IS NULL OR d.id=$4)
     AND ($5::uuid[] IS NULL OR d.id=ANY($5)) AND ($6::uuid[] IS NULL OR cd.customer_branch_id=ANY($6))
     AND ($7::text IS NULL OR strpos(${fold("concat_ws(' ',d.display_name,cu.display_name)")},$7)>0)
    ORDER BY ${fold("regexp_replace(d.display_name,'^\\s*((dra?|lic|c\\.?\\s?d|mtra?|mtro|esp|od|ing)\\.?(?=\\s)\\s*)+','','i')")},d.display_name,cu.display_name,d.id LIMIT $8`,[config.labId,target??null,ctx.dentist_id??null,q.id??null,restrictDent,restrictBranch,term,q.limit])).rows
    .filter(d=>dentroAlcancePersonal(ctx,d.id,d.customer_branch_id));
  return {items:rows};
 });
 read('/api/v1/captura/referencias',null,async(c,req,auth)=>{
  const selected=contextId(req),resolved=await customerContext(c,auth,selected),ctx=resolved.context;
  if(!ctx?.permissions.some(p=>['orders.read','orders.create'].includes(p))||ctx.kind==='lab_staff'&&(ctx.capture_duty!=='reception'||!labScope(auth,'ordenes.crear')))throw new ApiError(403,'NO_AUTORIZADO');
  const q=parse(z.strictObject({context_id:uuid,customer_id:uuid.optional()}),req.query);
  if(q.context_id!==selected||ctx.customer_id&&q.customer_id&&ctx.customer_id!==q.customer_id)throw new ApiError(403,'NO_AUTORIZADO');
  const global=!ctx.customer_id&&ctx.kind==='lab_staff'&&ctx.capture_all_customers;
  if(!ctx.customer_id&&!global)throw new ApiError(403,'NO_AUTORIZADO');
  const target=ctx.customer_id??q.customer_id;
  const customers=global?(await c.query('SELECT id,display_name,kind FROM customers WHERE laboratory_id=$1 AND active ORDER BY display_name,id',[config.labId])).rows:[];
  if(target&&!(await c.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,target])).rowCount)throw new ApiError(404,'NO_ENCONTRADO');
  // ARR-06: los dentistas ya no viajan completos en las referencias; se buscan con GET /captura/dentistas.
  const technical_catalog=(await c.query(`SELECT catalog_key,code,label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND active
   AND catalog_key=ANY($2::text[]) ORDER BY catalog_key,ordinal,code`,[config.labId,['colores','implante_sistemas','implante_conexiones','elementos_enviados','pruebas','canales_contacto','terminaciones_cervicales']])).rows;
  const proof_policy=(await currentSettings(c,config,'ordenes.pruebas'))?.payload??null;
  const tope_por_linea=(await currentSettings(c,config,'captura.cantidades'))?.payload?.tope_por_linea??null;
  // Paso «Terminación cervical» (David, 2026-12-06): solo con el ajuste encendido; sin fila, apagado.
  const terminacion_cervical=(await currentSettings(c,config,'captura.terminacion_cervical'))?.payload?.mostrar===true;
  const canReview=['lab_staff','lab_admin','technician'].includes(ctx.kind)&&labScope(auth,'ordenes.revisar');
  const sites=canReview?(await c.query('SELECT id,display_name,active FROM sites WHERE laboratory_id=$1 AND active ORDER BY display_name,id',[config.labId])).rows:[];
  const date_reasons=canReview?(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='fecha_compromiso' ORDER BY code='otro',label")).rows:[];
  // CA-005 · R-05: lo que falta configurar se avisa a todo el que captura, sin exigir permiso para leer la configuración.
  const vigentes=new Set((await c.query('SELECT scope FROM settings_current WHERE laboratory_id=$1 AND scope=ANY($2::text[])',[config.labId,AMBITOS_AVISO_CAPTURA])).rows.map(r=>r.scope));
  const ambitos=AMBITOS_AVISO_CAPTURA.filter(s=>!vigentes.has(s));
  const tipos=(await c.query("SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_trabajo' AND active ORDER BY ordinal,code",[config.labId])).rows;
  const elementos=technical_catalog.filter(i=>i.catalog_key==='elementos_enviados');
  const configuracion_pendiente={ambitos,tipos_sin_elementos:tipos.filter(t=>!elementos.some(e=>e.attributes?.tipos_trabajo?.includes(t.code)))};
  // Decisión 10 y 13 de David (2026-10-21): conectores mayores activos del laboratorio y si falta llenar el aviso unilateral.
  const conectores_mayores=await listarConectoresMayores(c,config,{soloActivos:true});
  const aviso_unilateral_pendiente=typeof (await currentSettings(c,config,'captura.removible'))?.payload?.mostrar_aviso_unilateral!=='boolean';
  // «+ Nuevo dentista» → «Independiente» (David, 2026-12-08): solo se ofrece si la configuración lo admite (V-314: permitir_independientes y estado inicial «activo»).
  const independientes_permitidos=(await currentSettings(c,config,'clientes.independientes'))?.payload?.permitir_independientes===true&&((await currentSettings(c,config,'clientes.transiciones'))?.payload?.estados_iniciales??[]).includes('activo');
  return {customers,technical_catalog,independientes_permitidos,proof_policy,tope_por_linea,terminacion_cervical,conectores_mayores,aviso_unilateral_pendiente,sites,date_reasons,configuracion_pendiente,laboratory_today:await labToday(c,config)};
 });
 read('/api/v1/captura/ordenes/:id',null,async(c,req,auth)=>{
  const selected=contextId(req);await customerContext(c,auth,selected);
  const {id}=parse(idParams,req.params);return leerOrdenCaptura(c,config,auth,id,selected);
 });
 const authBody=schema=>async({client:c,auth,body,lock})=>{
  const identity=z.object({context_id:uuid,customer_id:uuid,header:z.object({requesting_dentist_id:uuid})}).safeParse(body);
  // CA-031 (David, 2026-10-15): sin dentista, quien puede capturar para ese contexto y cliente recibe 400 › CAMPO_OBLIGATORIO.
  const sinDentista=z.object({context_id:uuid,customer_id:uuid,header:z.object({requesting_dentist_id:z.null().optional()})}).safeParse(body);
  if(!identity.success&&sinDentista.success){
   await autorizarContextoClienteCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id},{lock});
   const {requesting_dentist_id:_omitido,...header}=body.header;
   await validarSolicitudCaptura(c,config,schema,{...body,header});
  }
  if(!identity.success)throw new ApiError(403,'NO_AUTORIZADO');
  await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock});
 };
 for(const [path,schema,update]of [['/api/v1/captura/ordenes',cuerpoBorradorCaptura.extend({quote_reference:z.string().min(1).max(4096).optional(),duplicate_source_id:uuid.optional(),...notaInternaAltaCaptura,...prioridadAltaCaptura}),false],['/api/v1/captura/ordenes/:id',cuerpoEditarBorradorCaptura.extend(prioridadAltaCaptura),true]]){
  command(path,{name:'guardarBorradorCaptura',isolation:'repeatable-read',schema:z.unknown().transform(raw=>{const result=schema.safeParse(raw);return result.success?result.data:raw;}),...(update?{params:idParams}:{}),permissions:null,authorize:authBody(schema),
   record:async({client:c,auth,params,body})=>{
    const authority=await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock:false});
    if(update)await leerOrdenCaptura(c,config,auth,params.id,body.context_id);
    return {contract_version:2,customer_id:authority.customer.id,context_id:authority.context.id,requesting_dentist_id:authority.dentist.id,capture_schema:'captura-v1',order_id:update?params.id:null};
   },
   receipt,onRejected:async({client:c,auth,key,error})=>{if(error.duplicateRejection)await registrarRechazoDuplicadoCaptura(c,config,auth,{key,rejection:error.duplicateRejection});},execute:async({client:c,auth,key,params,body})=>{
    // Deferred strict validation only for this capture command, after current authorization.
    const validated=await validarSolicitudCaptura(c,config,schema,body);
    const {quote_reference:quoteReference,duplicate_source_id:duplicateSourceId,internal_note:notaInterna=null,priority:prioridad=null,...clinical}=validated;
    if(duplicateSourceId){
     const source=await leerOrdenCaptura(c,config,auth,duplicateSourceId,clinical.context_id);
     if(source.customer_id!==clinical.customer_id)throw new ApiError(403,'NO_AUTORIZADO');
    }
    const actor=await autoridadCostoNuevoPortal(c,config,auth,clinical,{lock:true});
    const portal=['clinic_admin','clinic_staff','clinic_dentist','independent_dentist'].includes(actor.context.kind);
    if(portal&&(notaInterna?.trim()||prioridad))throw new ApiError(403,'NO_AUTORIZADO');
    const result=!update&&portal?await guardarNuevoPedidoPortal(c,config,{auth,key,body:clinical,quoteReference,duplicateSourceId:duplicateSourceId??null}):await guardarOrdenCaptura(c,config,{auth,key,body:clinical,orderId:update?params.id:null,duplicateSourceId:update?null:duplicateSourceId??null,notaInterna,prioridad});
    // Decisión 47 b (2026-10-21): la copia explícita se compara en cada guardado mientras siga en borrador sin publicar (V-224); los borradores comunes no.
    const esCopia=duplicateSourceId||update&&(await c.query("SELECT 1 FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2 AND o.duplicate_source_id IS NOT NULL AND a.review_status='borrador' AND a.published_at IS NULL",[config.labId,result.order_id])).rowCount>0;
    if(esCopia)rechazarDuplicadoCaptura(await comprobarDuplicadosCaptura(c,config,auth,{orderId:result.order_id,contextId:clinical.context_id}));
    return {status:update?200:201,result,reference:result.order_id};
   }
  });
 }
 for(const [suffix,action,name]of [['enviar','enviar','enviarBorradorCaptura'],['descartar','descartar','descartarBorradorCaptura'],['restaurar','restaurar','restaurarBorradorCaptura']]){
  command(`/api/v1/captura/ordenes/:id/${suffix}`,{name,params:idParams,isolation:'repeatable-read',schema:action==='enviar'?cuerpoAccionBorradorCaptura.extend({quote_reference:z.string().min(1).max(4096).optional(),...archivosDeclaradosCaptura}):cuerpoAccionBorradorCaptura,permissions:null,
   authorize:async({client:c,auth,params,body,lock})=>{if(lock&&action==='enviar'){const dto=await leerOrdenCaptura(c,config,auth,params.id,body.context_id);await bloquearClaveDuplicadoCaptura(c,config,{dentistId:dto.header.requesting_dentist_id,patientReference:dto.header.patient_reference});}const ctx=(await customerContext(c,auth,body.context_id)).context;if(!ctx?.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');},
   record:async({client:c,auth,params,body})=>{
    const current=await leerOrdenCaptura(c,config,auth,params.id,body.context_id);
    return {contract_version:2,customer_id:current.customer_id,context_id:body.context_id,requesting_dentist_id:current.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};
   },
   receipt,onRejected:async({client,auth,key,error})=>{if(error.duplicateRejection)await registrarRechazoDuplicadoCaptura(client,config,auth,{key,rejection:error.duplicateRejection});},execute:async({client:c,auth,key,params,body})=>{
    const current=await leerOrdenCaptura(c,config,auth,params.id,body.context_id,{lock:true});
    let costo=null;
    if(action==='enviar'){
     exigirDatosBarraCaptura(current); // BAR-11
     await exigirElementoCaptura(c,config,{orderId:params.id,auth,contextId:body.context_id});
     const authority=await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:current.customer_id,requesting_dentist_id:current.header.requesting_dentist_id},{lock:true});
     const monetary=['clinic_admin','independent_dentist'].includes(authority.context.kind)&&authority.context.permissions.includes('orders.economy.read');
     if(monetary)costo=await aceptarCostoAlEnviarNuevoPortal(c,config,{auth,key,orderId:params.id,contextId:body.context_id,reference:body.quote_reference??null});
     else if(body.quote_reference!=null)throw new ApiError(403,'NO_AUTORIZADO');
     rechazarDuplicadoCaptura(await comprobarDuplicadosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id}));
    }
    const context=(await customerContext(c,auth,body.context_id)).context;
    const result=await guarded(ERRORES_CICLO_CAPTURA,()=>aplicarAccionCiclo(c,config,{auth,key,orderId:params.id,expected_revision:body.expected_revision,action,context_id:body.context_id,attachment_ids:body.attachment_ids,scan_link_ids:body.scan_link_ids}));
    if(costo)await costo.persist();
    await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:params.id,action:`captura_${suffix}`,data:{context_id:context.id,revision:result.revision}});
    return {status:200,result,reference:params.id};
   }
  });
 }
 // Respuesta 9 del cuestionario (David 2026-10-22): quien captura en el laboratorio (ordenes.crear) agrega una marca o una conexión de implante;
 // la clínica del portal no (403). Solo alta: no edita ni desactiva.
 command('/api/v1/captura/implante-catalogo',{
  name:'agregarImplanteCaptura',permissions:['ordenes.crear'],
  authorize:async({auth})=>{if(!labScope(auth,'ordenes.crear'))throw new ApiError(403,'NO_AUTORIZADO');},
  schema:z.strictObject({catalog:z.enum(CATALOGOS_ALTA_CAPTURA),label:z.string().trim().min(1).max(160),attributes:z.record(z.string(),z.unknown()).optional()}),
  receipt:receiptFrom({operation_id:z.string(),item_id:z.string(),item_code:z.string(),revision:z.string()}),
  execute:({client:c,auth,key,body})=>agregarImplanteCaptura(c,config,{auth,key,clave:body.catalog,body})
 });
}
