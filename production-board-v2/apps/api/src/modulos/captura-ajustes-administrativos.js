import {z} from 'zod';
import {uuid,textoCaptura,motivoCaptura,parse} from '../contracts.js';
import {commandRoute,readRoute,receiptFrom,revision,labScope,labToday,audit} from '../comun.js';
import {ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {validarFechasCabecera,eventoOrden,llegoATerminada} from '../dominio/ordenes.js';
import {copiarEstadosOdontograma} from '../dominio/captura-odontograma.js';
import {copiarElementosCaptura} from '../dominio/captura-elementos.js';
import {avisarCambioCaptura} from '../dominio/captura-avisos-cambio.js';
import {avisosLlegadaTrabajo} from '../dominio/captura-recepcion-digital.js';
import {validarCompromisoCaptura,MENSAJE_CAMBIO_RECEPCION_SIN_MOTIVO} from '../../../../shared/captura-fechas.mjs';
import {mismoInstanteRecepcion} from '../../../../shared/captura-instantes.mjs';

const params=z.strictObject({id:uuid});
const date=z.iso.date();
// R-236: el texto del motivo de la fecha compromiso es opcional (obligatorio solo con «Otro», lo decide validarCompromisoCaptura);
// en prioridad y sede el motivo sigue siendo obligatorio. En «fechas» se exige a mano para decir V-062.
const reason=motivoCaptura().min(1);
const optionalReason=motivoCaptura().nullable().optional();
const common={context_id:uuid,expected_revision:revision,expected_admin_revision:revision};
const schema=z.discriminatedUnion('kind',[
 z.strictObject({...common,reason:optionalReason,kind:z.literal('compromiso'),work_id:uuid,committed_due_date:date,reason_code:z.string().trim().max(40).nullable().optional()}),
 z.strictObject({...common,reason,kind:z.literal('prioridad'),priority:z.enum(['normal','alta','urgente'])}),
 z.strictObject({...common,reason,kind:z.literal('sede'),site_id:uuid.nullable()}),
 z.strictObject({...common,reason:optionalReason,kind:z.literal('fechas'),received_at:z.iso.datetime({offset:true}).nullable().optional(),requested_due_date:date.nullable().optional(),requested_due_time:z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/).nullable().optional()})
]);
const denied=()=>{throw new ApiError(403,'NO_AUTORIZADO');};
const conflict=(code='TRANSICION_INVALIDA')=>{throw new ApiError(409,code);};
const allowed=auth=>labScope(auth,'ordenes.gestionar')||labScope(auth,'ordenes.revisar');

