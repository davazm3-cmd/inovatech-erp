import assert from 'node:assert/strict';
import test from 'node:test';
import {crearTrazaSalud,asociarTrazaSalud,trazaSalud} from '../apps/api/src/dominio/salud-trace.js';

test('traza Salud desactivada no toca el contexto',()=>{
  const ctx={lab:'laboratorio-de-prueba'};
  const antes=JSON.stringify(ctx);
  assert.equal(asociarTrazaSalud(ctx,crearTrazaSalud({enabled:false})),ctx);
  assert.equal(trazaSalud(ctx),null);
  assert.equal(JSON.stringify(ctx),antes);
});

test('traza Salud registra solo métricas agregadas y deja intacto el contexto',async()=>{
  const lineas=[],ctx={lab:'identificador-privado'};
  const traza=crearTrazaSalud({enabled:true,write:line=>lineas.push(line)});
  asociarTrazaSalud(ctx,traza);
  assert.equal(trazaSalud(ctx),traza);
  await traza.medir('inventario',async()=>42);
  traza.cache('miss');traza.marca(true);traza.cola(1001);
  traza.finish();traza.finish();
  assert.equal(lineas.length,1);
  assert.equal(lineas[0].includes(ctx.lab),false);
  assert.deepEqual(Object.keys(ctx),['lab']);
  const salida=JSON.parse(lineas[0]);
  assert.equal(salida.event,'p7_salud_trace');
  assert.equal(salida.cache,'miss');
  assert.equal(salida.mark_changed,true);
  assert.equal(salida.pending_outbox_capped,1001);
  assert.ok(salida.phases_ms.inventario>=0);
});
