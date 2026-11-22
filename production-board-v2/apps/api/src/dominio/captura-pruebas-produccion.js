import {ApiError} from '../security.js';
import {eventoOrden} from './ordenes.js';
import {pruebasAbiertasTrabajo} from './captura-pruebas.js';

// La lectura se hace dentro de la transacción que ya bloqueó la UP. Una confirmación
// cubre solo los trabajos que esa acción termina o entrega, nunca toda la orden.
export async function confirmarPruebasAbiertas(c,config,{units,reason,auth,operation,action}){
 const open=[];
 for(const unit of units){
  for(const proof of await pruebasAbiertasTrabajo(c,config,{workId:unit.work_id}))
   open.push({unit,proof});
 }
 if(!open.length)return [];
 if(!reason?.trim()){
  const list=open.map(({unit,proof})=>`${unit.code}: ${proof.name}`).join(', ');
  const workCount=new Set(open.map(({unit})=>unit.work_id)).size;
  const error=new ApiError(422,'AVISO_SIN_MOTIVO',`${open.length} prueba(s) de ${workCount===1?'este trabajo':'estos trabajos'} siguen abiertas: ${list}. Escribe el motivo para continuar.`);
  error.acceptance_errors=open.map(({unit,proof})=>({code:'PRUEBA_ABIERTA',message:`${unit.code}: ${proof.name} (intento ${proof.attempt})`}));
  throw error;
 }
 for(const {unit,proof} of open){
  await eventoOrden(c,config,{orderId:unit.order_id,actor:auth.user_id,type:'prueba_abierta_confirmada',
   title:`${unit.code}: ${action} con prueba abierta`,detail:reason,
   unitId:unit.id,data:{proof_id:proof.id,proof_state:proof.state,attempt:proof.attempt,operation_id:operation,action}});
 }
 return open.map(({unit,proof})=>({unit_id:unit.id,proof_id:proof.id}));
}