async function authority(c,config,auth,orderId,contextId,{lock=false}={}){
 if(!allowed(auth))denied();
 const resolved=await customerContext(c,auth,contextId,{lock});
 if(resolved.context.kind!=='lab_staff'||!resolved.context.permissions.includes('orders.read'))denied();
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock});
 return dto;
}
async function metadata(c,config,auth,id,contextId){
 const dto=await authority(c,config,auth,id,contextId);
 const admin=(await c.query('SELECT priority,site_id,committed_due_date::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0];
 const works=(await c.query(`SELECT wa.work_id,wa.committed_due_date::text FROM work_admin wa JOIN works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=$1 AND wa.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,id])).rows;
 const sites=(await c.query('SELECT id,display_name FROM sites WHERE laboratory_id=$1 AND active ORDER BY display_name,id',[config.labId])).rows;
 const date_reasons=(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='fecha_compromiso' ORDER BY code='otro',label")).rows;
 return {order_id:id,revision:dto.revision,admin_revision:dto.admin_revision,header_revision:dto.header_revision,header:dto.header,
  cycle:dto.cycle,priority:admin.priority,site_id:admin.site_id,committed_due_date:admin.committed_due_date,works,sites,date_reasons,
  laboratory_today:await labToday(c,config),...await puedeCambiar(c,config,dto,id)};
}
// Decisión de David (2026-10-21): en Terminada solo cambia la fecha compromiso, con motivo; prioridad, sede y fechas quedan cerradas.
async function puedeCambiar(c,config,dto,id){
 const abierta=Boolean(dto.cycle.approved_at&&!dto.cycle.cancelled_at&&!dto.cycle.delivered_at);
 return {can_change:abierta&&!await llegoATerminada(c,config,id),can_change_commitment:abierta};
}
async function execute(c,config,auth,key,id,body){
 const dto=await authority(c,config,auth,id,body.context_id,{lock:true});
 if(dto.revision!==body.expected_revision||dto.admin_revision!==body.expected_admin_revision)conflict('REVISION_CAMBIO');
 if(!dto.cycle.approved_at||dto.cycle.cancelled_at||dto.cycle.delivered_at||(body.kind!=='compromiso'&&await llegoATerminada(c,config,id)))conflict();
 const lab=config.labId,base={operation_id:key,order_id:id,revision:dto.revision,admin_revision:dto.admin_revision,header_revision:dto.header_revision};
 if(body.kind==='compromiso'){
  const current=(await c.query(`SELECT wa.committed_due_date::text,wa.proposed_due_date::text,wa.proposal_business_days,cv.display_name AS concepto,
    (SELECT count(*)::int FROM works o WHERE o.laboratory_id=w.laboratory_id AND o.order_id=w.order_id AND o.retired_at IS NULL AND o.position<=w.position) AS n
   FROM work_admin wa JOIN works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
   LEFT JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(wa.laboratory_id,wa.proposal_item_id,wa.proposal_item_version)
   WHERE wa.laboratory_id=$1 AND wa.order_id=$2 AND wa.work_id=$3 AND w.retired_at IS NULL`,[lab,id,body.work_id])).rows[0];
  if(!current)throw new ApiError(422,'TRABAJO_AJENO');
  const codes=(await c.query("SELECT code FROM capture_system_reasons WHERE kind='fecha_compromiso'")).rows.map(row=>row.code);
  try{validarCompromisoCaptura({hoy:await labToday(c,config),received_date:dto.header.received_at?(await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS date',[dto.header.received_at,config.laboratoryTimezone])).rows[0].date:null,
   propuesta:current.proposed_due_date,nueva:body.committed_due_date,anterior:current.committed_due_date,motivo:body.reason_code?{code:body.reason_code,text:body.reason}:null,motivos:codes,contexto:{n:current.n,dias:current.proposal_business_days,concepto:current.concepto}});}
  catch(error){throw new ApiError(error.status??422,error.code??'DATOS_INVALIDOS',error.message);}
  try{await c.query('SELECT public.capture_change_commitment($1,$2,$3,$4,$5,$6,$7,$8)',[auth.user_id,key,body.context_id,id,body.work_id,body.committed_due_date,body.reason_code,body.reason??null]);}
  catch(error){const code=String(error.message).split(':')[0];if(['NO_AUTORIZADO','TRANSICION_INVALIDA','TRABAJO_AJENO','SIN_CAMBIOS','MOTIVO_REQUERIDO'].includes(code))throw new ApiError(code==='NO_AUTORIZADO'?403:code==='TRABAJO_AJENO'||code==='MOTIVO_REQUERIDO'?422:409,code);throw error;}
  base.admin_revision=String(BigInt(base.admin_revision)+1n);
  // R-127/R-234: el cambio con motivo avisa a la clínica (fecha anterior, nueva y motivo); el motivo «urgencia» usa el mismo aviso.
  const etiqueta=body.reason_code?(await c.query("SELECT label FROM capture_system_reasons WHERE kind='fecha_compromiso' AND code=$1",[body.reason_code])).rows[0]?.label??null:null;
  await avisarCambioCaptura(c,config,{auth,key,orderId:id,compromiso:{n:current.n,antes:current.committed_due_date,despues:body.committed_due_date,motivo:body.reason_code?(etiqueta??body.reason_code):null,texto:body.reason?.trim()||etiqueta}});
 }else if(body.kind==='fechas'){
  if(body.received_at===undefined&&body.requested_due_date===undefined&&body.requested_due_time===undefined)throw new ApiError(422,'SIN_CAMBIOS');
  if(dto.cycle.frozen_at)conflict('CAMBIO_PRODUCTIVO_REQUERIDO');
  if(!body.reason)throw body.received_at!==undefined?new ApiError(422,'MOTIVO_REQUERIDO',MENSAJE_CAMBIO_RECEPCION_SIN_MOTIVO):new ApiError(422,'MOTIVO_REQUERIDO');
  const received=body.received_at===undefined?dto.header.received_at:body.received_at,
   requested=body.requested_due_date===undefined?dto.header.requested_due_date:body.requested_due_date,
   // Hora deseada (2026-10-19): acompaña a su fecha; si la fecha cambia sin hora nueva, la hora anterior no se arrastra.
   requestedTime=requested==null?null:body.requested_due_time!==undefined?body.requested_due_time:requested===dto.header.requested_due_date?dto.header.requested_due_time??null:null;
  if(body.requested_due_time!=null&&requested==null)throw new ApiError(400,'DATOS_INVALIDOS','La hora deseada necesita su fecha deseada.');
  if(mismoInstanteRecepcion(received,dto.header.received_at)&&requested===dto.header.requested_due_date&&requestedTime===(dto.header.requested_due_time??null))throw new ApiError(422,'SIN_CAMBIOS');
  await validarFechasCabecera(c,config,{requestedDueDate:requested,receivedAt:received});
  const next=String(BigInt(dto.header_revision)+1n);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,origin_channel,origin_reference,received_at,requested_due_date,requested_due_time,instructions,customer_branch_id)
   SELECT laboratory_id,order_id,$4,patient_reference,requesting_dentist_id,dentition,origin_channel,origin_reference,$5::timestamptz,$6::date,$7::time,instructions,customer_branch_id
   FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`,[lab,id,dto.header_revision,next,received,requested,requestedTime]);
  await copiarEstadosOdontograma(c,config,{orderId:id,fromRevision:dto.header_revision,toRevision:next});
  await copiarElementosCaptura(c,config,{orderId:id,fromHeader:dto.header_revision,toHeader:next});
  base.revision=(await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[lab,id,next])).rows[0].revision;
  base.admin_revision=(await c.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[lab,id])).rows[0].revision;
  base.header_revision=next;
  // V-330: se registró la llegada de un pedido aceptado que no la tenía; se muestra la propuesta junto a la fecha vigente.
  if(received&&!dto.header.received_at){const avisos=await avisosLlegadaTrabajo(c,config,{dto:await authority(c,config,auth,id,body.context_id)});if(avisos.length)base.avisos=avisos;}
 }else{
  if(body.kind==='prioridad'){
   const current=(await c.query('SELECT priority FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows[0].priority;
   if(current===body.priority)throw new ApiError(422,'SIN_CAMBIOS');
   base.admin_revision=(await c.query('UPDATE order_admin SET priority=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[lab,id,body.priority])).rows[0].revision;
  }else{
   if(body.site_id&&!(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active',[lab,body.site_id])).rowCount)throw new ApiError(422,'SEDE_INVALIDA');
   const current=(await c.query('SELECT site_id FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows[0].site_id;
   if(current===body.site_id)throw new ApiError(422,'SIN_CAMBIOS');
   base.admin_revision=(await c.query('UPDATE order_admin SET site_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[lab,id,body.site_id])).rows[0].revision;
  }
 }
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:id,action:'ajuste_administrativo_captura',data:{kind:body.kind,reason:body.reason,work_id:body.work_id??null,header_revision:base.header_revision,admin_revision:base.admin_revision}});
 await eventoOrden(c,config,{orderId:id,actor:auth.user_id,type:body.kind==='compromiso'?'compromiso_fijado':body.kind==='fechas'?'cabecera_actualizada':'datos_actualizados',title:'Cambio administrativo de la orden',detail:body.reason,data:{kind:body.kind,reason:body.reason,work_id:body.work_id??null,operation_id:key}});
 return base;
}
export async function registrar({app,pool,config}){
 readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/ajustes-administrativos',null,(c,req,auth)=>metadata(c,config,auth,parse(params,req.params).id,parse(uuid,req.headers['x-order-context'])));
 commandRoute(app,pool,config)('/api/v1/captura/ordenes/:id/ajustes-administrativos',{
  name:'ajustarAdministracionCaptura',params,schema,permissions:['ordenes.gestionar','ordenes.revisar'],
  receipt:receiptFrom({operation_id:uuid,order_id:uuid,revision,admin_revision:revision,header_revision:revision,avisos:z.array(z.object({work_id:uuid,n:z.number(),proposed_due_date:z.string().nullable(),committed_due_date:z.string().nullable(),message:z.string()}))}),
  authorize:({client,auth,params:route,body})=>authority(client,config,auth,route.id,body.context_id),
  record:async({client,auth,params:route,body})=>{const dto=await authority(client,config,auth,route.id,body.context_id);return{contract_version:2,order_id:route.id,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1'};},
  execute:async({client,auth,key,params:route,body})=>({status:200,result:await execute(client,config,auth,key,route.id,body),reference:route.id})
 });
}
