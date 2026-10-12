import test from 'node:test';
import assert from 'node:assert/strict';
import {ordenarRecursosRonda} from '../dev/erp/volumen/orden-rondas.mjs';
const resumen={path:'/api/v1/produccion/resumen'},corte={path:'/api/v1/produccion/tablero/consultas',body:{},page:'/api/v1/produccion/tablero'},salud={path:'/api/v1/inteligencia/salud'};
test('primer corte usa los mismos recursos y permisos sin mutar orden original',()=>{
 const originales=[resumen,corte,salud];
 assert.deepEqual(ordenarRecursosRonda(originales,0,true),[corte,resumen,salud]);
 assert.deepEqual(originales,[resumen,corte,salud]);
 assert.equal(ordenarRecursosRonda(originales,0,true)[0],corte);
 assert.deepEqual(ordenarRecursosRonda([salud],0,true),[salud]);
});
test('flag apagado y rondas posteriores conservan protocolo original',()=>{
 const recursos=[resumen,corte,salud];
 assert.equal(ordenarRecursosRonda(recursos,0,false),recursos);
 assert.equal(ordenarRecursosRonda(recursos,1,true),recursos);
});
