// BAR-11 (laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06): qué falta en una barra para enviarla,
// el pilar por implante en el formulario y su validación. Datos SINTÉTICOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faltantesBarraCaptura,colorCompletoCaptura,implantesTrabajoCaptura} from '../shared/captura-barras.mjs';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
import {fijarPilarCaptura,copiarPrimerImplanteCaptura,fijarDudasCaptura,dtoPasosTrabajoCaptura} from '../apps/web/src/components/captura/capturaSimple.mjs';

const implante=(tooth,extra={})=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:'sis',implant_connection_catalog:'implante_conexiones',implant_connection_code:'con',abutment_height:'2.5',abutment_diameter:'4.8',...extra});
const barra=(extra={})=>({id:'w1',category:'barras',shade:{guide:'g',tone:'a2'},lines:[{teeth:[{tooth:16},{tooth:13}]}],...extra});

test('BAR-11: una barra completa no tiene faltantes; otro tipo de trabajo no se revisa',()=>{
 assert.deepEqual(faltantesBarraCaptura({works:[barra()],tooth_states:[implante(13),implante(16)]}),[]);
 assert.deepEqual(faltantesBarraCaptura({works:[{...barra(),category:'implante',shade:null}],tooth_states:[implante(13,{implant_system_code:null})]}),[]);
});

test('BAR-11: nombra por implante lo que falta y pide el color',()=>{
 const f=faltantesBarraCaptura({works:[{id:'x',category:'fija',lines:[]},barra({shade:{guide:'g',tone:''}})],tooth_states:[implante(16,{implant_connection_code:null,abutment_height:' ',abutment_diameter:null}),implante(13),{tooth:21,state:'ausente'}]});
 assert.deepEqual(f.map(x=>x.mensaje),['Trabajo 2 · implante 16: falta la conexión, la altura del pilar del implante y el diámetro del pilar del implante.','Trabajo 2: elige el color en el colorímetro.']);
 assert.deepEqual(f.map(x=>[x.trabajo,x.diente??null]),[[2,16],[2,null]]);
});

test('BAR-11: color completo e implantes del trabajo en orden de diente',()=>{
 assert.equal(colorCompletoCaptura({other:'  '}),false);assert.equal(colorCompletoCaptura({other:'Bleach'}),true);
 assert.equal(colorCompletoCaptura({guide:'g',tone:'a2'}),true);assert.equal(colorCompletoCaptura(null),false);
 assert.deepEqual(implantesTrabajoCaptura(barra(),[implante(16),implante(13),implante(46)]).map(s=>s.tooth),[13,16]);
});

test('BAR-11: el formulario fija el pilar por implante, copia el primer renglón y manda las dudas recortadas',()=>{
 let f={tooth_states:[implante(13,{abutment_height:null,abutment_diameter:null}),implante(16,{implant_system_code:'otro',abutment_height:null,abutment_diameter:null})],works:[barra()]};
 f=fijarPilarCaptura(f,13,{altura:'3',diametro:'4.1',referencia:'R-1'});
 assert.deepEqual([f.tooth_states[0].abutment_height,f.tooth_states[0].abutment_diameter,f.tooth_states[0].abutment_reference],['3','4.1','R-1']);
 assert.equal(fijarPilarCaptura(f,13,{referencia:''}).tooth_states[0].abutment_reference,null,'vacío se guarda como null');
 assert.equal(fijarPilarCaptura(f,99,{altura:'1'}),f,'un diente sin implante no cambia');
 f=copiarPrimerImplanteCaptura(f,[13,16]);
 assert.deepEqual([f.tooth_states[1].implant_system_code,f.tooth_states[1].abutment_height,f.tooth_states[1].abutment_reference],['sis','3','R-1']);
 f=fijarDudasCaptura(f,'w1','  ¿Multiunit?  ');assert.equal(dtoPasosTrabajoCaptura(f.works[0]).dentist_questions,'¿Multiunit?');
 assert.equal(dtoPasosTrabajoCaptura(fijarDudasCaptura(f,'w1','').works[0]).dentist_questions,null);
});

test('BAR-11: el odontograma rechaza medidas del pilar inválidas y pilar fuera de un implante',()=>{
 const validar=states=>validarCapturaOdontograma({dentition:'adulta',tooth_states:states,works:[]},new Map()).errors.map(e=>e.codigo);
 assert.deepEqual(validar([implante(13)]),[]);
 assert.deepEqual(validar([implante(13,{abutment_height:'0'})]),['PILAR_INVALIDO']);
 assert.deepEqual(validar([implante(13,{abutment_diameter:'4.555'})]),['PILAR_INVALIDO']);
 assert.deepEqual(validar([implante(13,{abutment_reference:'x'.repeat(101)})]),['PILAR_INVALIDO']);
 assert.deepEqual(validar([{tooth:21,state:'ausente',abutment_height:'2'}]),['IMPLANTE_INVALIDO']);
});

import {propuestaRepeticionOrden,cuerpoRepeticionOrden,categoriaRepeticionCaptura} from '../apps/web/src/components/captura/repeticionOrdenFormulario.mjs';
test('BAR-11: la repetición de una barra copia el color y no se envía sin pilar del implante; otro tipo no copia color',()=>{
 const work=(id,category,shade)=>({work_id:id,work_revision:'1',catalog_item_id:'item',catalog_item_version:'1',quantity:'1',description:'Trabajo',instructions:null,category,shade,planned_proofs:[],lines:[{line_no:1,line_key:'old',catalog_item_id:'item',catalog_item_version:'1',teeth:[{tooth:13,role:'anclaje_componente'},{tooth:16,role:'anclaje_componente'}],connectors:[]}]});
 const source={order_id:'o',customer_id:'c',revision:'3',header:{patient_reference:'Ana',requesting_dentist_id:'d',dentition:'adulta',instructions:null},tooth_states:[implante(13),implante(16,{abutment_height:null})],sent_items:[{kind:'otro',other_text:'Modelo'}],
  works:[work('b','barras',{guide:'g',tone:'a2'}),work('f','fija',{guide:'g',tone:'a2'})]};
 const metadata={source,context_id:'ctx',can_create:true,eligible_work_ids:['b','f'],reasons:[{code:'motivo',configured:true}]};
 let n=0;const p=propuestaRepeticionOrden({metadata,selectedWorkIds:['b','f'],uuid:()=>`k${++n}`});
 assert.deepEqual(p.capture.works[0].shade,{guide:'g',tone:'a2'});assert.equal('shade' in p.capture.works[1],false);
 assert.deepEqual(p.capture.works.map(w=>categoriaRepeticionCaptura(metadata,p,w.client_work_key)),['barras','fija']);
 assert.equal(cuerpoRepeticionOrden({metadata,proposal:p,reasonCode:'motivo'}).error,'Trabajo 1 · implante 16: falta la altura del pilar del implante.');
 p.capture.tooth_states=fijarPilarCaptura(p.capture,16,{altura:'2'}).tooth_states;
 assert.equal(cuerpoRepeticionOrden({metadata,proposal:p,reasonCode:'motivo'}).error,undefined);
 p.capture.works[0].shade={other:' '};
 assert.equal(cuerpoRepeticionOrden({metadata,proposal:p,reasonCode:'motivo'}).error,'Trabajo 1: elige el color en el colorímetro.');
});
