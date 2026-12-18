import {implanteRetiradoPorBarraCaptura} from '../../../../shared/captura-barras.mjs';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {requireAny,audit} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from './captura-ordenes.js';
import {llegoATerminada,eventoOrden} from './ordenes.js';
const fail=(code,status=409)=>{throw new ApiError(status,code);};
export async function cambiarVigenciaTrabajoCaptura(c,config,{auth,key,orderId,workId,body,restore=false,reconciliarAceptacion=null,avisarClinica=null}){
 requireAny(auth,'ordenes.gestionar');const resolved=await customerContext(c,auth,body.context_id,{lock:true});
 if(resolved.context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
 const dto=await leerOrdenCaptura(c,config,auth,orderId,body.context_id,{lock:true});
 if(dto.cycle.cancelled_at||dto.cycle.delivered_at)fail('ORDEN_CERRADA');
 if(dto.revision!==body.expected_order_revision||dto.admin_revision!==body.expected_revision)fail('REVISION_CAMBIO');
 if(await llegoATerminada(c,config,orderId))fail('ORDEN_TERMINADA');
 if(dto.cycle.discarded_at)fail('TRANSICION_INVALIDA');
 // A1: UP antes que trabajo (orden común UP → trabajo, como la cancelación, el consumo y la atribución).
 const units=(await c.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number FOR UPDATE',[config.labId,orderId])).rows;
 const work=(await c.query('SELECT work_revision::text,retired_at FROM works WHERE laboratory_id=$1 AND order_id=$2 AND id=$3 FOR UPDATE',[config.labId,orderId,workId])).rows[0];
 if(!work)fail('NO_ENCONTRADO',404);if(work.work_revision!==body.expected_work_revision)fail('REVISION_CAMBIO');
 if(restore){
  const last=(await c.query('SELECT kind FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY at DESC,id DESC LIMIT 1',[config.labId,orderId,workId])).rows[0];
  if(!work.retired_at||units.length||last?.kind!=='retiro_trabajo')fail('TRANSICION_INVALIDA');
 }else{
  if(work.retired_at||units.some(u=>u.work_id===workId))fail('TRANSICION_INVALIDA');
  if(!(await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND order_id=$2 AND retired_at IS NULL AND id<>$3 LIMIT 1',[config.labId,orderId,workId])).rowCount)fail('TRANSICION_INVALIDA');
 }
 const catalog=restore?'motivos_correccion_estado':'motivos_cancelacion';
 const reason=(await c.query('SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3 AND active',[config.labId,catalog,body.reason_code])).rows[0];
 if(!reason)fail('MOTIVO_REQUERIDO',422);
 // Do not fake acceptance or cancel the inventory of neighboring works.
 if(dto.cycle.approved_at&&typeof reconciliarAceptacion!=='function')fail('CONFIGURACION_PENDIENTE');
 if(typeof avisarClinica!=='function'&&dto.cycle.review_status!=='borrador')fail('CONFIGURACION_PENDIENTE');
 const revision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision;
 const kind=restore?'restauracion_trabajo':'retiro_trabajo';
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,work_id,reason_catalog,reason_code,reason_label,reason_text,actor_id,context_id,operation_id)
 VALUES($1,$2,$3,$4,$5,$6,$6,'laboratorio',$7,$8,$9,$10,$11,$12,$13,$14)`,[config.labId,randomUUID(),orderId,revision,kind,dto.cycle.review_status,workId,catalog,body.reason_code,reason.label,body.reason,auth.user_id,body.context_id,key]);
 await c.query('SELECT captura_cambiar_vigencia_trabajo($1,$2,$3,$4,$5,$6,$7)',[config.labId,auth.user_id,key,orderId,workId,restore,body.reason]);
 if(dto.cycle.approved_at)await reconciliarAceptacion(c,config,{auth,key,orderId,workId,restore,frozen:!!dto.cycle.frozen_at,dto,body});
 const type=restore?'trabajo_restaurado':'trabajo_retirado';
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type,title:restore?'Trabajo restaurado':'Trabajo retirado',data:{work_id:workId,reason_code:body.reason_code,reason:body.reason}});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:type,data:{work_id:workId,reason_code:body.reason_code,reason:body.reason}});
 // BAR-20: retirar el Implante de 4 implantes o más que ya se cambió por una barra se le avisa al dentista como cambio a barra.
 const aBarra=restore?null:implanteRetiradoPorBarraCaptura(dto,workId);
 if(avisarClinica)await avisarClinica(c,config,{auth,key,orderId,workId,type,reason_code:body.reason_code,reason:body.reason,aBarra:aBarra?[aBarra]:[]});
 return {operation_id:key,order_id:orderId,work_id:workId,revision,retired:!restore};
}
