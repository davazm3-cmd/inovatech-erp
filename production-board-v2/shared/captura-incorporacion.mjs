export function seleccionarTrabajosIncorporacion({mode,works,selectedIds=null}){
 const error=code=>({error:{status:409,code}});if(!['orden_completa','por_trabajos'].includes(mode))return error('CONFIGURACION_PENDIENTE');
 const pending=works.filter(w=>!w.incorporated);if(!pending.length)return error('YA_INCORPORADA');
 const ids=selectedIds??pending.map(w=>w.work_id);if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!pending.some(w=>w.work_id===id)))return{error:{status:422,code:'TRABAJO_NO_DISPONIBLE'}};
 if(mode==='orden_completa'&&(ids.length!==pending.length||pending.some(w=>!ids.includes(w.work_id))))return error('INCORPORACION_COMPLETA_REQUERIDA');
 return{items:pending.filter(w=>ids.includes(w.work_id)),remaining:pending.length-ids.length};
}
