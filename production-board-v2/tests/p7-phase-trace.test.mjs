import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearTrazaFases} from '../apps/api/src/dominio/p7-phase-trace.js';

test('traza apagada no toma muestras ni escribe',()=>{
  let writes=0;
  assert.equal(crearTrazaFases('production_cut',{enabled:false,write:()=>writes++}),null);
  assert.equal(writes,0);
});

test('traza activada emite solo fases y métricas sin datos de negocio',()=>{
  const lines=[];
  const trace=crearTrazaFases('production_cut',{enabled:true,write:line=>lines.push(line)});
  trace.mark('calcular_tablero');trace.mark('filtrar_ordenar');trace.finish();trace.finish();
  assert.equal(lines.length,1);
  const record=JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(record),['event','route','scope','momento','ms','cpu_user_us','cpu_system_us','memory_before','memory_after','phases']);
  assert.equal(record.event,'p7_phase_trace');assert.equal(record.route,'production_cut');
  assert.equal(record.scope,'handler_elapsed_process_resources');
  assert.deepEqual(Object.keys(record.phases),['calcular_tablero','filtrar_ordenar']);
  for(const phase of Object.values(record.phases)) {
    assert.deepEqual(Object.keys(phase),['ms','cpu_user_us','cpu_system_us','memory_before','memory_after']);
    assert.ok(phase.ms>=0);assert.ok(phase.cpu_user_us>=0);assert.ok(phase.cpu_system_us>=0);
  }
  for(const memory of [record.memory_before,record.memory_after,...Object.values(record.phases).flatMap(p=>[p.memory_before,p.memory_after])]) {
    assert.deepEqual(Object.keys(memory),['rss','heap_used','external','array_buffers']);
    assert.ok(memory.rss>0);assert.ok(memory.heap_used>0);
  }
  assert.throws(()=>trace.mark('consulta_id'),/Fase de traza inválida/);
});

test('la traza rechaza rutas y fases dinámicas y no rompe la petición si falla el log',()=>{
  assert.throws(()=>crearTrazaFases('id-secreto',{enabled:true}),/Ruta de traza desconocida/);
  const trace=crearTrazaFases('production_summary',{enabled:true,write:()=>{throw Error('log no disponible');}});
  assert.throws(()=>trace.mark('id-123'),/Fase de traza inválida/);
  trace.mark('calcular_tablero');
  assert.doesNotThrow(()=>trace.finish());
});

test('Órdenes registra SQL y proyección solo con métricas',async()=>{
  const lines=[];
  const trace=crearTrazaFases('orders_cut',{enabled:true,write:line=>lines.push(JSON.parse(line))});
  trace.mark('preparar_contexto');
  assert.equal(await trace.measure('ordenes_sql',async()=>42),42);
  assert.equal(await trace.measure('proyectar_comprimir',()=>7),7);
  trace.mark('resolver_corte');trace.mark('guardar_consulta');trace.finish();
  assert.equal(lines.length,1);
  assert.deepEqual(Object.keys(lines[0].phases),['preparar_contexto','resolver_corte','guardar_consulta']);
  assert.deepEqual(Object.keys(lines[0].spans),['ordenes_sql','proyectar_comprimir']);
  assert.equal(lines[0].spans.ordenes_sql.length,1);
  assert.deepEqual(Object.keys(lines[0].spans.ordenes_sql[0]),
    ['ms','cpu_user_us','cpu_system_us','memory_before','memory_after']);
  await assert.rejects(trace.measure('order_id',()=>1),/Medición de traza inválida/);
});

test('Consumo conserva error de la fase medida y emite traza sin valores de negocio',async()=>{
  const lines=[];
  const trace=crearTrazaFases('consumption_cut',{enabled:true,write:line=>lines.push(line)});
  const error=new Error('consulta fallida');
  await assert.rejects(trace.measure('unidades_sql',async()=>{throw error;}),e=>e===error);
  trace.finish();
  assert.equal(lines.length,1);
  const record=JSON.parse(lines[0]);
  assert.equal(record.route,'consumption_cut');
  assert.deepEqual(Object.keys(record.spans),['unidades_sql']);
  assert.ok(record.spans.unidades_sql[0].ms>=0);
  assert.ok(!lines[0].includes('consulta fallida'));
});

test('medir tras terminar calcula sin registrar: el refresco de lecturas no falla',async()=>{
  const lines=[];
  const trace=crearTrazaFases('orders_cut',{enabled:true,write:line=>lines.push(line)});
  trace.mark('preparar_contexto');
  assert.equal(await trace.measure('ordenes_sql',()=>1),1);
  trace.finish();
  assert.equal(await trace.measure('ordenes_sql',async()=>2),2);
  assert.equal(await trace.measure('proyectar_comprimir',()=>3),3);
  const error=new Error('refresco fallido');
  await assert.rejects(trace.measure('ordenes_sql',async()=>{throw error;}),e=>e===error);
  await assert.rejects(trace.measure('order_id',()=>1),/Medición de traza inválida/);
  assert.throws(()=>trace.mark('resolver_corte'),/Fase de traza inválida/);
  trace.finish();
  assert.equal(lines.length,1);
  assert.equal(JSON.parse(lines[0]).spans.ordenes_sql.length,1);
});
