// Montos del laboratorio mientras captura (David, 2026-12-08): dos reglas puras, probadas aparte.
// 1) La petición depende solo de lo que entra al cálculo del precio; color, instrucciones, notas, paciente o fechas no recalculan.
// 2) Una respuesta solo se aplica si es de la última petición.
const canonico=v=>Array.isArray(v)?v.map(canonico):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico(v[k])])):v;
// Campos de cada trabajo que entran al cálculo (y a la firma). Toda falta sobre uno de ellos oculta los montos (erroresPrecioCaptura).
export const CAMPOS_PRECIO_TRABAJO=Object.freeze(['client_work_key','selected_type','catalog_item_id','catalog_item_version','quantity','details','planned_proofs','cancelled_proofs','lines']);
const COMO_LISTA=new Set(['planned_proofs','cancelled_proofs','lines']);
export function firmaPrecioMontos(body){
 if(!body)return '';
 return JSON.stringify(canonico({customer_id:body.customer_id??null,dentist:body.header?.requesting_dentist_id??null,dentition:body.header?.dentition??null,tooth_states:body.tooth_states??[],
  works:(body.works??[]).map(w=>Object.fromEntries(CAMPOS_PRECIO_TRABAJO.map(k=>[k,w[k]??(COMO_LISTA.has(k)?[]:null)])))}));
}
// Contador de peticiones: cada petición nueva invalida a las anteriores; solo la última puede aplicar su respuesta.
export function crearUltimaPeticion(){let ultima=0;return {nueva:()=>++ultima,invalidar:()=>{ultima++;},vigente:n=>n===ultima};}
