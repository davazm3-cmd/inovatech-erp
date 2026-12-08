// Montos del laboratorio mientras captura (David, 2026-12-08): dos reglas puras, probadas aparte.
// 1) La petición depende solo de lo que entra al cálculo del precio; color, instrucciones, notas, paciente o fechas no recalculan.
// 2) Una respuesta solo se aplica si es de la última petición.
const canonico=v=>Array.isArray(v)?v.map(canonico):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico(v[k])])):v;
export function firmaPrecioMontos(body){
 if(!body)return '';
 return JSON.stringify(canonico({customer_id:body.customer_id??null,dentist:body.header?.requesting_dentist_id??null,dentition:body.header?.dentition??null,tooth_states:body.tooth_states??[],
  works:(body.works??[]).map(w=>({client_work_key:w.client_work_key,selected_type:w.selected_type??null,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,
   details:w.details??null,planned_proofs:w.planned_proofs??[],cancelled_proofs:w.cancelled_proofs??[],lines:w.lines??[]}))}));
}
// Contador de peticiones: cada petición nueva invalida a las anteriores; solo la última puede aplicar su respuesta.
export function crearUltimaPeticion(){let ultima=0;return {nueva:()=>++ultima,invalidar:()=>{ultima++;},vigente:n=>n===ultima};}
