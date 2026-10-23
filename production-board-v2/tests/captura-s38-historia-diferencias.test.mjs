import test from 'node:test';import assert from 'node:assert/strict';
import {diferenciasHistoriaCaptura} from '../apps/api/src/dominio/captura-historia.js';
// S38-T2 · CA-215: antes y después por versión (R-215), datos SINTÉTICOS.
const w=(id,over={})=>({work_id:id,description:'Corona SINTÉTICA',quantity:'1',instructions:null,urgent:false,urgent_marked_by:null,requested_due_date:null,lines:[],...over});
const v=(header,works=[],extra={})=>({header:{patient_reference:'Paciente SINTÉTICO',dentition:'adulta',instructions:null,...header},works,sent_items:[],tooth_states:[],...extra});
test('CA215: sin versión anterior o posterior no hay diferencias',()=>{
 assert.deepEqual(diferenciasHistoriaCaptura(null,v({})),[]);assert.deepEqual(diferenciasHistoriaCaptura(v({}),undefined),[]);});
test('CA215: versiones iguales no producen diferencias',()=>{assert.deepEqual(diferenciasHistoriaCaptura(v({},[w('a')]),v({},[w('a')])),[]);});
test('CA215: cabecera y trabajo traen etiqueta, antes y después',()=>{
 const d=diferenciasHistoriaCaptura(v({instructions:'Uno'},[w('a'),w('b')]),v({instructions:'Dos'},[w('a'),w('b',{description:'Corona corregida'})]));
 assert.deepEqual(d.find(x=>x.field==='Instrucciones'),{scope:'Orden',field:'Instrucciones',before:'Uno',after:'Dos'});
 assert.deepEqual(d.find(x=>x.scope==='Trabajo b'),{scope:'Trabajo b',field:'Descripción',before:'Corona SINTÉTICA',after:'Corona corregida'});
 assert.equal(d.some(x=>x.scope==='Trabajo a'),false);assert.equal(d.length,2);});
test('CA215: un trabajo agregado o retirado se muestra como vigencia, con null en el lado ausente',()=>{
 const d=diferenciasHistoriaCaptura(v({},[w('a')]),v({},[w('a'),w('c')]));
 assert.equal(d.length,1);assert.equal(d[0].field,'Vigencia');assert.equal(d[0].before,null);assert.equal(d[0].after.work_id,'c');
 const r=diferenciasHistoriaCaptura(v({},[w('a'),w('c')]),v({},[w('a')]));assert.equal(r[0].after,null);});
test('CA215: sin datos de importes en las diferencias (campos fijos de contenido clínico)',()=>{
 const d=diferenciasHistoriaCaptura(v({},[w('a',{unit_price:'10'})]),v({},[w('a',{unit_price:'99'})]));assert.deepEqual(d,[]);});
