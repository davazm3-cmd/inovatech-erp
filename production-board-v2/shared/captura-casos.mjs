export function firmaTrabajoDuplicado(work){
 const teeth=[...new Set((work.lines??[]).flatMap(l=>(l.teeth??[]).map(t=>t.tooth)))].sort((a,b)=>a-b);
 const concepts=teeth.length?[]:[...new Set((work.lines??[]).flatMap(l=>[l.catalog_item_id,...(l.material_item_id?[l.material_item_id]:[])]))].sort();
 const arches=work.category==='guardas'?[...new Set((work.lines??[]).map(l=>l.arch).filter(Boolean))].sort():[];
 return JSON.stringify({category:work.category,teeth,concepts,arches});
}
export function coincideTrabajoDuplicado(left,right){return firmaTrabajoDuplicado(left)===firmaTrabajoDuplicado(right);}
export function validarCasoCaptura(group,order){
 const folio=order.folio??'sin folio';
 if(group.customer_id!==order.customer_id)return {status:422,code:'CLIENTE_DISTINTO',message:`La orden ${folio} es de otro cliente.`};
 if(group.patient_match_key!==order.patient_comparison_key)return {status:422,code:'PACIENTE_DISTINTO',message:`La orden ${folio} es de otro paciente (${order.patient_reference??'sin nombre'}). Un caso junta órdenes del mismo paciente.`};return null;
}
export function errorArchivoVistaCaptura({portal,accepted,action}){return portal&&accepted&&action==='archivar'?{status:409,code:'PEDIDO_ACEPTADO',message:'El laboratorio ya aceptó el pedido: no puede archivarlo desde el portal.'}:null;}
export function errorOrigenRepeticionCaptura({cancelled,folio=null,works}){
 const label=folio??'sin folio';
 if(cancelled)return {status:409,code:'TRANSICION_INVALIDA',message:`La orden ${label} está cancelada: no se puede repetir.`};
 if(!Array.isArray(works)||!works.length)return {status:422,code:'TRABAJO_REQUERIDO',message:'Seleccione los trabajos originales que quiere repetir.'};
 const pending=works.findIndex(w=>!w.delivered);
 if(pending>=0)return {status:409,code:'TRANSICION_INVALIDA',message:`El trabajo ${works[pending].number??pending+1} de la orden ${label} aún no se entrega: rehacerlo es un retrabajo de Producción, no una repetición.`};return null;
}
// V-287 (SPEC §8): aviso al cancelar una orden que es parte de un caso; lo usan laboratorio y portal (decisión de David, 2026-10-21).
export const textoCasoCancelacion=n=>`Esta orden es parte de un caso con ${n} ${n===1?'orden':'órdenes'} más. Cancelarla no toca las demás.`;
export const TEXTO_MOTIVO_REPETICION_REQUERIDO='Escriba el motivo de la repetición.';
export function resolverTratoRepeticion({reasonCode,reasonCatalog,settings,settingsRevision}){
 // Sin motivo: MOTIVO_REQUERIDO con el texto fijo (decisión de David, 2026-10-21).
 if(reasonCode==null||String(reasonCode).trim()==='')return {error:{status:422,code:'MOTIVO_REQUERIDO',message:TEXTO_MOTIVO_REPETICION_REQUERIDO}};
 const reason=reasonCatalog.find(r=>r.code===reasonCode&&r.active!==false);
 if(!reason||!['laboratorio','clinica','paciente'].includes(reason.attributes?.causa))return {error:{status:422,code:'MOTIVO_REPETICION_INVALIDO',message:'Seleccione un motivo de repetición configurado.'}};
 const policy=settings?.motivos?.find(r=>r.codigo===reasonCode);
 if(!policy||!settingsRevision)return {error:{status:409,code:'CONFIGURACION_PENDIENTE',message:'Configure el trato de cobro para este motivo de repetición.'}};
 const pctText=policy.pct;const validPct=typeof pctText==='string'&&/^(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,4})?$/.test(pctText)&&BigInt(pctText.split('.')[0])<=100n&&!(pctText.split('.')[0]==='100'&&/[1-9]/.test(pctText.split('.')[1]??''))&&/[1-9]/.test(pctText);
 if(!['cobro_completo','sin_cargo','descuento'].includes(policy.trato)||(policy.trato==='descuento'?!validPct:policy.pct!==null))return {error:{status:409,code:'CONFIGURACION_PENDIENTE',message:'El trato de repetición no está completo.'}};
 return {reason_code:reason.code,reason_label:reason.label,charge_treatment:policy.trato,discount_pct:policy.pct,settings_revision:settingsRevision};
}
// Proposal only: identifiers of existing works and their versions are not reused.
// References to files/elements/proof plans must be validated/copied by their own native domains.
export function proponerRepeticionCaptura({source,selectedWorkIds}){
 const selected=new Set(selectedWorkIds),works=source.works.filter(w=>selected.has(w.work_id));
 if(selected.size!==selectedWorkIds.length||works.length!==selected.size||!works.length)throw new Error('TRABAJO_ORIGINAL_INVALIDO');
 return {customer_id:source.customer_id,header:{patient_reference:source.header.patient_reference,requesting_dentist_id:source.header.requesting_dentist_id,dentition:source.header.dentition,origin_channel:null,origin_reference:null,received_at:null,requested_due_date:null,instructions:source.header.instructions},tooth_states:structuredClone(source.tooth_states),works:works.map(w=>({original_work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:false,requested_due_date:null,lines:structuredClone(w.lines).map(line=>{const {work_id,work_revision,line_key,...rest}=line;return rest;})}))};
}
