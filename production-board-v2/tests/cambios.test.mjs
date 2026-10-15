import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearEmisorCambios,emisorDe} from '../apps/api/src/cambios.js';

test('el emisor avisa a cada suscriptor y cuenta; sin suscriptores no hace nada',()=>{
  const errores=[];const emisor=crearEmisorCambios(e=>errores.push(e.message));
  emisor.anunciar();emisor.confirmar();emisor.cancelar();
  assert.deepEqual(emisor.contadores,{anunciadas:1,confirmadas:1,canceladas:1});
  const eventos=[];
  const baja=emisor.suscribir({anunciar:()=>eventos.push('a'),confirmar:()=>eventos.push('c')});
  emisor.suscribir({cancelar:()=>eventos.push('x'),confirmar:()=>{throw new Error('suscriptor roto');}});
  emisor.anunciar();emisor.confirmar();emisor.cancelar();
  assert.deepEqual(eventos,['a','c','x'],'cada suscriptor recibe solo los métodos que implementa');
  assert.deepEqual(errores,['suscriptor roto'],'un suscriptor que falla no interrumpe a los demás ni al comando');
  baja();emisor.anunciar();
  assert.deepEqual(eventos,['a','c','x']);
  assert.throws(()=>emisor.suscribir(null),TypeError);
});

test('un emisor por pool',()=>{
  const pool={},otro={};
  assert.equal(emisorDe(pool),emisorDe(pool));
  assert.notEqual(emisorDe(pool),emisorDe(otro));
});
