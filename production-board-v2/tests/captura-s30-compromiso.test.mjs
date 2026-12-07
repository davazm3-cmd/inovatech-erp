import{test}from'node:test';import assert from'node:assert/strict';
import{validarCompromisoCaptura,validarCalendarioCaptura}from'../shared/captura-fechas.mjs';
// S30-T1: CA-123, CA-127 y CA-236 (compromiso). Textos literales de la SPEC (V-054 a V-062, V-325 a V-327, V-034).
const base=()=>({hoy:'2026-09-10',received_date:'2026-09-19',propuesta:'2026-09-29',nueva:'2026-09-29',motivos:['peticion_clinica','otro'],contexto:{n:2,dias:7,concepto:'Corona SINTÉTICA'}});
const rechaza=(i,code,message,status=422)=>assert.throws(()=>validarCompromisoCaptura(i),e=>{assert.equal(e.code,code);assert.equal(e.message,message);assert.equal(e.status,status);return true;});
test('V-055 CASO-064: compromiso anterior a la recepción se bloquea con su texto',()=>{
 const i={...base(),nueva:'2026-09-14'};
 rechaza(i,'COMPROMISO_ANTES_DE_RECEPCION','La fecha compromiso (14 sep 2026) es anterior a la recepción (19 sep 2026). Revisa las dos fechas.');
});
test('V-054: fecha pasada usa FECHA_COMPROMISO_PASADA',()=>{
 rechaza({...base(),received_date:null,nueva:'2026-09-09',propuesta:null},'FECHA_COMPROMISO_PASADA','La fecha compromiso no puede ser anterior a hoy (10 sep 2026).');
});
test('V-056 y V-057: distinta de la propuesta sin motivo es AVISO_SIN_MOTIVO',()=>{
 rechaza({...base(),nueva:'2026-09-25'},'AVISO_SIN_MOTIVO','La fecha compromiso (25 sep 2026) es más corta que la propuesta (29 sep 2026: 7 días hábiles de «Corona SINTÉTICA» desde la recepción). Elige el motivo.');
 rechaza({...base(),nueva:'2026-10-02'},'AVISO_SIN_MOTIVO','La fecha compromiso (2 oct 2026) es posterior a la propuesta (29 sep 2026). Elige el motivo.');
 assert.equal(validarCompromisoCaptura({...base(),nueva:'2026-10-02',motivo:{code:'peticion_clinica'}}).motivo.text,null);
});
test('V-327: sin propuesta y sin motivo es MOTIVO_REQUERIDO',()=>{
 rechaza({...base(),received_date:null,propuesta:null,nueva:'2026-09-20'},'MOTIVO_REQUERIDO','Aún no hay propuesta para el trabajo 2: falta registrar la recepción. Elige el motivo de la fecha compromiso que escribió.');
 assert.equal(validarCompromisoCaptura({...base(),received_date:null,propuesta:null,nueva:'2026-09-20',motivo:{code:'peticion_clinica'}}).fecha,'2026-09-20');
});
test('V-061: cambio después de aceptar sin motivo',()=>{
 rechaza({...base(),anterior:'2026-09-29',nueva:'2026-10-01'},'MOTIVO_REQUERIDO','Elige el motivo del cambio de fecha compromiso.');
});
test('R-236 V-325, V-326 y V-034: lista, «Otro» sin texto y 501 caracteres',()=>{
 const i={...base(),nueva:'2026-10-02'};
 rechaza({...i,motivo:{code:'inventado'}},'MOTIVO_FUERA_DE_LISTA','Ese motivo no está en la lista. Elige uno de la lista o «Otro».');
 rechaza({...i,motivo:{code:'otro',text:'  '}},'MOTIVO_REQUERIDO','Eligió «Otro»: escribe el motivo (hasta 500 caracteres).');
 rechaza({...i,motivo:{code:'otro',text:'x'.repeat(501)}},'TEXTO_DEMASIADO_LARGO','El motivo admite hasta 500 caracteres; lleva 501.',400);
 assert.equal(validarCompromisoCaptura({...i,motivo:{code:'peticion_clinica'}}).motivo.text,null);
 assert.equal(validarCompromisoCaptura({...i,motivo:{code:'peticion_clinica',text:'x'.repeat(500)}}).motivo.text.length,500);
});
test('V-060: calendario ausente o vacío dice el texto de la SPEC',()=>{
 const texto='El laboratorio no tiene calendario laboral configurado; no se puede proponer la fecha compromiso.';
 for(const c of [null,{dias_laborables:[],dias_no_laborables:[],dias_abiertos_extraordinarios:[],vigente_desde:'2026-01-01'}])
  assert.throws(()=>validarCalendarioCaptura(c),e=>e.code==='CONFIGURACION_PENDIENTE'&&e.status===409&&e.message===texto);
});
