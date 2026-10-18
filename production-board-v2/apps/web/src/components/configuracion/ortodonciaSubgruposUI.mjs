import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {FIELDS} from './serviciosCatalogoUI.mjs';

export function prepararSubgrupoOrtodoncia(item,subgroup,reason){
 if(!item?.id||!item.revision||item.category!=='ortodoncia')return{error:'Seleccione un aparato de Ortodoncia vigente.'};
 if(!['principal','extra'].includes(item.definition?.concept_class))return{error:'Seleccione un aparato, no un material.'};
 if(!subgroup?.active||!subgroup.code)return{error:'Seleccione un subgrupo activo.'};
 const text=reason.trim();if(!text||longitudTexto(text)>500)return{error:'Explique el cambio en 1 a 500 caracteres.'};
 const definition=item.definition;
 if(FIELDS.some(k=>k==='category'?item.category===undefined:definition[k]===undefined)||!Array.isArray(item.roles)||!Array.isArray(item.cells))return{error:'La declaración del aparato está incompleta: complétela antes de clasificarlo.'};
 const concept=Object.fromEntries(FIELDS.map(k=>[k,structuredClone(k==='category'?item.category:definition[k])]));
 concept.service_group=null;concept.removable_clinical_mode=null;concept.orthodontic_subgroup_code=subgroup.code;
 concept.roles=structuredClone(item.roles);concept.cells=structuredClone(item.cells);
 return{path:'/captura/catalogo',body:{item_id:item.id,expected_revision:String(item.revision),reason:text,concept}};
}
