import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const line=()=>({line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',quantity:'1',teeth:[],connectors:[]});
const capture=l=>({dentition:'adulta',tooth_states:[],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[l]}]});
const meta=group=>new Map([[`${id(1)}/1`,{category:'servicios',concept_class:'principal',display_name:'Ajuste de guarda SINTÉTICA',material_mode:'no_aplica',restoration_kind:'no_aplica',charge_unit:'cantidad',roles:[],service_group:group}]]);
const errors=(l,group='trabajo_existente')=>validarCapturaOdontograma(capture(l),meta(group)).errors.map(e=>e.codigo);

test('CA-089: el servicio sobre trabajo existente exige uno de dos orígenes explícitos',()=>{
 assert.deepEqual(errors(line()),['CAMPO_OBLIGATORIO']);
 assert.deepEqual(errors({...line(),target_order_id:id(4),target_work_id:id(5)}),[]);
 assert.deepEqual(errors({...line(),target_description:'Guarda externa SINTÉTICA'}),[]);
 assert.ok(errors({...line(),target_order_id:id(4)}).includes('TRABAJO_OBJETIVO_INVALIDO'));
 assert.ok(errors({...line(),target_order_id:id(4),target_work_id:id(5),target_description:'externa'}).includes('TRABAJO_OBJETIVO_INVALIDO'));
 assert.ok(errors({...line(),target_description:' \n '}).includes('TRABAJO_OBJETIVO_INVALIDO'));
});

test('CA-089: servicio digital y concepto sin clasificación no reciben objetivo de otro trabajo',()=>{
 assert.deepEqual(errors(line(),'digital'),[]);
 assert.ok(errors({...line(),target_description:'Guarda externa'},'digital').includes('TRABAJO_OBJETIVO_INVALIDO'));
 assert.ok(errors(line(),null).includes('CONFIGURACION_PENDIENTE'));
 assert.ok(errors({...line(),target_description:'Guarda externa'},null).includes('CONFIGURACION_PENDIENTE'));
});
