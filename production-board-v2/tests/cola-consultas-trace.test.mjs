import assert from 'node:assert/strict';
import test from 'node:test';
import {crearColaConsultas} from '../apps/api/src/cola-consultas.js';

test('sonda separa espera y cliente sin adelantar consultas ni cambiar resultado',async()=>{
  let liberar;
  const bloqueo=new Promise(resolve=>{liberar=resolve;});
  const llamadas=[],tiempos=[];
  const cola=crearColaConsultas({async query(sql){
    llamadas.push(sql);
    if(sql==='primera')await bloqueo;
    return {rows:[{valor:sql}]};
  }});
  const primera=cola.queryMeasured('primera',[],x=>tiempos.push(x));
  const segunda=cola.queryMeasured('segunda',[],x=>tiempos.push(x));
  await Promise.resolve();
  assert.deepEqual(llamadas,['primera']);
  liberar();
  assert.deepEqual((await primera).rows,[{valor:'primera'}]);
  assert.deepEqual((await segunda).rows,[{valor:'segunda'}]);
  assert.deepEqual(llamadas,['primera','segunda']);
  assert.equal(tiempos.length,2);
  assert.ok(tiempos.every(x=>x.queue_wait_ms>=0&&x.client_roundtrip_ms>=0));
  assert.ok(tiempos[1].queue_wait_ms>=tiempos[0].queue_wait_ms);
});

test('rechazo y error de sonda conservan drenaje y error original',async()=>{
  const llamadas=[];
  const cola=crearColaConsultas({async query(sql){
    llamadas.push(sql);
    if(sql==='falla')throw new Error('error original');
    return {rows:[{valor:sql}]};
  }});
  const fallida=cola.queryMeasured('falla',[],()=>{throw new Error('error de sonda');});
  const siguiente=cola.query('siguiente');
  await assert.rejects(fallida,/error original/);
  assert.deepEqual((await siguiente).rows,[{valor:'siguiente'}]);
  assert.deepEqual(llamadas,['falla','siguiente']);
});
