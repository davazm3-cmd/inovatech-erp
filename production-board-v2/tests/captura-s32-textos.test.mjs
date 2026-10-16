import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
// S32-T1: textos literales de la SPEC (V-104, V-111, V-112, V-113, V-128, V-130, V-132, V-141).
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const rol=(role,n,e=false)=>({role,admits_normal:true,admits_ausente:e,admits_implante:true});
const concept=(extra={})=>({display_name:'Corona X',category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'pieza',roles:[rol('unidad'),rol('pontico',0,true),rol('pilar_puente')],...extra});
const line=(extra={})=>({line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[],...extra});
const capture=(extra={},l=line())=>({dentition:'adulta',tooth_states:[],works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[l]}],...extra});
const validate=(c,meta=concept())=>validarCapturaOdontograma(c,new Map([[`${uid(1)}/1`,meta],[`${uid(9)}/1`,{display_name:'Zirconia',category:'fija',concept_class:'material'}]]));
const unico=(r,codigo)=>{const e=r.errors.filter(x=>x.codigo===codigo);assert.equal(e.length,1,JSON.stringify(r));return e[0].mensaje;};

test('V-104: diente ausente como unidad',()=>{
 const c=capture({tooth_states:[{tooth:11,state:'ausente'}]});
 assert.equal(unico(validate(c),'ESTADO_PAPEL_IMPOSIBLE'),'El diente 11 está ausente: no puede ser una unidad en «Corona X». Cambie el estado del diente o el concepto.');
});
test('V-111: dos piezas definitivas en el mismo diente',()=>{
 const c=capture();c.works[0].lines.push(line({line_no:2,line_key:uid(4),catalog_item_id:uid(5)}));
 const m=new Map([[`${uid(1)}/1`,concept()],[`${uid(5)}/1`,concept({display_name:'Corona Y',concept_class:'extra'})]]);
 assert.equal(unico(validarCapturaOdontograma(c,m),'PIEZA_DUPLICADA'),'El diente 11 ya tiene una pieza definitiva en «Corona X». Un diente no lleva dos piezas definitivas ni dos provisionales.');
});
test('V-112: faltan datos del implante que el concepto pide',()=>{
 const c=capture({tooth_states:[{tooth:11,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:'S1',implant_connection_catalog:null,implant_connection_code:null}]});
 const r=validate(c,concept({implant_data_policy:'obligatorio',retention:'cementada'}));
 const w=r.warnings.find(x=>x.codigo==='DATO_REQUERIDO');
 assert.equal(w.mensaje,'Falta la conexión del implante en el diente 11; «Corona X» lo pide.');assert.equal(w.blocks_acceptance,true);
});
test('V-113: valor fuera del catálogo de implantes',()=>{
 const c=capture({tooth_states:[{tooth:11,state:'implante',implant_system_catalog:'otro_catalogo',implant_system_code:'ZZ9',implant_connection_catalog:null,implant_connection_code:null}]});
 assert.equal(unico(validate(c,concept({retention:'cementada'})),'IMPLANTE_INVALIDO'),'ZZ9 no está en el catálogo de implantes del laboratorio. Elija uno de la lista.');
});
test('V-128: tipo de póntico en un diente que no es póntico',()=>{
 const c=capture();c.works[0].lines[0].teeth[0].pontic_type='anatomico';
 assert.equal(unico(validate(c),'ATRIBUTO_NO_APLICA'),'El tipo de póntico solo se indica en un póntico; el 11 es una unidad.');
});
test('V-130: conector entre las dos arcadas',()=>{
 const c=capture({},line({arch:null,teeth:[{tooth:11,role:'unidad',mouth_order:1},{tooth:41,role:'unidad',mouth_order:2}],connectors:[{tooth_a:11,tooth_b:41}]}));
 assert.equal(unico(validate(c),'CONECTOR_INVALIDO'),'Un conector une dos dientes de la misma arcada.');
});
test('V-132: tono que no es de la guía',()=>{
 const c=capture();Object.assign(c.works[0].lines[0].teeth[0],{shade_catalog:'otra_guia',shade_code:'A1'});
 assert.equal(unico(validate(c),'COLOR_INVALIDO'),'Elija un tono de la guía otra_guia.');
});
test('V-141: concepto que pide material, sin material',()=>{
 const c=capture();
 assert.equal(unico(validate(c,concept({material_mode:'pide_material'})),'MATERIAL_REQUERIDO'),'Falta el material de «Corona X» en el diente 11.');
});
