import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const U='00000000-0000-4000-8000-000000000001',K='00000000-0000-4000-8000-000000000002';
const concepto=(extra={})=>({category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'arcada',display_name:'Férula fresada',...extra});
const errores=(arch,extra)=>{
 const catalogo=new Map([['c/1',concepto(extra)]]);
 const linea={line_no:1,line_key:K,catalog_item_id:'c',catalog_item_version:1,arch,teeth:[],connectors:[]};
 return validarCapturaOdontograma({dentition:'adulta',tooth_states:[],works:[{id:U,catalog_item_id:'c',catalog_item_version:1,lines:[linea]}]},catalogo).errors;
};

test('R-81: «ambas» en un concepto por arcada no produce error de arcada',()=>{
 const e=errores('ambas',{});
 assert.equal(e.some(x=>['ARCADA_NO_ADMITIDA','ARCADA_REQUERIDA','ARCADA_INVALIDA'].includes(x.codigo)),false,JSON.stringify(e));
});
