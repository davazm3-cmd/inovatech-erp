const lineKeys=['line_no','line_key','catalog_item_id','catalog_item_version','material_item_id','material_item_version','restoration_kind','arch','quantity','retention','cell_extension','cell_from_pieces','deduced_arch','deduced_extension','deduced_pieces','bilateral_design','declared_extension','major_connector_id'];
const toothKeys=['replacement_material_item_id','replacement_material_item_version','tooth','role','mouth_order','pontic_type','abutment_type','shade_catalog','shade_code','shade_other','tooth_mark','mark_text'];
const select=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]??null]));
const decimal=v=>typeof v==='string'?v.replace(/\.0+$/,'').replace(/(\.[0-9]*?[1-9])0+$/,'$1'):v;
const sortValue=v=>Array.isArray(v)?v.map(sortValue):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sortValue(v[k])])):v;
export const canonical=v=>JSON.stringify(sortValue(v));
export function trabajoComparable(w){
 return {...select(w,['catalog_item_id','catalog_item_version','description','instructions','urgent','requested_due_date','requested_due_time','shade','cervical_finish_code','cervical_finish_other','requires_design','design_note','metal_process','dentist_questions']),details:w.details??{},quantity:decimal(w.quantity),lines:w.lines.map(l=>({...select(l,lineKeys),quantity:decimal(l.quantity??null),clinical_data:l.clinical_data??{},teeth:l.teeth.map(t=>select(t,toothKeys)).sort((a,b)=>a.tooth-b.tooth),connectors:l.connectors.map(c=>select(c,['tooth_a','tooth_b'])).sort((a,b)=>a.tooth_a-b.tooth_a||a.tooth_b-b.tooth_b)})).sort((a,b)=>a.line_no-b.line_no)};
}
export const mismoTrabajo=(old,next)=>canonical(trabajoComparable(old))===canonical(trabajoComparable(next));
export function elementosComparables(items){return items.map(x=>x.kind==='otro'?{kind:'otro',other_text:x.other_text}:{kind:'catalogo',item_code:x.item_code});}
