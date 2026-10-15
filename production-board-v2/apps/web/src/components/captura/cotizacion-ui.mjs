export function dineroCaptura(value){
 if(value==null)return 'Sin precio';
 if(typeof value!=='string'||! /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(value))return 'Importe no disponible';
 const sign=value.startsWith('-')?'-':'',absolute=sign?value.slice(1):value;
 const [whole,decimal='']=absolute.split('.');return `${sign}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')}.${decimal.padEnd(2,'0')}`;
}
export function accesoComercialCaptura(access){
 const read=access?.canRead===true,open=access?.frozen===false&&access?.closed===false;
 return {read,edit:read&&open&&access.canEdit===true,quote:read&&open&&access.canQuote===true,requote:read&&open&&access.canRequote===true};
}
export function puedeGuardarCotizacionCaptura(access,current){return current?access.requote:access.quote;}
export function cuerpoDescuentoCaptura({contextId,revision,target,mode,value,reasonCode,reason}){
 return {context_id:contextId,expected_revision:revision,work_line_key:target.work_line_key,line_kind:target.line_kind,price_key:target.price_key,
  action:'descuento',pct:mode==='pct'?value:null,amount:mode==='amount'?value:null,reason_code:reasonCode,reason:reason.trim()||null};
}
export function cuerpoAjusteCaptura({contextId,revision,target,value,sign,reason}){
 return {context_id:contextId,expected_revision:revision,work_line_key:target.work_line_key,line_kind:target.line_kind,price_key:target.price_key,
  action:'ajuste',amount:value,sign,reason:reason.trim()};
}
export const objetivosCotizacion=record=>record?.lines?.filter(l=>l.work_line_key&&l.line_kind&&l.price_key).map(l=>({
 work_line_key:l.work_line_key,line_kind:l.line_kind,price_key:l.price_key,label:`${l.display_name??'Concepto'} · ${l.line_kind==='material'?'Material':'Concepto'}${l.price_label?` · ${l.price_label}`:l.price_key==='pontico'?' · Póntico':l.price_key==='pilar_puente'?' · Pilar de puente':''}`}))??[];
