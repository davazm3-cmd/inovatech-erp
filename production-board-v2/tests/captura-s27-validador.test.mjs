import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
// S27-T1: V-173, V-177, V-178, V-182 y V-183 con código y texto literales de la SPEC.
const U='00000000-0000-4000-8000-000000000001',K='00000000-0000-4000-8000-000000000002',K2='00000000-0000-4000-8000-000000000003';
const guarda=(x={})=>({category:'guardas',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'arcada',display_name:'Férula fresada',allowed_arches:['superior','inferior'],double_arch:false,coverages:[],...x});
const servicio=(x={})=>({category:'servicios',service_group:'digital',concept_class:'principal',material_mode:'no_aplica',restoration_kind:'no_aplica',display_name:'Modelo impreso',allowed_arches:[],double_arch:false,coverages:[],roles:[],...x});
const extra=(x={})=>guarda({concept_class:'extra',charge_unit:'pieza',display_name:'Gancho de guarda',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],...x});
const linea=(n,key,o={})=>({line_no:n,line_key:key,catalog_item_id:n===1?'c':'e',catalog_item_version:1,arch:null,teeth:[],connectors:[],...o});
const errores=(principal,l1,extras=[])=>{
 const catalogo=new Map([['c/1',principal],...(extras.length?[['e/1',extras[0].meta]]:[])]);
 return validarCapturaOdontograma({dentition:'adulta',tooth_states:[],works:[{id:U,catalog_item_id:'c',catalog_item_version:1,lines:[l1,...extras.map(e=>e.linea)]}]},catalogo).errors;
};
const de=(e,codigo)=>e.find(x=>x.codigo===codigo);

test('V-173: diente de la otra arcada en la guarda, código y texto literales',()=>{
 const e=errores(guarda(),linea(1,K,{arch:'superior',teeth:[{tooth:36}]}));
 assert.equal(de(e,'DIENTE_DE_OTRA_ARCADA')?.mensaje,'El diente 36 es inferior y esta guarda es superior. Quítelo o páselo a una guarda de esa arcada.');
 assert.equal(de(e,'DIENTE_FUERA_DE_ARCADA'),undefined);
 const i=errores(guarda(),linea(1,K,{arch:'inferior',teeth:[{tooth:16}]}));
 assert.equal(de(i,'DIENTE_DE_OTRA_ARCADA')?.mensaje,'El diente 16 es superior y esta guarda es inferior. Quítelo o páselo a una guarda de esa arcada.');
 assert.equal(errores(guarda(),linea(1,K,{arch:'superior',teeth:[{tooth:16}]})).some(x=>x.codigo==='DIENTE_DE_OTRA_ARCADA'),false);
});
test('V-177: varias coberturas sin elegir piden la cobertura; una elegida, o una sola admitida, no',()=>{
 const m=guarda({coverages:['completa','parcial_anterior','parcial_posterior']});
 const e=de(errores(m,linea(1,K,{arch:'superior'})),'CAMPO_OBLIGATORIO');
 assert.equal(e?.mensaje,'Elija la cobertura de la guarda: completa, parcial anterior, parcial posterior.');
 assert.equal(errores(m,linea(1,K,{arch:'superior',coverage:'completa'})).length,0);
 assert.equal(errores(guarda({coverages:['completa']}),linea(1,K,{arch:'superior'})).length,0);
});
test('V-178: extra por pieza con un diente que no es de la guarda es EXTRA_FUERA_DE_LINEA',()=>{
 const e=errores(guarda(),linea(1,K,{arch:'superior'}),[{meta:extra(),linea:linea(2,K2,{arch:'superior',teeth:[{tooth:37,role:'unidad'}]})}]);
 assert.equal(de(e,'EXTRA_FUERA_DE_LINEA')?.mensaje,'El extra «Gancho de guarda» va en dientes de esta guarda; el 37 no está en ella.');
 assert.equal(de(e,'DIENTE_DE_OTRA_ARCADA'),undefined);
 const ok=errores(guarda(),linea(1,K,{arch:'superior'}),[{meta:extra(),linea:linea(2,K2,{arch:'superior',teeth:[{tooth:17,role:'unidad'}]})}]);
 assert.equal(de(ok,'EXTRA_FUERA_DE_LINEA'),undefined);
});
test('V-182: servicio por arcada sin arcada elegida',()=>{
 const m=servicio({charge_unit:'arcada'});
 assert.equal(de(errores(m,linea(1,K)),'ARCADA_REQUERIDA')?.mensaje,'Elija las arcadas de «Modelo impreso»: se cobra por arcada.');
 assert.equal(errores(m,linea(1,K,{arch:'ambas'})).length,0);
});
test('V-183: servicio por pieza sin dientes',()=>{
 const m=servicio({charge_unit:'pieza',display_name:'Diseño digital',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]});
 assert.equal(de(errores(m,linea(1,K)),'TRABAJO_SIN_DIENTES')?.mensaje,'Marque los dientes de «Diseño digital»: se cobra por pieza.');
 assert.equal(de(errores(m,linea(1,K,{teeth:[{tooth:11,role:'unidad'}]})),'TRABAJO_SIN_DIENTES'),undefined);
});
