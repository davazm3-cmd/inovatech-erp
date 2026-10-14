import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
export function prepararCasoArchivo({orderId,contextId,metadata,kind,selected=[],reason=''}){
 if(kind==='archive'||kind==='restore'){const allowed=kind==='archive'?metadata.archive?.capabilities?.can_archive:metadata.archive?.capabilities?.can_restore;if(!allowed)return{error:'Esta acción de archivo no está disponible.'};return{path:`/captura/ordenes/${orderId}/archivo-vista/${kind==='archive'?'archivar':'restaurar'}`,body:{context_id:contextId}};}
 if(!metadata.case?.capabilities?.can_manage)return{error:'El contexto actual no permite gestionar casos.'};
 const current=metadata.case.current;
 if(kind==='remove'){const text=reason.trim();if(!current||!text||longitudTexto(text)>500)return{error:'Explique la separación del caso en 1 a 500 caracteres.'};return{path:`/captura/casos/${current.group_id}/quitar`,body:{order_id:orderId,reason:text}};}
 if(kind==='group'){const candidates=new Set(metadata.case.candidates.map(v=>v.order_id));if(!selected.length||selected.length>99||new Set(selected).size!==selected.length||selected.some(id=>!candidates.has(id)))return{error:'Seleccione órdenes compatibles y autorizadas de la lista actual.'};return{path:'/captura/casos',body:{order_ids:current?selected:[orderId,...selected],group_id:current?.group_id??null}};}
 return{error:'Seleccione una acción disponible.'};
}
