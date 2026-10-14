import test from'node:test';import assert from'node:assert/strict';import{motivosClinicosCaptura as motives,tipoDeclaradoCaptura}from'../apps/web/src/components/captura/declaracionesCapturaUI.mjs';
const form=(tooth,state)=>({tooth_states:state?[{tooth:11,state}]:[],works:[{id:'trabajo',category:'removible',lines:[{line_key:'linea',teeth:[{tooth:11,...tooth}]}]}]});
test('marca sin razón no inventa motivo',()=>assert.deepEqual(motives(form({role:'pontico',tooth_mark:'otro',mark_text:' '})),[]));
test('motivos cerrados apuntan exactamenteworklineatooth ytextoíntegro',()=>{for(const[role,state,aviso]of[['pontico',null,'V-107'],['diente_repuesto',null,'V-108'],['pontico','implante','V-109']])assert.deepEqual(motives(form({role,mark_text:'  Motivo clínico  '},state)),[{aviso,objetivo:{work_key:'trabajo',line_key:'linea',tooth:11},motivo:'Motivo clínico'}]);});
test('motivo retirado con anomalía corregida no se envía stale',()=>assert.deepEqual(motives(form({role:'pontico',mark_text:'Histórico'},'ausente')),[]));
test('tipo declarado no se infiere del concepto principal',()=>assert.equal(tipoDeclaradoCaptura({category:'guardas',catalog_item_id:'concepto'}),'guardas'));
