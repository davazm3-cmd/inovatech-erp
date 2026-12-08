import{test}from'node:test';import assert from'node:assert/strict';
import{proponerFechaCaptura,validarCalendarioCaptura,validarCompromisoCaptura,resolverFechasDeseadasCaptura,fechaCompromisoOrdenCaptura}from'../shared/captura-fechas.mjs';
const calendar=()=>({dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[],vigente_desde:'2026-01-01'});
test('R126:5días desdeviernes; cierre laboral cambia solo propuesta',()=>{
 const c=calendar();assert.equal(proponerFechaCaptura({received_date:'2026-08-07',business_days:5,calendar:c}),'2026-08-14');
 c.dias_no_laborables.push({fecha:'2026-08-12',descripcion:'Cierre SINTÉTICO'});
 assert.equal(proponerFechaCaptura({received_date:'2026-08-07',business_days:5,calendar:c}),'2026-08-17');
});
test('R126: dos plazos por trabajo, cero en sábado y recepciónausente',()=>{
 assert.equal(proponerFechaCaptura({received_date:'2026-09-19',business_days:7,calendar:calendar()}),'2026-09-29');
 assert.equal(proponerFechaCaptura({received_date:'2026-09-19',business_days:10,calendar:calendar()}),'2026-10-02');
 assert.equal(proponerFechaCaptura({received_date:'2026-09-19',business_days:0,calendar:calendar()}),'2026-09-21');
 assert.equal(proponerFechaCaptura({received_date:null,business_days:0,calendar:calendar()}),null);
});
test('R124: aperturas extraordinarias y semana explícita, sin lunesviernesde fábrica',()=>{
 const c=calendar();c.dias_laborables=[6];
 assert.equal(proponerFechaCaptura({received_date:'2026-09-18',business_days:1,calendar:c}),'2026-09-19');
 c.dias_abiertos_extraordinarios=[{fecha:'2026-09-20',descripcion:'Apertura SINTÉTICA'}];
 assert.equal(proponerFechaCaptura({received_date:'2026-09-19',business_days:1,calendar:c}),'2026-09-20');
 assert.throws(()=>validarCalendarioCaptura(null),e=>e.code==='CONFIGURACION_PENDIENTE');
});
test('R124: calendario sin semana recurrente usa solo aperturas declaradas',()=>{
 const c=calendar();c.dias_laborables=[];c.dias_abiertos_extraordinarios=[{fecha:'2026-09-20',descripcion:'Apertura SINTÉTICA'}];
 assert.equal(proponerFechaCaptura({received_date:'2026-09-19',business_days:1,calendar:c}),'2026-09-20');
 assert.throws(()=>proponerFechaCaptura({received_date:'2026-09-20',business_days:1,calendar:c}),e=>e.code==='CONFIGURACION_PENDIENTE');
});
test('R127: compromiso nunca pasado/antesrecepción, distinto requieremotivo',()=>{
 const i={hoy:'2026-09-10',received_date:'2026-09-19',propuesta:'2026-09-29',nueva:'2026-09-14',motivos:['peticion_clinica','otro']};
 assert.throws(()=>validarCompromisoCaptura(i),e=>e.code==='COMPROMISO_ANTES_DE_RECEPCION');
 i.nueva='2026-09-20';assert.throws(()=>validarCompromisoCaptura(i),e=>e.code==='AVISO_SIN_MOTIVO');
 i.motivo={code:'peticion_clinica'};assert.equal(validarCompromisoCaptura(i).fecha,'2026-09-20');
});
test('R236: motivo lista/otro/texto500, no inventar motivos propuestos[I]',()=>{
 const i={hoy:'2026-09-10',received_date:null,propuesta:null,nueva:'2026-09-20',motivos:['otro'],motivo:{code:'desconocido'}};
 assert.throws(()=>validarCompromisoCaptura(i),e=>e.code==='MOTIVO_FUERA_DE_LISTA');
 i.motivo={code:'otro',text:''};assert.throws(()=>validarCompromisoCaptura(i),e=>e.code==='MOTIVO_REQUERIDO');
 i.motivo.text='x'.repeat(501);assert.throws(()=>validarCompromisoCaptura(i),e=>e.code==='TEXTO_DEMASIADO_LARGO');
 i.motivo.text='x'.repeat(500);assert.equal(validarCompromisoCaptura(i).motivo.text.length,500);
});
test('R237: fechasde trabajo solo varias, heredadasdeorden',()=>{
 assert.throws(()=>resolverFechasDeseadasCaptura({fecha_orden:null,trabajos:[{id:'a',requested_due_date:'2026-09-20'}]}),e=>e.code==='CAMPO_NO_PERMITIDO');
 assert.deepEqual(resolverFechasDeseadasCaptura({fecha_orden:'2026-09-20',trabajos:[{id:'a'},{id:'b',requested_due_date:'2026-09-21'}]}),
 [{work_id:'a',requested_due_date:'2026-09-20'},{work_id:'b',requested_due_date:'2026-09-21'}]);
});
test('R128: compromiso ordeneslamás tardía; rechaza fecha conhora y calendario contradictorio',()=>{
 assert.equal(fechaCompromisoOrdenCaptura([{committed_due_date:'2026-09-29'},{committed_due_date:'2026-10-02'}]),'2026-10-02');
 assert.throws(()=>fechaCompromisoOrdenCaptura([{committed_due_date:'2026-09-29T00:00:00Z'}]),e=>e.code==='FORMATO_INVALIDO');
 const c=calendar();c.dias_no_laborables=[{fecha:'2026-09-19',descripcion:'Cierre'}];c.dias_abiertos_extraordinarios=[{fecha:'2026-09-19',descripcion:'Abierto'}];
 assert.throws(()=>validarCalendarioCaptura(c),e=>e.code==='DATOS_INVALIDOS');
});
