import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validarForma,toleranciaCapturas,evaluarContraste} from '../dev/erp/volumen/contenido-uso-real.mjs';

const T='2026-11-19T15:00:00.000Z';
test('forma: respuestas correctas sin problemas; campos faltantes, listas vacías e incoherencias se nombran',()=>{
  assert.deepEqual(validarForma('/api/v1/tablero/ordenes',200,{consulta_id:'x',corte:T,expires_at:T,items:[{}],total:1,counts:{all:5}}),[]);
  assert.deepEqual(validarForma('/api/v1/tablero/ordenes',200,{consulta_id:'x',corte:T,expires_at:T,items:[],total:0,counts:{all:0}}),['counts.all 0 (la copia tiene órdenes)']);
  assert.deepEqual(validarForma('/api/v1/inventario/consumo-up/lista',200,{consulta_id:'x',corte:T,expires_at:T,items:[],total:3,kpis:{ups:2}}),['kpis.ups ≠ total']);
  // model.kpis es una lista (shared/flujo/motor.js: computeExecutiveKpis; la web hace model.kpis.find).
  assert.deepEqual(validarForma('/api/v1/produccion/resumen',200,{calculado_en:T,model:{stations:[],kpis:[]},hayOrdenes:true}),[]);
  assert.deepEqual(validarForma('/api/v1/produccion/resumen',200,{calculado_en:T,model:{stations:[],kpis:{}},hayOrdenes:true}),['model.kpis']);
  assert.deepEqual(validarForma('/api/v1/produccion/resumen',200,'texto'),['cuerpo no es un objeto JSON']);
  assert.deepEqual(validarForma('/api/v1/avisos?limit=50',200,{items:[],counts:{total:'0'}}),[]);
  assert.deepEqual(validarForma('/api/v1/tablero/ordenes',500,null),[],'los no 2xx los cuenta el evaluador como error');
  assert.deepEqual(validarForma('/api/v1/sin-oraculo',200,{}),[]);
});
test('tolerancia: solo capturas lanzadas cerca de la foto o en vuelo',()=>{
  const inicioEpoch=Date.parse(T),asofEpoch=inicioEpoch+600_000;
  const lanzadas=[{clase:'captura',offset_ms:100_000},{clase:'captura',offset_ms:570_000},{clase:'avance',offset_ms:590_000},{clase:'captura',offset_ms:300_000}];
  const resultados=[{clase:'captura',offset_ms:100_000}];
  assert.equal(toleranciaCapturas({asofEpoch,inicioEpoch,resultados,lanzadas}),2,'570 s (cerca) y 300 s (en vuelo)');
  assert.deepEqual(evaluarContraste({api:10,base:11,tolerancia:1}).ok,true);
  assert.deepEqual(evaluarContraste({api:11,base:10,tolerancia:1}).ok,true);
  assert.deepEqual(evaluarContraste({api:10,base:12,tolerancia:1}).ok,false);
});
