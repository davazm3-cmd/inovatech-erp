import test from 'node:test';
import assert from 'node:assert/strict';
import {erroresElementosCaptura,erroresPlanCaptura,cancelarPasoPlanCaptura} from '../apps/web/src/components/captura/captura-plan-editor.mjs';
import {validarDetallesColoresCaptura} from '../shared/captura-colores-clinicos.mjs';
import {datosClinicosValidos,validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const meta={category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'pieza',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:true}]};
const capture=tooth=>({dentition:'adulta',tooth_states:[],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',arch:'superior',teeth:[{tooth:11,role:'unidad',...tooth}],connectors:[]}]}]});
const odontogramErrors=tooth=>validarCapturaOdontograma(capture(tooth),new Map([[`${id(1)}/1`,meta]])).errors.map(e=>e.codigo);

test('R-220: elementos y pruebas Otro aceptan 100 emojis y bloquean 101',()=>{
 for(const length of [100,101]){
  const value='😀'.repeat(length);
  const itemErrors=erroresElementosCaptura([{kind:'otro',other_text:value}]);
  const planErrors=erroresPlanCaptura([{kind:'otro',other_text:value}],{admite_otro:true});
  assert.equal(itemErrors.length,length===100?0:1);
  assert.equal(planErrors.length,length===100?0:1);
  if(length===101){assert.match(itemErrors[0],/lleva 101/);assert.match(planErrors[0],/lleva 101/);}
 }
});
test('R-220: motivo de cancelación de prueba acepta 500 emojis y bloquea 501',()=>{
 const items=[{id:id(4),kind:'catalogo',state:'creada'}];
 assert.equal(cancelarPasoPlanCaptura(items,id(4),'😀'.repeat(500)).items[0].cancel_reason,'😀'.repeat(500));
 assert.ok(cancelarPasoPlanCaptura(items,id(4),'😀'.repeat(501)).error);
});
test('R-220: color de trabajo y dato clínico Otro aceptan 100 emojis y bloquean 101',()=>{
 const metadata={clinical_fields:['esquema_oclusal']};
 for(const length of [100,101]){
  const value='😀'.repeat(length),accepted=length===100;
  assert.equal(validarDetallesColoresCaptura({colors:{work:{other:value}}}).length===0,accepted);
  assert.equal(datosClinicosValidos({esquema_oclusal:{catalog_key:'guarda_esquemas',code:'otro',other:value}},metadata),accepted);
 }
});
test('R-220: color Otro dental 100 y motivo dental 500 usan puntos de código',()=>{
 for(const [field,max,code] of [['shade_other',100,'COLOR_INVALIDO'],['mark_text',500,'MARCA_INVALIDA']]){
  assert.equal(odontogramErrors({[field]:'😀'.repeat(max)}).includes(code),false);
  assert.equal(odontogramErrors({[field]:'😀'.repeat(max+1)}).includes(code),true);
 }
});
test('R-220: nota clínica de guarda cuenta 10,000 puntos de código',()=>{
 const metadata={clinical_fields:['espacio_interoclusal']};
 assert.equal(datosClinicosValidos({espacio_interoclusal:'😀'.repeat(10000)},metadata),true);
 assert.equal(datosClinicosValidos({espacio_interoclusal:'😀'.repeat(10001)},metadata),false);
});
