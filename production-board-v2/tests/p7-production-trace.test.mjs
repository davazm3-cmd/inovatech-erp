import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearTrazaDominioProduccion,medirAsync,medirSync} from '../apps/api/src/dominio/p7-production-trace.js';

test('traza de dominio apagada ejecuta los trabajos sin log',async()=>{
  let writes=0;
  const trace=crearTrazaDominioProduccion({enabled:false,write:()=>writes++});
  assert.equal(trace,null);
  assert.equal(medirSync(trace,'preparar_tablero',()=>42),42);
  assert.equal(await medirAsync(trace,'leer_datos_tablero',async()=>43),43);
  assert.equal(writes,0);
});

test('traza de dominio registra sólo duraciones agregadas y nombres cerrados',async()=>{
  const lines=[];
  const trace=crearTrazaDominioProduccion({enabled:true,write:line=>lines.push(line)});
  assert.equal(await medirAsync(trace,'leer_datos_tablero',async()=>7),7);
  assert.equal(medirSync(trace,'preparar_tablero',()=>8),8);
  assert.equal(medirSync(trace,'preparar_tablero',()=>9),9);
  trace.finish();trace.finish();
  assert.equal(lines.length,1);
  const record=JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(record),['event','scope','phases']);
  assert.equal(record.scope,'wall_time_shared_source');
  assert.deepEqual(Object.keys(record.phases),['leer_datos_tablero','preparar_tablero']);
  assert.deepEqual(record.phases.preparar_tablero.count,2);
  assert.ok(record.phases.preparar_tablero.ms>=0);
  assert.ok(!('cpu_user_us' in record));assert.ok(!('memory_before' in record));
  assert.throws(()=>medirSync(trace,'order_id',()=>0),/Fase de dominio desconocida/);
});

test('la medición conserva errores y la falla del log no rompe el resultado',async()=>{
  const trace=crearTrazaDominioProduccion({enabled:true,write:()=>{throw Error('sin salida');}});
  await assert.rejects(medirAsync(trace,'leer_datos_tablero',async()=>{throw Error('fuente');}),/fuente/);
  assert.doesNotThrow(()=>trace.finish());
});
