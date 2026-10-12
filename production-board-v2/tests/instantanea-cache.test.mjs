import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluarInstantaneasCache as evaluate} from '../apps/api/src/dominio/instantanea-cache.js';
const call=(actual,anterior,m='9',previous=m)=>evaluate({actual,anterior,ultimaActual:m,ultimaAnterior:previous});
const yes={incluye:true,necesitaConsulta:false},no={incluye:false,necesitaConsulta:false},sql={incluye:true,necesitaConsulta:true},fallback={incluye:null,necesitaConsulta:true};

test('instantánea del ejemplo oficial PG: 10:20:10,14,15 conserva transacciones activas',()=>{
 assert.deepEqual(call('10:20:10,14,15','10:20:10,14,15','19'),yes);
 assert.deepEqual(call('10:20:10,15','10:20:10,14,15','19'),sql,'14 dejó de estar activo: se necesita comprobar su marca');
 assert.deepEqual(call('10:20:10,14,15','10:20:10,15','19'),no,'el lector con 14 activo no recibe una versión que ya incluía 14');
});
test('avance de transacciones ajenas al horizonte evita SQL, aunque cambie xmax',()=>{
 assert.deepEqual(call('30:35:30,32','10:20:10,14,15','9'),yes);
 assert.deepEqual(call('10:25:10,14,15,21','10:20:10,14,15','19'),yes);
 assert.deepEqual(call('10:25:10,21','10:20:10,14,15','19'),sql);
});
test('commit o aborto de un xid antiguo pide SQL incluso con xmax igual',()=>{
 assert.deepEqual(call('10:20:10,15','10:20:10,14,15','19'),sql);
 assert.deepEqual(call('16:20:','10:20:10,14,15','19'),sql);
 assert.deepEqual(call('10:20:10,14,15','10:20:10,14,15','19'),yes);
});
test('lector antiguo con horizonte incompleto no reutiliza datos futuros',()=>{
 assert.deepEqual(call('10:20:10,14,15','16:20:','19'),no);
 assert.deepEqual(call('10:19:10,14,15','16:20:','19'),no);
});
test('horizonte NULL conserva inclusión conservadora sin inventar marcas',()=>{
 assert.deepEqual(call('20:20:','10:20:10,14,15',null),yes);
 assert.deepEqual(call('10:20:10,14,15','20:20:',null),no);
 assert.deepEqual(call('10:19:10','10:20:10',null),no);
 assert.deepEqual(evaluate({actual:'20:20:',anterior:'20:20:',ultimaActual:undefined,ultimaAnterior:undefined}),fallback);
});
test('xid8 conserva todos los bits por encima de 2^53 y entre épocas de xid32',()=>{
 assert.deepEqual(call('9007199254740994:9007199254740998:9007199254740994','9007199254740994:9007199254740998:9007199254740994,9007199254740995','9007199254740997'),sql);
 assert.deepEqual(call('9007199254740994:9007199254740998:9007199254740994,9007199254740995','9007199254740994:9007199254740998:9007199254740994','9007199254740997'),no);
 assert.deepEqual(call('4294967297:4294967300:4294967297','4294967297:4294967300:4294967297','4294967299'),yes);
 assert.deepEqual(call('18446744073709551614:18446744073709551615:18446744073709551614','18446744073709551614:18446744073709551615:18446744073709551614','18446744073709551613'),yes);
});
test('listas de treinta transacciones distinguen finalización antes y después del horizonte',()=>{
 const active=Array.from({length:30},(_,i)=>String(100+i)),entry=`100:150:${active.join(',')}`;
 assert.deepEqual(call(entry,entry,'149'),yes);
 assert.deepEqual(call(`100:150:${active.filter(x=>x!=='125').join(',')}`,entry,'149'),sql);
 assert.deepEqual(call(`100:150:${active.filter(x=>x!=='125').join(',')}`,entry,'99'),yes);
});
test('formato no canónico, overflow, duplicados, listas no ordenadas y límites inválidos usan SQL',()=>{
 for(const value of [null,undefined,123,'','10:20','20:10:','10:20:9','10:20:20','10:20:14,14','10:20:15,14',
  '010:20:','10:20:14,','10:20:+14','10:20:1e1','10:20: 14','10:20:14.0','18446744073709551616:18446744073709551616:',`10:20:${'1'.repeat(65536)}`]){
  assert.deepEqual(call(value,'20:20:'),fallback,String(value).slice(0,80));
  assert.deepEqual(call('20:20:',value),fallback,String(value).slice(0,80));
 }
});
test('horizonte distinto, incoherente o no canónico nunca autoriza saltar SQL',()=>{
 for(const [current,entry] of [['10','9'],['9',null],[null,'9'],['-1','-1'],[9,9],['09','09'],['18446744073709551616','18446744073709551616']])assert.deepEqual(call('10:20:10','10:20:10',current,entry),fallback);
 assert.deepEqual(call('20:20:','10:20:10','20'),fallback);
 assert.deepEqual(call('20:20:','10:20:10','10'),fallback,'el máximo declarado no puede estar activo en la evaluación anterior');
});
