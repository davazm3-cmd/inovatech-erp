import {ApiError} from '../security.js';
import {labScope,audit,notify} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from './captura-ordenes.js';
import {llegoATerminada,eventoOrden} from './ordenes.js';
import {bloquearEnviosDe,cancelarUnidadesDeTrabajo} from './flujo.js';
import {cancelarOrdenInventario} from './reservas.js';
import {reconciliarRetiroCongelado} from './captura-retiro-congelado.js';
import {avisarCambioCaptura} from './captura-avisos-cambio.js';
import {cerrarPruebasPorCancelacion} from './captura-pruebas.js';
import {validarRelacionCancelacionCaptura} from '../../../../shared/captura-cancelacion.mjs';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
import {referenciaMotivoCancelacionCaptura} from '../../../../shared/captura-cancelacion-motivo.mjs';

const fail=(code,status=409)=>{throw new ApiError(status,code);};
export async function cancelarTrabajoConUpCaptura(c,config,{auth,key,orderId,workId,body}){
 // Mantener el orden de candados del motor: envíos antes de orden/UP.
 const ids=(await c.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY id',
   [config.labId,orderId,workId])).rows.map(r=>r.id);
 const enviosBloqueados=await bloquearEnviosDe(c,config,{unitIds:ids});
 if(!labScope(auth,'ordenes.cancelar'))fail('NO_AUTORIZADO',403);
 const resolved=await customerContext(c,auth,body.context_id,{lock:true});
 if(resolved.context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
 const dto=await leerOrdenCaptura(c,config,auth,orderId,body.context_id,{lock:true});
 if(dto.revision!==body.expected_order_revision||dto.admin_revision!==body.expected_revision)fail('REVISION_CAMBIO');
 if(dto.cycle.delivered_at||await llegoATerminada(c,config,orderId))fail('ORDEN_TERMINADA');
 if(!dto.cycle.approved_at||!dto.cycle.frozen_at||dto.cycle.cancelled_at||dto.cycle.discarded_at)fail('TRANSICION_INVALIDA');
 // A1: UP antes que trabajo, como cancelarOrden, el cambio productivo y el consumo (UP → trabajo); tomar el trabajo
 // primero cruzaba con consumirMaterial/atribuirUnidad, que bloquean la UP y luego el trabajo.
 await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY unit_number FOR UPDATE',
   [config.labId,orderId,workId]);
 const work=(await c.query('SELECT id,work_revision::text,retired_at FROM works WHERE laboratory_id=$1 AND order_id=$2 AND id=$3 FOR UPDATE',
   [config.labId,orderId,workId])).rows[0];
 if(!work)fail('NO_ENCONTRADO',404);
 if(work.work_revision!==body.expected_work_revision)fail('REVISION_CAMBIO');
 if(work.retired_at||!(await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND order_id=$2 AND id<>$3 AND retired_at IS NULL LIMIT 1',
   [config.labId,orderId,workId])).rowCount)fail('TRANSICION_INVALIDA');
 const reason=(await c.query("SELECT code,label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_cancelacion' AND code=$2 AND active",
   [config.labId,body.reason_code])).rows[0];
 if(!reason)fail('MOTIVO_INVALIDO',422);
 if(typeof reason.attributes?.exige_orden_relacionada!=='boolean')fail('CONFIGURACION_PENDIENTE');
 if(!longitudTexto(body.reason_text)||longitudTexto(body.reason_text)>500)fail('MOTIVO_REQUERIDO',422);
 const related=body.related_order_id?(await c.query('SELECT id,laboratory_id,customer_id FROM orders WHERE laboratory_id=$1 AND id=$2',
   [config.labId,body.related_order_id])).rows[0]:null;
 if(body.related_order_id&&!related)fail('ORDEN_RELACIONADA_INVALIDA',422);
 const relatedError=validarRelacionCancelacionCaptura({order:{id:orderId,laboratory_id:config.labId,customer_id:dto.customer_id},related,requiresRelated:reason.attributes.exige_orden_relacionada});
 if(relatedError)throw new ApiError(relatedError.status,relatedError.code);
 const full=body.reason_text.trim(),reference=referenciaMotivoCancelacionCaptura(full,{actorId:auth.user_id,operationId:key});
 const revision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
   [config.labId,orderId])).rows[0].revision;
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,work_id,reason_catalog,reason_code,reason_label,reason_text,related_order_id,actor_id,context_id,operation_id)
   VALUES($1,gen_random_uuid(),$2,$3,'cancelacion_trabajo',$4,$4,'laboratorio',$5,'motivos_cancelacion',$6,$7,$8,$9,$10,$11,$12)`,
 [config.labId,orderId,revision,dto.cycle.review_status,workId,reason.code,reason.label,full,body.related_order_id??null,auth.user_id,body.context_id,key]);
 const up=await cancelarUnidadesDeTrabajo(c,config,{orderId,workId,reason:reference,auth,key,enviosBloqueados});
 await cancelarOrdenInventario(c,config,{orderId,workId,folio:dto.cycle.folio,reason:reference,auth,key});
 await c.query('SELECT public.captura_cancelar_trabajo_vigencia($1,$2,$3,$4,$5,$6)',
   [config.labId,auth.user_id,key,orderId,workId,full]);
 await cerrarPruebasPorCancelacion(c,config,{orderId,workId,auth,key,contextId:body.context_id,reason:full});
 const acceptance=await reconciliarRetiroCongelado(c,config,{auth,key,orderId,workId,restore:false,cancel:true,body:{context_id:body.context_id,reason:full}});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'trabajo_cancelado',title:'Trabajo cancelado',detail:full,
   data:{work_id:workId,reason_code:reason.code,related_order_id:body.related_order_id??null,units:up.units.map(u=>u.code)}});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'trabajo_cancelado',
   data:{work_id:workId,reason_code:reason.code,units:up.units.map(u=>u.code),review_id:acceptance.review_id}});
 await avisarCambioCaptura(c,config,{auth,key,orderId});
 await notify(c,config,{kind:'finanzas.trabajo_cancelado',severity:'advertencia',module:'finanzas',title:'Trabajo cancelado en producción',
   body:'El cargo y los pagos de la orden no cambiaron. Cobranza decide si corresponde un ajuste.',entity:'orden',entityId:orderId,audience:'finanzas.cobranza'});
 return {status:200,result:{operation_id:key,order_id:orderId,work_id:workId,revision,admin_revision:
   (await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].revision,
   units:up.units.map(u=>u.code)},reference:orderId};
}
