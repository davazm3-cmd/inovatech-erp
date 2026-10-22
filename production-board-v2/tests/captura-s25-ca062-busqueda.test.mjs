import test from 'node:test';
import assert from 'node:assert/strict';
import {conceptosEnOtrosTipos,avisosNombreConcepto,nombreRepetido,NOMBRE_TIPO_CAPTURA} from '../shared/captura-busqueda-nombre.mjs';

const lista=[
  {id:'a',category:'servicios',definition:{display_name:'Guía quirúrgica impresa (1 a 2 implantes)',enabled:true}},
  {id:'b',category:'fija',definition:{display_name:'Corona',enabled:true}},
  {id:'c',category:'fija',definition:{display_name:'Corona zirconio',enabled:true}},
  {id:'d',category:'servicios',definition:{display_name:'Guía vieja',enabled:false}},
];
test('CA-062: «guia» escrito en Fija encuentra la guía de Servicios con el texto de la SPEC',()=>{
  const r=conceptosEnOtrosTipos('guia','fija',lista);
  assert.deepEqual(r.map(x=>x.texto),['Guía quirúrgica impresa (1 a 2 implantes) está en Servicios']);
});
test('CA-062: en Servicios «GUIA quirurgica» la encuentra sin acentos ni mayúsculas y no se anuncia a sí misma',()=>{
  assert.deepEqual(conceptosEnOtrosTipos('GUIA quirurgica','fija',lista).length,1);
  assert.deepEqual(conceptosEnOtrosTipos('GUIA quirurgica','servicios',lista),[]);
  assert.deepEqual(conceptosEnOtrosTipos('  ','fija',lista),[]);
});
test('CA-062: nombres de tipo de R-60',()=>{
  assert.deepEqual(Object.values(NOMBRE_TIPO_CAPTURA),['Fija','Implantes','Removible','Guarda','Ortodoncia','Servicios']);
});
test('CA-062 / V-357: «corona » con «Corona» existente es nombre repetido',()=>{
  const r=nombreRepetido('corona ','fija',lista);
  assert.equal(r.length,1);assert.equal(r[0].motivo,'igual');
  assert.equal(r[0].texto,'Ya hay en Fija un concepto con el mismo nombre o uno parecido: «Corona». Revise que no sea el mismo; puede guardar.');
  assert.deepEqual(nombreRepetido('corona','fija',lista,'b'),[]);
  assert.deepEqual(nombreRepetido('corona','removible',lista),[]);
});
// Decisión de David (2026-10-21): parecido = uno contiene al otro, sin acentos ni mayúsculas; sin umbral.
test('CA-062 / V-357: «Corona de zirconia monolítica» con «corona de ZIRCONIA» es parecido; sin contención no avisa',()=>{
  const l=[...lista,{id:'e',category:'fija',definition:{display_name:'corona de ZIRCONIA',enabled:true}}];
  const r=avisosNombreConcepto('Corona de zirconia monolítica','fija',l);
  assert.deepEqual(r.map(x=>[x.id,x.motivo]),[['b','parecido'],['e','parecido']]);
  assert.match(r[1].texto,/«corona de ZIRCONIA»/);
  assert.deepEqual(avisosNombreConcepto('Puente','fija',l),[]);
  assert.deepEqual(avisosNombreConcepto('Corona zirconia','fija',l).map(x=>x.id),['b']);
  assert.deepEqual(avisosNombreConcepto('ZIRCONIO','fija',l).map(x=>x.id),['c']);
  assert.deepEqual(avisosNombreConcepto('corona','fija',l).map(x=>[x.id,x.motivo]),[['b','igual'],['e','parecido'],['c','parecido']]);
  assert.deepEqual(nombreRepetido('corona','fija',l).map(x=>x.id),['b']);
});
