// Projection of the inputs consumed by builder105 and cantidadesCobro.
// Clinical versions keep their full data; this compares financial identity only.
const scalarKeys=['line_key','catalog_item_id','catalog_item_version','material_item_id','material_item_version','arch','cell_extension','cell_from_pieces'];
const textOrder=(a,b)=>a<b?-1:a>b?1:0;
const integerText=v=>v==null?null:String(v).replace(/\.0+$/,'');
const sorted=v=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
export function contenidoCotizable(w){
 if(!w||!Array.isArray(w.lines)||!w.lines.length)return null;
 return {catalog_item_id:w.catalog_item_id,catalog_item_version:String(w.catalog_item_version),urgent:w.urgent,
  lines:w.lines.map(l=>({...Object.fromEntries(scalarKeys.map(k=>[k,l[k]??null])),catalog_item_version:String(l.catalog_item_version),material_item_version:l.material_item_version==null?null:String(l.material_item_version),quantity:integerText(l.quantity),teeth:(l.teeth??[]).map(t=>({tooth:t.tooth,role:t.role??null})).sort((a,b)=>a.tooth-b.tooth||textOrder(a.role??'',b.role??''))})).sort((a,b)=>textOrder(a.line_key,b.line_key))};
}
export function mismoContenidoCotizable(a,b){const left=contenidoCotizable(a),right=contenidoCotizable(b);return left!==null&&right!==null&&JSON.stringify(sorted(left))===JSON.stringify(sorted(right));}
