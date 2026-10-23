import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const concept=(category,role,retention=null)=>({category,concept_class:'principal',display_name:'Corona sintética',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'pieza',retention,...(category==='servicios'?{service_group:'digital'}:{}),roles:[{role,admits_normal:true,admits_ausente:false,admits_implante:true}]});
const capture=(role,retention=null,implanted=true)=>({dentition:'adulta',tooth_states:implanted?[{tooth:35,state:'implante'}]:[],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',arch:'inferior',retention,teeth:[{tooth:35,role}],connectors:[]}]}]});
const errors=(value,meta)=>validarCapturaOdontograma(value,new Map([[`${id(1)}/1`,meta]])).errors;

test('CA-070/V-145: una restauración sobre implante pide retención si el concepto no la fija',()=>{
 for(const category of ['implante','fija']){
  const meta=concept(category,'unidad');
  const missing=errors(capture('unidad'),meta);
  assert.ok(missing.some(e=>e.codigo==='CAMPO_OBLIGATORIO'&&e.diente===35&&e.mensaje.includes('retención')),category);
  assert.deepEqual(errors(capture('unidad','atornillada_directa'),meta),[],category);
  assert.deepEqual(errors(capture('unidad'),concept(category,'unidad','atornillada_directa')),[],category);
 }
});

test('CA-070: no exige retención a un anclaje accesorio, una línea de Servicios o un diente natural',()=>{
 assert.deepEqual(errors(capture('anclaje_componente'),concept('implante','anclaje_componente')),[]);
 assert.deepEqual(errors(capture('unidad'),concept('servicios','unidad',null)),[]);
 assert.deepEqual(errors(capture('unidad',null,false),concept('fija','unidad')),[]);
});
