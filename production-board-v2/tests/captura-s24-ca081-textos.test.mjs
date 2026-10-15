import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const U='00000000-0000-4000-8000-000000000001',K='00000000-0000-4000-8000-000000000002';
const concepto=(extra={})=>({category:'guardas',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'arcada',display_name:'Férula fresada',allowed_arches:['superior','inferior'],double_arch:false,coverages:[],...extra});
const errores=(arch,extra)=>{
 const catalogo=new Map([['c/1',concepto(extra)]]);
 const linea={line_no:1,line_key:K,catalog_item_id:'c',catalog_item_version:1,arch,teeth:[],connectors:[]};
 return validarCapturaOdontograma({dentition:'adulta',tooth_states:[],works:[{id:U,catalog_item_id:'c',catalog_item_version:1,lines:[linea]}]},catalogo).errors;
};

test('V-170: sin arcada la guarda pide ARCADA_REQUERIDA',()=>{
 const e=errores(null).find(x=>x.codigo==='ARCADA_REQUERIDA');
 assert.equal(e?.mensaje,'Elija la arcada de la guarda: superior o inferior.');
 assert.equal(errores(null).some(x=>x.codigo==='ARCADA_NO_ADMITIDA'),false);
});
test('V-171: «ambas» en un concepto de una arcada es ARCADA_NO_ADMITIDA con texto literal',()=>{
 const e=errores('ambas',{allowed_arches:['superior']}).find(x=>x.codigo==='ARCADA_NO_ADMITIDA');
 assert.equal(e?.mensaje,'Férula fresada no se hace para la arcada ambas. Admite: superior.');
});
test('R-81: «ambas» en un concepto double_arch no produce error de arcada',()=>{
 const e=errores('ambas',{double_arch:true});
 assert.equal(e.some(x=>['ARCADA_NO_ADMITIDA','ARCADA_REQUERIDA','ARCADA_INVALIDA'].includes(x.codigo)),false,JSON.stringify(e));
});
