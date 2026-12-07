import {siguienteEventoPrueba,tiemposPrueba} from '../../../../shared/captura-pruebas.mjs';
import {NOMBRE_TIPO_CAPTURA} from '../../../../shared/captura-busqueda-nombre.mjs';
import * as T from '../../../../shared/captura-textos-pruebas.mjs';
import{comprobarOperacionPlanPublico}from'./captura-plan-edicion-autoridad.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {labScope,audit,currentSettings,notify,labToday} from '../comun.js';
import {proponerFechaCaptura,diasHabilesAtrasoCaptura} from '../../../../shared/captura-fechas.mjs';
import {leerCalendarioPlazos} from './captura-fechas.js';
import {autorizarChat} from './captura-mensajes.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
import {eventoOrden} from './ordenes.js';
export async function listarPruebasCaptura(c,config,auth,{orderId,contextId}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId});
 const proofs=(await c.query(`SELECT p.id,p.work_id,p.kind,p.proof_code,p.name,p.other_text,p.plan_order,p.created_by,p.at,
 coalesce(e.kind,'creada')AS state,coalesce(e.attempt,1)AS attempt,coalesce(e.seq,0)::text AS revision FROM order_proofs p LEFT JOIN LATERAL(SELECT kind,attempt,seq FROM order_proof_events WHERE laboratory_id=p.laboratory_id AND proof_id=p.id ORDER BY seq DESC LIMIT 1)e ON true WHERE p.laboratory_id=$1 AND p.order_id=$2 ORDER BY p.work_id,p.plan_order,p.at,p.id`,[config.labId,orderId])).rows;
 const ahora=new Date();
 for(const p of proofs){p.events=(await c.query('SELECT id,seq::text,kind,attempt,note,channel_kind,channel_code,actor_id,on_behalf_dentist_id,at FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq',[config.labId,p.id])).rows;p.tiempos=tiemposPrueba({creada:p.at,events:p.events},{ahora});}
 const activePortal=(await c.query("SELECT EXISTS(SELECT 1 FROM order_contexts ctx JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id)WHERE ctx.laboratory_id=$1 AND ctx.dentist_id=$2 AND ctx.active AND u.active AND ctx.kind IN('clinic_dentist','independent_dentist')) AS active",[config.labId,access.order.header.requesting_dentist_id])).rows[0].active;
 const channels=(await c.query("SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='canales_contacto' AND active ORDER BY ordinal,code",[config.labId])).rows;
 const context=access.resolved?.context;
 return {items:proofs,accepted:Boolean(access.order.approved_at),closed:Boolean(access.order.cancelled_at||access.order.delivered_at),channels,actor:{side:access.side,canManageOrders:!access.portal&&labScope(auth,'ordenes.gestionar'),canCreateOrders:context?.permissions.includes('orders.create')===true,canApproveProof:context?.permissions.includes('proofs.approve')===true,canRequestAdjustments:context?.permissions.includes('proofs.request_adjustments')===true,contextKind:context?.kind??null,dentistId:context?.dentist_id??null,requestingDentistId:access.order.header.requesting_dentist_id,requestingDentistHasActivePortal:activePortal}};
}
export async function agregarPruebaCaptura(c,config,auth,{orderId,contextId,key,body,budgetConversion=false,publicEdit=false,draftProof=false,textoLibre=false}){
 if(publicEdit)await comprobarOperacionPlanPublico(c,config,auth,{orderId,contextId,key});
 const privateLabDraft=draftProof&&(await c.query(`SELECT 1 FROM operations op
  JOIN orders o ON(o.laboratory_id,o.id)=(op.laboratory_id,$4)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(op.laboratory_id,$5)
  WHERE op.laboratory_id=$1 AND op.actor_id=$2 AND op.operation_id=$3
   AND op.command='guardarBorradorCaptura' AND op.status IS NULL
   AND op.context_id=$5 AND op.customer_id=o.customer_id
   AND op.capture_schema='captura-v1' AND ctx.user_id=$2 AND ctx.active
   AND ctx.kind='lab_staff' AND ctx.capture_duty='reception'
   AND (ctx.customer_id=o.customer_id OR ctx.customer_id IS NULL)
   AND o.captured_by=$2 AND o.capture_context_id=$5
   AND o.capture_schema='captura-v1' AND o.submitted_at IS NULL
   AND a.review_status='borrador' AND a.published_at IS NULL
   AND a.discarded_at IS NULL AND a.cancelled_at IS NULL
   AND EXISTS(SELECT 1 FROM order_context_grants g
    WHERE g.laboratory_id=$1 AND g.context_id=$5 AND g.permission='orders.create')`,
  [config.labId,auth.user_id,key,orderId,contextId])).rowCount>0;
 await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,write:true,lock:true,budgetConversion,operationId:key,
  laboratoryPermissions:privateLabDraft?['ordenes.crear']:null});
 const work=(await c.query(`SELECT w.id,w.position,i.category,cv.display_name,cv.no_proofs,cv.suggested_proof_codes FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id) JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.id=$3 AND w.retired_at IS NULL FOR UPDATE OF w`,[config.labId,orderId,body.work_id])).rows[0];if(!work)throw new ApiError(404,'NO_ENCONTRADO');
 // 216 · Pruebas por material: el material que no lleva pruebas no las admite; si declara pruebas sugeridas, solo esas.
 if(work.no_proofs)throw new ApiError(422,'SIN_PRUEBAS',T.textoMaterialSinPruebas({n:work.position,material:work.display_name}));
 if(body.kind==='catalogo'&&work.suggested_proof_codes?.length&&!work.suggested_proof_codes.includes(body.proof_code))throw new ApiError(422,'PRUEBA_NO_SUGERIDA',T.textoPruebaNoSugerida({n:work.position,material:work.display_name}));
 const policy=(await currentSettings(c,config,'ordenes.pruebas'))?.payload;
 if(body.kind==='otro'&&!body.other_text?.trim())throw new ApiError(422,'CAMPO_OBLIGATORIO',T.textoOtroSinTexto());
 // Pruebas en texto libre (David, 2026-12-06): en el formulario de captura el dentista escribe qué pruebas requiere; ese texto
 // no depende de «Permitir prueba «Otro»», que sigue valiendo para las pruebas que se agregan aparte.
 if(body.kind==='otro'&&!textoLibre&&(!policy||typeof policy.admite_otro!=='boolean'))throw new ApiError(409,'CONFIGURACION_PENDIENTE',T.textoOtroSinConfigurar());
 if(body.kind==='otro'&&!textoLibre&&!policy.admite_otro)throw new ApiError(422,'OTRO_NO_ADMITIDO',T.textoOtroNoAdmitido());
 const proofs=(await c.query(`SELECT p.plan_order,coalesce(e.kind,'creada')AS state FROM order_proofs p LEFT JOIN LATERAL(SELECT kind FROM order_proof_events WHERE laboratory_id=p.laboratory_id AND proof_id=p.id ORDER BY seq DESC LIMIT 1)e ON true WHERE p.laboratory_id=$1 AND p.work_id=$2`,[config.labId,body.work_id])).rows;
 if(policy?.maximo_por_trabajo!=null&&proofs.filter(p=>!['cancelada','cerrada_por_cancelacion'].includes(p.state)).length>=policy.maximo_por_trabajo)throw new ApiError(422,'LIMITE_PRUEBAS',T.textoLimitePruebas({n:work.position,maximo:policy.maximo_por_trabajo}));
 let name='Otro';
 if(body.kind==='catalogo'){if(!(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='pruebas' AND active AND attributes->'tipos_trabajo' ? $2",[config.labId,work.category])).rowCount)throw new ApiError(409,'CONFIGURACION_PENDIENTE',T.textoSinCatalogoPruebas({tipo:NOMBRE_TIPO_CAPTURA[work.category]??work.category}));const item=(await c.query("SELECT label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='pruebas' AND code=$2 AND active",[config.labId,body.proof_code])).rows[0];if(!item?.attributes.tipos_trabajo?.includes(work.category))throw new ApiError(422,'PRUEBA_NO_VALIDA',T.textoPruebaNoValida({prueba:item?.label??'La prueba elegida',tipoYSubtipo:`${NOMBRE_TIPO_CAPTURA[work.category]??work.category} · ${work.display_name}`}));name=item.label;}
 const id=randomUUID(),order=body.plan_order??Math.max(0,...proofs.map(p=>p.plan_order))+1;
 await c.query('INSERT INTO order_proofs(laboratory_id,id,order_id,work_id,kind,proof_catalog,proof_code,other_text,name,plan_order,created_by,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[config.labId,id,orderId,body.work_id,body.kind,body.kind==='catalogo'?'pruebas':null,body.kind==='catalogo'?body.proof_code:null,body.kind==='otro'?body.other_text:null,name,order,auth.user_id,contextId,key]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'prueba_creada',data:{proof_id:id,work_id:body.work_id}});
 return {status:201,result:{operation_id:key,order_id:orderId,proof_id:id,revision:'0',state:'creada'},reference:orderId};
}
export async function registrarEventoPruebaCaptura(c,config,auth,{orderId,contextId,key,proofId,body,plan=false,publicEdit=false}){
 if(publicEdit)await comprobarOperacionPlanPublico(c,config,auth,{orderId,contextId,key});
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,write:false,lock:true});
 if(!access.portal&&!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO',T.textoNoAutorizado());
 const admin=(await c.query('SELECT approved_at,cancelled_at,delivered_at,review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];
 if(admin.cancelled_at||admin.delivered_at)throw new ApiError(409,'ORDEN_CERRADA',T.textoOrdenCerrada({estado:admin.cancelled_at?'cancelada':'entregada'}));if(!admin.approved_at&&body.kind!=='cancelada')throw new ApiError(409,'ORDEN_NO_ACEPTADA');
 const proof=(await c.query('SELECT * FROM order_proofs WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,orderId,proofId])).rows[0];if(!proof)throw new ApiError(404,'NO_ENCONTRADO');
 const last=(await c.query('SELECT seq::text,kind,attempt FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,proofId])).rows[0],state=last?.kind??'creada',revision=last?.seq??'0';
 if(publicEdit&&(!plan||body.kind!=='cancelada'||state!=='creada'))throw new ApiError(409,'TRANSICION_INVALIDA','Una prueba que ya avanzó requiere su circuito operativo, no cancelar el plan desde esta edición.');
 if(revision!==body.expected_revision)throw new ApiError(409,'REVISION_CAMBIO');
 const transition=siguienteEventoPrueba({state,revision,attempt:last?.attempt??1},body);if(transition.error){if(transition.error==='MOTIVO_REQUERIDO')throw new ApiError(422,'MOTIVO_REQUERIDO',body.kind==='requiere_ajuste'?T.textoAjusteSinNota():undefined);if(transition.error==='TRANSICION_INVALIDA')throw new ApiError(409,'TRANSICION_INVALIDA',T.textoTransicionPrueba({estado:state,accion:body.kind}));throw new ApiError(409,transition.error);}
 const dentist=access.order.header.requesting_dentist_id;
 if(access.portal&&['aprobada','requiere_ajuste'].includes(body.kind)&&!access.resolved.context.permissions.includes(body.kind==='aprobada'?'proofs.approve':'proofs.request_adjustments'))throw new ApiError(403,'NO_AUTORIZADO',T.textoNoAutorizado());
 if(access.portal){if(body.kind==='cancelada'){if(admin.approved_at||!access.resolved.context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO',T.textoNoAutorizado());}else if(!['clinic_dentist','independent_dentist'].includes(access.resolved.context.kind)||access.resolved.context.dentist_id!==dentist||!['aprobada','requiere_ajuste'].includes(body.kind))throw new ApiError(403,'NO_AUTORIZADO',T.textoNoAutorizado());if(body.on_behalf_dentist_id||body.channel_code)throw new ApiError(400,'DATOS_INVALIDOS');}
 else if(!(plan&&body.kind==='cancelada'&&(publicEdit||admin.review_status==='borrador'&&!admin.approved_at))){
  if(!body.channel_code){const resp=['aprobada','requiere_ajuste'].includes(body.kind);throw new ApiError(422,'CAMPO_OBLIGATORIO',resp?T.textoCanalRespuesta({dentista:(await c.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist])).rows[0]?.display_name??'el dentista'}):undefined);}
  if(!(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='canales_contacto' AND code=$2 AND active",[config.labId,body.channel_code])).rowCount)throw new ApiError(422,'CANAL_INVALIDO');
  if(['aprobada','requiere_ajuste'].includes(body.kind)){
   if(body.on_behalf_dentist_id!==dentist)throw new ApiError(403,'NO_AUTORIZADO',T.textoNoAutorizado());
   if((await c.query("SELECT 1 FROM order_contexts c JOIN users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)WHERE c.laboratory_id=$1 AND c.dentist_id=$2 AND c.active AND u.active AND c.kind IN('clinic_dentist','independent_dentist')",[config.labId,dentist])).rowCount)throw new ApiError(422,'DENTISTA_CON_PORTAL',T.textoDentistaConPortal({dentista:(await c.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist])).rows[0]?.display_name??'El dentista'}));
  }else if(body.on_behalf_dentist_id)throw new ApiError(400,'DATOS_INVALIDOS');
 }
 const {attempt,revision:seq}=transition,id=randomUUID();
 await c.query('INSERT INTO order_proof_events(laboratory_id,id,proof_id,seq,kind,attempt,note,channel_kind,channel_catalog,channel_code,actor_id,on_behalf_dentist_id,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[config.labId,id,proofId,seq,body.kind,attempt,body.note??null,access.portal?'portal':'laboratorio',access.portal||plan?null:'canales_contacto',body.channel_code??null,auth.user_id,body.on_behalf_dentist_id??null,contextId,key]);
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:`prueba_${body.kind}`,title:`${proof.name}: ${body.kind.replaceAll('_',' ')}`,detail:body.note??null,data:{proof_id:proofId,attempt}});
 if(body.kind==='enviada'){
  const users=(await c.query("SELECT DISTINCT c.user_id FROM order_contexts c JOIN users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)WHERE c.laboratory_id=$1 AND c.customer_id=$2 AND c.dentist_id=$3 AND c.active AND u.active AND c.kind IN('clinic_dentist','independent_dentist')AND EXISTS(SELECT 1 FROM order_context_grants g WHERE g.laboratory_id=c.laboratory_id AND g.context_id=c.id AND g.permission='orders.read')",[config.labId,access.order.customer_id,dentist])).rows;
  for(const user of users)await notify(c,config,{kind:'captura.prueba_enviada',module:'orden',title:'Prueba enviada al dentista',body:`${proof.name} · intento ${attempt}`,entity:'orden',entityId:orderId,audienceUserId:user.user_id});
 }else if(['aprobada','requiere_ajuste'].includes(body.kind))await notify(c,config,{kind:'captura.prueba_respuesta',module:'orden',title:body.kind==='aprobada'?'Prueba aprobada':'Prueba requiere ajuste',body:body.note??proof.name,entity:'orden',entityId:orderId,audience:'ordenes.gestionar'});
 await recorrerCompromisoPorPrueba(c,config,auth,{orderId,key,proof,kind:body.kind,attempt,seq});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:`prueba_${body.kind}`,data:{proof_id:proofId,attempt}});
 return {status:200,result:{operation_id:key,order_id:orderId,proof_id:proofId,revision:seq,state:body.kind,attempt},reference:orderId};
}

// CAP-01 (David, 2026-11-10; SPEC R-142): al volver la prueba («de_regreso») o al responderla el dentista («aprobada»,
// «requiere_ajuste»), la fecha compromiso del trabajo se recorre los días que el trabajo estuvo en prueba: días hábiles del
// calendario laboral (R-124) entre el día de envío y el de regreso, sin contar el de envío. Cada día cuenta una vez por trabajo:
// si otra prueba del mismo trabajo ya volvió y recorrió días que se traslapan, esos no se vuelven a sumar. Sin calendario laboral
// vigente no se recorre (R-125; David, 2026-12-04): se avisa a quien administra la configuración que falta. Queda en el historial con el motivo del sistema «Prueba con
// el dentista» (función 252) y se avisa a la clínica. Si no hay días nuevos, no se mueve nada.
const REGRESOS_PRUEBA=new Set(['aprobada','requiere_ajuste','de_regreso']);
const diaSiguiente=fecha=>{const d=new Date(`${fecha}T00:00:00.000Z`);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);};
const diaAnterior=fecha=>{const d=new Date(`${fecha}T00:00:00.000Z`);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);};
function diasDelTramo({salida,regreso},abierto){const dias=[];for(let d=diaSiguiente(salida);d<=regreso;d=diaSiguiente(d))if(abierto(d))dias.push(d);return dias;}
export async function recorrerCompromisoPorPrueba(c,config,auth,{orderId,key,proof,kind,attempt,seq}){
 if(!REGRESOS_PRUEBA.has(kind)||!proof.work_id)return null;
 // Tramos con el dentista de todas las pruebas del trabajo: cada «enviada» hasta el evento que la devuelve.
 const eventos=(await c.query(`SELECT e.proof_id,e.seq::text,e.kind,(e.at AT TIME ZONE $3)::date::text AS dia FROM order_proof_events e
  JOIN order_proofs p ON(p.laboratory_id,p.id)=(e.laboratory_id,e.proof_id) WHERE e.laboratory_id=$1 AND p.work_id=$2 ORDER BY e.proof_id,e.seq`,
  [config.labId,proof.work_id,config.laboratoryTimezone])).rows;
 const tramos=[];let abiertoDesde=null,prueba=null;
 for(const e of eventos){if(e.proof_id!==prueba){prueba=e.proof_id;abiertoDesde=null;}
  if(e.kind==='enviada')abiertoDesde=e.dia;
  else if(abiertoDesde){if(REGRESOS_PRUEBA.has(e.kind))tramos.push({salida:abiertoDesde,regreso:e.dia,actual:e.proof_id===proof.id&&e.seq===String(seq)});abiertoDesde=null;}}
 const actual=tramos.find(t=>t.actual);if(!actual)return null;
 const hoy=await labToday(c,config),calendar=await leerCalendarioPlazos(c,config,hoy);
 if(!calendar){
  await notify(c,config,{kind:'captura.compromiso_sin_calendario',module:'orden',title:T.TITULO_COMPROMISO_SIN_CALENDARIO,body:T.textoCompromisoSinCalendario({prueba:proof.name}),entity:'orden',entityId:orderId,audience:'configuracion.gestionar'});
  return null;
 }
 // Un día cuenta si es hábil y no lo cubre otro tramo del mismo trabajo que ya volvió.
 const habil=d=>diasHabilesAtrasoCaptura({vencimiento:diaAnterior(d),hoy:d,calendar})===1;
 const cubiertos=new Set(tramos.filter(t=>!t.actual).flatMap(t=>diasDelTramo(t,()=>true)));
 const dias=diasDelTramo(actual,habil).filter(d=>!cubiertos.has(d)).length;
 if(dias<=0)return null;
 const trabajo=(await c.query(`SELECT wa.committed_due_date::text AS fecha,(SELECT count(*)::int FROM works o WHERE o.laboratory_id=w.laboratory_id AND o.order_id=w.order_id AND o.retired_at IS NULL AND o.position<=w.position) AS n
  FROM work_admin wa JOIN works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id) WHERE wa.laboratory_id=$1 AND wa.order_id=$2 AND wa.work_id=$3 AND w.retired_at IS NULL`,[config.labId,orderId,proof.work_id])).rows[0];
 if(!trabajo?.fecha)return null;
 const nueva=proponerFechaCaptura({received_date:trabajo.fecha,business_days:dias,calendar});
 const motivo=T.textoMotivoRecorridoPrueba({prueba:proof.name,intento:attempt,dias});
 try{await c.query('SELECT public.capture_shift_commitment_for_proof($1,$2,$3,$4,$5,$6)',[auth.user_id,key,orderId,proof.id,nueva,motivo]);}
 catch(error){const code=String(error.message).split(':')[0];if(['NO_AUTORIZADO','TRANSICION_INVALIDA','TRABAJO_AJENO','SIN_CAMBIOS','MOTIVO_REQUERIDO','DATOS_INVALIDOS'].includes(code))throw new ApiError(code==='NO_AUTORIZADO'?403:code==='TRANSICION_INVALIDA'||code==='SIN_CAMBIOS'?409:422,code);throw error;}
 const order=(await c.query('SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId])).rows[0];
 const candidatos=(await c.query(`SELECT ctx.id,ctx.user_id FROM order_contexts ctx JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id) WHERE ctx.laboratory_id=$1 AND ctx.customer_id=$2 AND ctx.active AND u.active AND ctx.kind IN('clinic_admin','clinic_staff','clinic_dentist','independent_dentist')ORDER BY ctx.user_id,ctx.id`,[config.labId,order.customer_id])).rows;
 const enviados=new Set();
 for(const p of candidatos){
  if(enviados.has(p.user_id)||p.user_id===auth.user_id)continue;
  // Sin acceso vigente para esa persona, no se le avisa; el aviso de otra persona nunca tumba la respuesta a la prueba.
  try{await autorizarChat(c,config,{laboratory_id:config.labId,user_id:p.user_id},{orderId,contextId:p.id,lock:true});}catch(e){if(e instanceof ApiError)continue;throw e;}
  await notify(c,config,{kind:'captura.compromiso_recorrido',module:'orden',title:T.TITULO_COMPROMISO_RECORRIDO,body:T.textoCompromisoRecorrido({n:trabajo.n,antes:trabajo.fecha,despues:nueva,motivo}),entity:'orden',entityId:orderId,audienceUserId:p.user_id});
  enviados.add(p.user_id);
 }
 return {antes:trabajo.fecha,despues:nueva,dias};
}

// Integración con cancelación: llamar después de registrar cancelled_at, en su misma TRX/operación.
export async function cerrarPruebasPorCancelacion(c,config,{orderId,auth,key,contextId=null,reason=null,workId=null}){
 const rows=(await c.query(`SELECT p.id,coalesce(e.seq,0)::text AS seq,coalesce(e.attempt,1)AS attempt FROM order_proofs p LEFT JOIN LATERAL(SELECT seq,attempt,kind FROM order_proof_events WHERE laboratory_id=p.laboratory_id AND proof_id=p.id ORDER BY seq DESC LIMIT 1)e ON true WHERE p.laboratory_id=$1 AND p.order_id=$2 AND ($3::uuid IS NULL OR p.work_id=$3) AND coalesce(e.kind,'creada')NOT IN('aprobada','cancelada','cerrada_por_cancelacion')`,[config.labId,orderId,workId])).rows;
 for(const p of rows){await c.query("INSERT INTO order_proof_events(laboratory_id,id,proof_id,seq,kind,attempt,note,channel_kind,actor_id,context_id,operation_id)VALUES($1,$2,$3,$4,'cerrada_por_cancelacion',$5,$6,'laboratorio',$7,$8,$9)",[config.labId,randomUUID(),p.id,String(BigInt(p.seq)+1n),p.attempt,reason,auth.user_id,contextId,key]);await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'prueba_cerrada_por_cancelacion',title:'Prueba cerrada por cancelación',data:{proof_id:p.id,attempt:p.attempt}});}
 return rows.length;
}
export async function pruebasAbiertasTrabajo(c,config,{workId}){
 return(await c.query(`SELECT p.id,p.name,coalesce(e.kind,'creada')AS state,coalesce(e.attempt,1)AS attempt FROM order_proofs p LEFT JOIN LATERAL(SELECT kind,attempt FROM order_proof_events WHERE laboratory_id=p.laboratory_id AND proof_id=p.id ORDER BY seq DESC LIMIT 1)e ON true WHERE p.laboratory_id=$1 AND p.work_id=$2 AND coalesce(e.kind,'creada')NOT IN('aprobada','cancelada','cerrada_por_cancelacion')ORDER BY plan_order,p.id`,[config.labId,workId])).rows;
}

// Cancelar el plan dentro de la misma transacción de guardarBorradorCaptura.
export async function cancelarPruebaPlanCaptura(c,config,auth,{orderId,contextId,key,workId,body,budgetConversion=false,publicEdit=false}){
 if(publicEdit)await comprobarOperacionPlanPublico(c,config,auth,{orderId,contextId,key});
 const op=publicEdit?true:(await c.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND(command='guardarBorradorCaptura' OR($4::boolean AND order_id=$5 AND context_id=$6 AND command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto'))) AND status IS NULL",[config.labId,auth.user_id,key,budgetConversion,orderId,contextId])).rowCount;
 if(!op)throw new ApiError(403,'NO_AUTORIZADO',T.textoNoAutorizado());
 const proof=(await c.query('SELECT work_id FROM order_proofs WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,orderId,body.proof_id])).rows[0];
 if(!proof||proof.work_id!==workId)throw new ApiError(422,'TRABAJO_AJENO');
 return registrarEventoPruebaCaptura(c,config,auth,{orderId,contextId,key,proofId:body.proof_id,body:{kind:'cancelada',expected_revision:body.expected_revision,note:body.reason},plan:true,publicEdit});
}
