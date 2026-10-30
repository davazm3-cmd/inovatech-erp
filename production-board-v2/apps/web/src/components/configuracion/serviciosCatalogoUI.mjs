import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

// 216: se conservan al reescribir la versión; las versiones anteriores a la migración no los traen.
const PRUEBAS_216=['no_proofs','charged_proof_code'];
export const FIELDS=['category','display_name','unit','details_schema_version','synthetic','enabled','concept_class','charge_unit','material_mode','restoration_kind','business_days','implant_data_policy','retention','odontogram_symbol','odontogram_color','allowed_arches','double_arch','coverages','clinical_fields','size_axis','cut_points','separates_extension','clasp_includable','suggested_proof_codes'];

export function prepararGrupoServicio(item,group,reason){
 if(!item?.id||!item.revision||item.category!=='servicios')return{error:'Seleccione un concepto de Servicios vigente.'};
 if(!['digital','trabajo_existente'].includes(group))return{error:'Seleccione el grupo del servicio.'};
 if(!['principal','extra'].includes(item.definition?.concept_class))return{error:'Sólo se clasifican conceptos de servicio, no materiales.'};
 const text=reason.trim();if(!text||longitudTexto(text)>500)return{error:'Explique el cambio en 1 a 500 caracteres.'};
 const definition=item.definition;
 if(FIELDS.some(k=>k==='category'?item.category===undefined:definition[k]===undefined)||!Array.isArray(item.roles)||!Array.isArray(item.cells))return{error:'La declaración del concepto está incompleta: complétela antes de clasificarlo.'};
 const concept=Object.fromEntries(FIELDS.map(k=>[k,structuredClone(k==='category'?item.category:definition[k])]));for(const k of PRUEBAS_216)if(definition[k]!==undefined)concept[k]=definition[k];
 concept.service_group=group;concept.roles=structuredClone(item.roles);concept.cells=structuredClone(item.cells);
 return{path:'/captura/catalogo',body:{item_id:item.id,expected_revision:String(item.revision),reason:text,concept}};
}
