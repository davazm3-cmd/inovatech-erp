import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluarRecursosCadenciaFija} from '../dev/erp/volumen/aceptacion-cadencia-fija.mjs';

const evidencia=()=>({duracionSegundos:120,
  api:{rss_max_bytes:500*1024*1024,linux:{vmhwm_bytes:900*1024*1024}},
  recursosDb:[0,60_000].map(offset_ms=>({offset_ms,conexiones:3,activas:1,idle_en_transaccion:0,esperando_bloqueo:0})),
  recursosDocker:[0,60_000].map(offset_ms=>({offset_ms,cpu_pct_una_cpu:50,memoria:'1 GiB / 3 GiB',pids:'5'})),
  erroresMedicion:[]});

test('cadencia fija exige sondeos válidos durante toda la ventana',()=>{
  const ok=evidencia();
  assert.deepEqual(evaluarRecursosCadenciaFija(ok),[]);
  // Sin tope de memoria (David, 2026-11-18): la memoria de la API se mide e informa, no reprueba.
  assert.deepEqual(evaluarRecursosCadenciaFija({...ok,api:{linux:{vmhwm_bytes:8*1024**3}}}),[]);
  assert.deepEqual(evaluarRecursosCadenciaFija({...ok,api:{}}),[]);
  assert.match(evaluarRecursosCadenciaFija({...ok,recursosDb:ok.recursosDb.slice(0,1)}).join(' '),/PostgreSQL/);
  assert.match(evaluarRecursosCadenciaFija({...ok,recursosDocker:ok.recursosDocker.map(x=>({...x,pids:'0'}))}).join(' '),/Docker/);
  assert.match(evaluarRecursosCadenciaFija({...ok,erroresMedicion:['sonda']}).join(' '),/errores de medición/);
});
