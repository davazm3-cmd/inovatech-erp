import{TIPOS_CAPTURA}from'./captura-catalogo.mjs';
// Semantic clinical behavior, not a fixed list of laboratory subtypes: the concept remains type+base variant.
export const MODOS_CLINICOS_REMOVIBLE=Object.freeze(['parcial','total','sobredentadura']);
export function validarPrincipalDeclarado(works,catalogo=null){
 const errors=[];for(const[i,w]of works.entries()){
  if(w.selected_type==='ortodoncia'&&Array.isArray(w.lines)&&w.lines.length===0){errors.push({codigo:'TRABAJO_VACIO',mensaje:`El trabajo ${i+1} de ortodoncia necesita al menos un aparato.`,trabajo:i+1});continue;}
  if(!w.catalog_item_id||!w.catalog_item_version||!w.lines?.some(l=>l.line_no===1&&l.catalog_item_id&&l.catalog_item_version)){errors.push({codigo:'CAMPO_OBLIGATORIO',mensaje:'Elija el tipo de prótesis y su variante.',trabajo:i+1});continue;}
  if(w.selected_type!=null&&!TIPOS_CAPTURA.includes(w.selected_type))errors.push({codigo:'DATOS_INVALIDOS',mensaje:'Seleccione un tipo de trabajo válido.',trabajo:i+1});
  const main=catalogo?.get(`${w.catalog_item_id}/${w.catalog_item_version}`);
  if(main&&w.selected_type!=null&&main.category!==w.selected_type)errors.push({codigo:'CONCEPTO_DE_OTRO_TIPO',mensaje:`El concepto seleccionado no pertenece al tipo del trabajo ${i+1}.`,trabajo:i+1});
 }return errors;
}
export function avisosDeclaracionesRemovible(captura,catalogo){
 const states=new Map(captura.tooth_states.map(s=>[s.tooth,s.state])),warnings=[];
 for(const[i,w]of captura.works.entries())for(const line of w.lines){
  const meta=catalogo.get(`${line.catalog_item_id}/${line.catalog_item_version}`);if(meta?.category!=='removible')continue;
  const at={trabajo:i+1,linea:line.line_no};
  if(line.arch&&line.deduced_arch&&line.arch!==line.deduced_arch)warnings.push({id:'ARCADA_DECLARADA_DISTINTA',mensaje:`La arcada elegida ${line.arch} no coincide con la deducida ${line.deduced_arch}. Revise sin cambiar los datos automáticamente.`,...at});
  if(line.declared_extension&&line.deduced_extension&&line.declared_extension!==line.deduced_extension)warnings.push({id:'EXTENSION_DECLARADA_DISTINTA',mensaje:`La extensión declarada ${line.declared_extension} no coincide con la deducida ${line.deduced_extension}. Se cotiza la celda deducida; revise el diseño.`,...at});
  if(meta.removable_clinical_mode==='total'){
   const marked=line.teeth.filter(t=>t.role==='pilar_removible'||t.role==='diente_repuesto'||((states.get(t.tooth)??'normal')==='normal'&&t.tooth_mark!=='se_extraera'));
   if(marked.length)warnings.push({id:'V-157',mensaje:`Una prótesis total no lleva ganchos ni dientes remanentes, y esta tiene ${marked.map(t=>t.role==='pilar_removible'?`gancho en ${t.tooth}`:`diente marcado ${t.tooth}`).join(', ')}. Revise el tipo.`,...at});
  }
 }return warnings;
}
