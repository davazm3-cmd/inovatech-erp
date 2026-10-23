// Closed clinical vocabulary: never copy arbitrary fields (patient, money or internal catalog policy).
const positions=['trabajo','linea','diente'];
export function mensajesClinicos(list,tipo){
 const result=[],seen=new Set();for(const item of list??[]){
  if(!item||typeof item.mensaje!=='string'||!item.mensaje.trim())continue;
  const code=item.id??item.codigo;if(typeof code!=='string'||!code.trim())continue;
  const message={code,tipo,mensaje:item.mensaje};for(const p of positions)if(Number.isInteger(item[p])&&item[p]>0)message[p]=item[p];
  if(item.blocks_acceptance===true)message.blocks_acceptance=true;
  // V-155: solo los datos clínicos de la celda deducida, campo por campo.
  const d=item.deduccion;if(d&&typeof d==='object'){const n=x=>Number.isInteger(x)?x:null,list=x=>Array.isArray(x)?x.filter(Number.isInteger):[];
   message.deduccion={concepto:typeof d.concepto==='string'?d.concepto:null,desde:n(d.desde),hasta:n(d.hasta),arcada:typeof d.arcada==='string'?d.arcada:null,extension:typeof d.extension==='string'?d.extension:null,piezas:n(d.piezas),dientes:list(d.dientes),ganchos:list(d.ganchos)};}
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
