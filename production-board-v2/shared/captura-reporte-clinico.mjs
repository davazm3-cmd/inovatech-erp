// Closed clinical vocabulary: never copy arbitrary fields (patient, money or internal catalog policy).
const positions=['trabajo','linea','diente'];
export function mensajesClinicos(list,tipo){
 const result=[],seen=new Set();for(const item of list??[]){
  if(!item||typeof item.mensaje!=='string'||!item.mensaje.trim())continue;
  const code=item.id??item.codigo;if(typeof code!=='string'||!code.trim())continue;
  const message={code,tipo,mensaje:item.mensaje};for(const p of positions)if(Number.isInteger(item[p])&&item[p]>0)message[p]=item[p];
  if(item.blocks_acceptance===true)message.blocks_acceptance=true;
  const signature=JSON.stringify([message.code,message.trabajo,message.linea,message.diente,message.mensaje]);if(seen.has(signature))continue;seen.add(signature);result.push(message);
 }return result;
}
export function reporteClinicoCaptura(validation,deductions){
 return{errors:mensajesClinicos([...(validation?.errors??[]),...(deductions?.errors??[])],'bloqueo'),warnings:mensajesClinicos([...(validation?.warnings??[]),...(deductions?.warnings??[])],'aviso'),suggestions:mensajesClinicos(deductions?.suggestions,'sugerencia')};
}
export function avisosEditorCaptura(localReport,serverReport,current=false){
 const server=current?serverReport:null;
 return{warnings:mensajesClinicos([...(localReport?.warnings??[]),...(server?.warnings??[]).map(w=>({...w,codigo:w.code}))],'aviso'),suggestions:mensajesClinicos((server?.suggestions??[]).map(w=>({...w,codigo:w.code})),'sugerencia')};
}
