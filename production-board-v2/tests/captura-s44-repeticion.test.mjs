// S44-T2 · CA-203 (etiqueta de la repetición en el desglose) y CA-204 (marcar lo que difiere). Datos SINTÉTICOS.
import test from 'node:test';import assert from 'node:assert/strict';
import {etiquetaRepeticionCaptura,tratoRepeticionCaptura,montoRepeticionLineaCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';
import {propuestaRepeticionOrden,camposDifierenRepeticionOrden} from '../apps/web/src/components/captura/repeticionOrdenFormulario.mjs';
const rep=t=>({original_order_id:'o',original_folio:'V-0004',reason_label:'Ajuste oclusal (ejemplo)',charge_treatment:t,discount_pct:t==='descuento'?'50.00':null});
test('CA-203: «Repetición de #folio · motivo · trato» con los tres tratos de R-203',()=>{
 assert.equal(etiquetaRepeticionCaptura(rep('sin_cargo')),'Repetición de #V-0004 · Ajuste oclusal (ejemplo) · sin cargo');
 assert.equal(etiquetaRepeticionCaptura(rep('cobro_completo')),'Repetición de #V-0004 · Ajuste oclusal (ejemplo) · cobro completo');
 assert.equal(etiquetaRepeticionCaptura(rep('descuento')),'Repetición de #V-0004 · Ajuste oclusal (ejemplo) · descuento de 50 %');
});
test('CA-203: sin repetición, sin motivo o con trato desconocido no hay etiqueta ni se inventa un trato',()=>{
 assert.equal(etiquetaRepeticionCaptura(null),null);assert.equal(etiquetaRepeticionCaptura({...rep('sin_cargo'),reason_label:''}),null);
 assert.equal(etiquetaRepeticionCaptura({...rep('x')}),null);assert.equal(tratoRepeticionCaptura({charge_treatment:'descuento',discount_pct:null}),'descuento');
});
test('CA-203: monto de la línea con signo y nunca un 0 silencioso',()=>{
 assert.equal(montoRepeticionLineaCaptura({repetition_adjustment_amount:'1100.00'}),'−$1,100.00');
 assert.equal(montoRepeticionLineaCaptura({repetition_adjustment_amount:'0.00'}),'$0.00');assert.equal(montoRepeticionLineaCaptura({}),'—');
});
const source={order_id:'o',customer_id:'c',revision:'3',header:{patient_reference:'Ana',requesting_dentist_id:'d',dentition:'adulta',instructions:null},tooth_states:[],sent_items:[],works:[{work_id:'w',catalog_item_id:'i',catalog_item_version:'1',quantity:'1',description:'Trabajo',instructions:null,category:'fija',planned_proofs:[],lines:[]}]};
const metadata={source,context_id:'ctx',can_create:true,eligible_work_ids:['w'],reasons:[]};
test('CA-204: la propuesta sin editar no marca nada; cada campo editado se marca',()=>{
 let n=0;const p=propuestaRepeticionOrden({metadata,selectedWorkIds:['w'],uuid:()=>`k${++n}`});
 assert.equal(camposDifierenRepeticionOrden({metadata,proposal:p}).size,0);
 const key=p.capture.works[0].client_work_key;
 p.capture.header.requesting_dentist_id='d2';p.capture.header.requested_due_date='2026-11-01';p.capture.works[0].description='Otra';
 const k=camposDifierenRepeticionOrden({metadata,proposal:p});
 assert.deepEqual([...k].sort(),['header:requested_due_date','header:requesting_dentist_id',key+':description'].sort());
 assert.equal(camposDifierenRepeticionOrden({metadata,proposal:null}).size,0);
});
