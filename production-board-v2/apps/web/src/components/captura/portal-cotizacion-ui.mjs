// UI fingerprints are equality only, not signatures or economic calculations.
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const firmaVistaPortal=request=>JSON.stringify(canonical(request));
export function contextoMonetarioPortal(context){return ['clinic_admin','independent_dentist'].includes(context?.kind)&&context?.permissions?.includes('orders.economy.read')===true;}
export function solicitudVistaPortal({mode,body,order,contextId}){
 if(mode==='nuevo')return{path:'/captura/ordenes/cotizacion-previa',body:structuredClone(body)};
 if(mode==='envio')return{path:`/captura/ordenes/${encodeURIComponent(order.order_id)}/cotizacion-portal/preview`,body:{context_id:contextId,expected_revision:String(order.revision)}};
 if(mode==='conversion')return{path:`/captura/ordenes/${encodeURIComponent(order.order_id)}/presupuesto/conversion-preview`,body:{context_id:contextId,expected_revision:String(order.revision),edit:structuredClone(body)}};
 throw new TypeError('Unknown quote intent');
}
export function aceptacionVistaVigente(view,request,{money=true}={}){
 return Boolean(view?.confirmed===true&&view.signature===firmaVistaPortal(request)&&view.result?.clinical_valid!==false&&(!money||typeof view.result?.quote_reference==='string'&&view.result.quote));
}
export function cuerpoConversionVista({order,contextId,view,request,money}){
 if(!aceptacionVistaVigente(view,request,{money}))throw new Error('Consulta la propuesta actual y confirma antes de convertir.');
 return{context_id:contextId,expected_revision:String(order.revision),quote_revision:order.quote_revision??null,confirmed:true,confirmation_channel:null,confirmed_by:null,edit:structuredClone(view.request.body.edit),quote_reference:money?view.result.quote_reference:null};
}
export const bloqueoVistaPortal=phase=>['consultando','incierto','convirtiendo','recuperar'].includes(phase);
