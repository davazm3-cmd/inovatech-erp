import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atribuirMarca,resumirMarcas,diagnosticoValido} from '../dev/erp/volumen/atribuir-marcas.mjs';

test('separa preparación por el horizonte observado por el verificador',()=>{
  assert.equal(atribuirMarca({xid:'999999999999',horizonteInicial:'1000000000000',senales:{business_events:1}}),'preparacion');
});

test('un SLA fallido conserva el diagnóstico; faltan muestras o sondeos lo invalidan',()=>{
  const cargaConSlaFallido={codigoVerificador:1,ensayoAprobado:false,muestras:20,erroresMedicion:[]};
  assert.equal(diagnosticoValido(cargaConSlaFallido),true);
  assert.equal(diagnosticoValido({...cargaConSlaFallido,muestras:0}),false);
  assert.equal(diagnosticoValido({...cargaConSlaFallido,erroresMedicion:['sondeo fallido']}),false);
});

test('atribución conservadora de fuentes de fondo y negocio',()=>{
  const base={horizonteInicial:'10'};
  assert.equal(atribuirMarca({...base,xid:'11',senales:{event_deliveries:1,business_events:1}}),'dispatcher');
  assert.equal(atribuirMarca({...base,xid:'12',senales:{scheduler_runs:1}}),'planificador');
  assert.equal(atribuirMarca({...base,xid:'13',senales:{orders:1}}),'negocio');
  assert.equal(atribuirMarca({...base,xid:'14',senales:{event_deliveries:1,scheduler_runs:1}}),'sin_atribuir');
  assert.equal(atribuirMarca({...base,xid:'15',senales:{}}),'sin_atribuir');
  assert.equal(atribuirMarca({...base,xid:'16',senales:{orders:1},escrituraConfirmada:true}),'escritura_usuario');
  assert.equal(atribuirMarca({...base,xid:'17',senales:{event_deliveries:1},escrituraConfirmada:true}),'sin_atribuir');
  assert.deepEqual(resumirMarcas([{xid:'9',senales:{}},{xid:'11',senales:{event_deliveries:1}},
    {xid:'12',senales:{scheduler_runs:1}},{xid:'15',senales:{}}],'10'),
  {preparacion:1,dispatcher:1,planificador:1,escritura_usuario:0,negocio:0,sin_atribuir:1});
  assert.equal(resumirMarcas([{xid:'16',senales:{orders:1},escritura_confirmada:true}],'10').escritura_usuario,1);
});
