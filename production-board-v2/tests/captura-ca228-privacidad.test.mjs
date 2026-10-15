import test from 'node:test';
import assert from 'node:assert/strict';
import {GUIAS_CAPTURA,VERSION_AYUDA_CAPTURA,responderAyudaCaptura} from '../shared/captura-ayuda.mjs';

const marker='PACIENTE-CA228-SINTETICO-PRIVADO';
const sensitive=Object.freeze({patient:marker,price:'987654.32',note:'NOTA-CA228-SINTETICA-PRIVADA'});

test('CA-228: la respuesta es idéntica entre audiencias y solo cita el catálogo publicado',()=>{
 const prompt=`guardar borrador ${marker}`;
 const expected=responderAyudaCaptura(prompt);
 assert.ok(expected.items.length>0);
 for(const role of ['lab_admin','lab_staff','clinic_admin','clinic_staff','clinic_dentist','independent_dentist']){
  const result=responderAyudaCaptura(prompt,{version:VERSION_AYUDA_CAPTURA,available:true,role,order:sensitive,patient:sensitive.patient,price:sensitive.price,notes:[sensitive.note]});
  assert.deepEqual(result,expected,role);
  assert.deepEqual(Object.keys(result).sort(),['items','message','version']);
  for(const item of result.items)assert.ok(GUIAS_CAPTURA.includes(item),'extracto del catálogo cargado por el código');
  assert.doesNotMatch(JSON.stringify(result),/PACIENTE-CA228|987654\.32|NOTA-CA228/);
 }
});

test('CA-228: la función no lee propiedades privadas aunque se le pasen por error',()=>{
 const context={version:VERSION_AYUDA_CAPTURA,available:true};
 for(const key of ['order','patient','price','notes','role','guides'])Object.defineProperty(context,key,{get(){throw Error(`Acceso privado: ${key}`);}});
 const result=responderAyudaCaptura('guardar',context);
 assert.ok(result.items.length>0);
 assert.ok(result.items.every(item=>GUIAS_CAPTURA.includes(item)));
});

test('CA-228: preguntas sensibles no reflejan datos; versión ajena e indisponibilidad no entregan guías',()=>{
 for(const prompt of [`¿Cuánto cuesta mi orden ${marker}?`,`¿Cómo se llama el paciente ${marker}?`,`¿Qué dicen mis notas internas ${marker}?`]){
  const result=responderAyudaCaptura(prompt,{order:sensitive});
  assert.deepEqual(result.items,[]);
  assert.doesNotMatch(JSON.stringify(result),/PACIENTE-CA228|987654\.32|NOTA-CA228/);
 }
 for(const options of [{version:'captura-v0'},{available:false}]){
  const result=responderAyudaCaptura('guardar',{...options,order:sensitive});
  assert.deepEqual(result.items,[]);
  assert.equal(result.version,VERSION_AYUDA_CAPTURA);
  assert.doesNotMatch(JSON.stringify(result),/PACIENTE-CA228|987654\.32|NOTA-CA228/);
 }
});
