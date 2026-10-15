import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluarRecursosCadenciaFija} from '../dev/erp/volumen/aceptacion-cadencia-fija.mjs';

const evidencia=()=>({duracionSegundos:120,
  api:{rss_max_bytes:500*1024*1024,linux:{vmhwm_bytes:900*1024*1024}},
  recursosDb:[0,60_000].map(offset_ms=>({offset_ms,conexiones:3,activas:1,idle_en_transaccion:0,esperando_bloqueo:0})),
  recursosDocker:[0,60_000].map(offset_ms=>({offset_ms,cpu_pct_una_cpu:50,memoria:'1 GiB / 3 GiB',pids:'5'})),
  erroresMedicion:[]});

test('cadencia fija exige RSS y sondeos válidos durante toda la ventana',()=>{
  const ok=evidencia();
  assert.deepEqual(evaluarRecursosCadenciaFija(ok),[]);
  assert.match(evaluarRecursosCadenciaFija({...ok,api:{linux:{vmhwm_bytes:1281*1024*1024}}}).join(' '),/VmHWM/);
  assert.match(evaluarRecursosCadenciaFija({...ok,api:{rss_max_bytes:400*1024*1024}}).join(' '),/sin VmHWM de Linux/);
  assert.match(evaluarRecursosCadenciaFija({...ok,recursosDb:ok.recursosDb.slice(0,1)}).join(' '),/PostgreSQL/);
  assert.match(evaluarRecursosCadenciaFija({...ok,recursosDocker:ok.recursosDocker.map(x=>({...x,pids:'0'}))}).join(' '),/Docker/);
  assert.match(evaluarRecursosCadenciaFija({...ok,erroresMedicion:['sonda']}).join(' '),/errores de medición/);
});
