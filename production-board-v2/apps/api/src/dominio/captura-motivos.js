import{ApiError}from'../security.js';import{resolverMotivosCaptura}from'../../../../shared/captura-motivos.mjs';
export function exigirMotivosCaptura(body){const result=resolverMotivosCaptura(body);if(result.field_errors.length||result.work_errors.length){const missing=result.work_errors.some(e=>e.codigo==='AVISO_SIN_MOTIVO'),error=new ApiError(422,'DATOS_INVALIDOS',missing?'Escriba el motivo de cada aviso marcado.':'Revise los motivos de los avisos.');Object.assign(error,{subcode:missing?'AVISO_SIN_MOTIVO':'MOTIVOS_INVALIDOS',field_errors:result.field_errors,work_errors:result.work_errors});throw error;}return result;}
export async function persistirReporteClinicoCaptura(c,config,{orderId,headerRevision,auth,key,contextId,captura,mapping,report,motivos}){
 const actor=(await c.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,auth.user_id])).rows[0];if(!actor)throw new ApiError(403,'NO_AUTORIZADO');
 await c.query('INSERT INTO capture_clinical_reports(laboratory_id,order_id,header_revision,order_revision,actor_id,actor_name,context_id,operation_id)SELECT $1,$2,$3,revision,$4,$5,$6,$7 FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId,headerRevision,auth.user_id,actor.display_name,contextId,key]);
 const warnings=report.warnings.filter(w=>w.code!=='COMBINACION_CON_MOTIVO');warnings.push(...motivos.warnings);
 const snapshot={warnings,suggestions:report.suggestions};let index=0;
 for(const message of [...warnings,...snapshot.suggestions]){const work=message.trabajo?captura.works[message.trabajo-1]:null,line=work&&message.linea?work.lines.find(l=>l.line_no===message.linea):null;
  await c.query(`INSERT INTO capture_clinical_messages(laboratory_id,order_id,header_revision,message_no,code,kind,message,work_id,work_revision,line_no,line_key,tooth,blocks_acceptance)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[config.labId,orderId,headerRevision,++index,message.code,message.tipo,message.mensaje,work?.id??null,work?.revision??null,line?.line_no??null,line?.line_key??null,message.diente??null,message.blocks_acceptance===true]);
 }
 for(const reason of motivos.motivos){const assigned=mapping.find(w=>w.client_work_key===reason.objetivo.work_key),work=captura.works.find(w=>w.id===assigned.work_id),line=work.lines.find(l=>l.line_key===reason.objetivo.line_key);
  await c.query(`INSERT INTO capture_clinical_reasons(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,tooth,warning_code,reason,registered_by,registered_name)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,orderId,headerRevision,assigned.work_id,assigned.work_revision,line.line_no,line.line_key,reason.objetivo.tooth,reason.aviso,reason.motivo,auth.user_id,actor.display_name]);
 }
 return snapshot;
}
export async function leerSnapshotClinicoCaptura(c,config,dto){
 const source=(await c.query('SELECT order_revision::text FROM capture_clinical_reports WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,dto.order_id,dto.header_revision])).rows[0];if(!source)return null;
 const items=(await c.query(`SELECT code,kind AS tipo,message AS mensaje,work_id,line_no AS linea,tooth AS diente,blocks_acceptance FROM capture_clinical_messages WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3 ORDER BY message_no`,[config.labId,dto.order_id,dto.header_revision])).rows;
 const current=new Map(dto.works.map((w,i)=>[w.work_id,i+1]));const convert=m=>({code:m.code,tipo:m.tipo,mensaje:m.mensaje,...(m.work_id?{trabajo:current.get(m.work_id)}:{}),...(m.linea?{linea:m.linea}:{}),...(m.diente?{diente:m.diente}:{}),...(m.blocks_acceptance?{blocks_acceptance:true}:{})});
 const visible=items.filter(m=>!m.work_id||current.has(m.work_id));return{source_order_revision:source.order_revision,warnings:visible.filter(m=>m.tipo!=='sugerencia').map(convert),suggestions:visible.filter(m=>m.tipo==='sugerencia').map(convert)};
}
