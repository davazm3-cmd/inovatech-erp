import{TIPOS_CAPTURA}from'./captura-catalogo.mjs';
// Semantic clinical behavior, not a fixed list of laboratory subtypes: the concept remains type+base variant.
// R-60/R-61: nombres de tipo tal como los muestra la SPEC (misma tabla que TIPOS_EDITOR de la pantalla).
export const NOMBRES_TIPO_CAPTURA=Object.freeze({fija:'Fija',implante:'Implantes',removible:'Removible',guardas:'Guarda',ortodoncia:'Ortodoncia',servicios:'Servicios'});
export const nombreTipoCaptura=tipo=>NOMBRES_TIPO_CAPTURA[tipo]??String(tipo);
// V-073.
export const mensajeConceptoDeOtroTipo=(concepto,tipoConcepto,tipoTrabajo)=>`${concepto} es de ${nombreTipoCaptura(tipoConcepto)} y este trabajo es de ${nombreTipoCaptura(tipoTrabajo)}. Búsquelo en su tipo o cambie el tipo del trabajo.`;
// V-185 (R-87): ortodoncia sin aparatos es el caso específico de V-078 y la sustituye para ese tipo. [L] para el laboratorio, [C] para la clínica.
export const mensajeOrtodonciaSinAparatos=(esLaboratorio=true)=>esLaboratorio?'Aún no hay aparatos de ortodoncia en el catálogo. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.':'Por ahora el laboratorio no recibe pedidos de ortodoncia.';
// V-078: [L] para el laboratorio, [C] para la clínica. Ortodoncia usa V-185 (más específico).
export const mensajeTipoSinConceptos=(tipo,esLaboratorio=true)=>tipo==='ortodoncia'?mensajeOrtodonciaSinAparatos(esLaboratorio):esLaboratorio?`El laboratorio no tiene conceptos activos de ${nombreTipoCaptura(tipo)}. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.`:`Por ahora el laboratorio no recibe pedidos de ${nombreTipoCaptura(tipo)}.`;
// R-61 / R-49: lo que descartaría cambiar el tipo de un trabajo con datos, por categoría. Solo cuenta lo que el trabajo trae; no inventa categorías vacías.
export function resumenDescarteTipo(work){
 const lines=Array.isArray(work?.lines)?work.lines:[],teeth=lines.flatMap(l=>Array.isArray(l?.teeth)?l.teeth:[]),roles=new Set(teeth.map(t=>t?.role).filter(Boolean));
 const extras=lines.filter(l=>Number(l?.line_no)>1).length,pruebas=Array.isArray(work?.planned_proofs)?work.planned_proofs.length:0,descuentos=Array.isArray(work?.deductions)?work.deductions.length:0;
 return [work?.catalog_item_id?'el concepto principal':null,teeth.length?`${teeth.length} diente(s)`:null,roles.size?`${roles.size} papel(es) de diente`:null,extras?`${extras} extra(s)`:null,descuentos?`${descuentos} descuento(s)`:null,pruebas?`${pruebas} prueba(s) planificada(s)`:null].filter(Boolean);
}
export const mensajeConfirmarCambioTipo=(descartes,tipoNuevo)=>`Cambiar el tipo a ${nombreTipoCaptura(tipoNuevo)} quitará de este trabajo: ${descartes.join(', ')}. Lo común de la orden no se toca y podrá deshacerlo antes de guardar. ¿Continuar?`;
export const mensajeTipoNoCambiaDespuesDeEnviar='Después de enviar, el tipo de un trabajo no cambia. Retire el trabajo con motivo y agregue otro del tipo que necesita.';
export const MODOS_CLINICOS_REMOVIBLE=Object.freeze(['parcial','total','sobredentadura']);
// V-151 (R-71): con «Ambas» cada prótesis pide su tipo y variante; la arcada sale de su línea o, si aún no tiene, es la
// contraria a la de la otra prótesis de la orden.
const ARCADA_CONTRARIA={superior:'inferior',inferior:'superior'};
function mensajeFaltaProtesis(work,works){
 const propia=work.lines?.find(l=>l.line_no===1)?.arch,otras=new Set(works.filter(x=>x!==work&&x.selected_type==='removible').map(x=>x.lines?.find(l=>l.line_no===1)?.arch).filter(Boolean));
 const arco=propia??(otras.size===1?ARCADA_CONTRARIA[[...otras][0]]:null);
 return arco?`Falta el tipo o la variante de la prótesis ${arco}.`:'Elija el tipo de prótesis y su variante.';
}
export function validarPrincipalDeclarado(works,catalogo=null){
 const errors=[];for(const[i,w]of works.entries()){
  if(w.selected_type==='ortodoncia'&&Array.isArray(w.lines)&&w.lines.length===0){errors.push({codigo:'TRABAJO_VACIO',mensaje:`El trabajo ${i+1} de ortodoncia necesita al menos un aparato.`,trabajo:i+1});continue;}
  if(!w.catalog_item_id||!w.catalog_item_version||!w.lines?.some(l=>l.line_no===1&&l.catalog_item_id&&l.catalog_item_version)){errors.push({codigo:'CAMPO_OBLIGATORIO',mensaje:w.selected_type==='removible'?mensajeFaltaProtesis(w,works):'Elija el tipo de prótesis y su variante.',trabajo:i+1});continue;}
  if(w.selected_type!=null&&!TIPOS_CAPTURA.includes(w.selected_type))errors.push({codigo:'DATOS_INVALIDOS',mensaje:'Seleccione un tipo de trabajo válido.',trabajo:i+1});
  const main=catalogo?.get(`${w.catalog_item_id}/${w.catalog_item_version}`);
  if(main&&w.selected_type!=null&&main.category!==w.selected_type)errors.push({codigo:'CONCEPTO_DE_OTRO_TIPO',mensaje:mensajeConceptoDeOtroTipo(main.display_name||'El concepto seleccionado',main.category,w.selected_type),trabajo:i+1});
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
