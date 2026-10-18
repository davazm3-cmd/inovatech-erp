import test from 'node:test';
import assert from 'node:assert/strict';
import {congelarLectura,crearCacheLectura} from '../apps/api/src/dominio/salud-cache.js';

test('congelarLectura conserva identidad y congela subárboles compartidos',()=>{
  const hijo={valores:[{codigo:'A'}]};
  const raiz={uno:hijo,dos:hijo};
  assert.equal(congelarLectura(raiz),raiz);
  assert.equal(congelarLectura(raiz),raiz);
  assert.equal(congelarLectura(hijo),hijo);
  assert.equal(raiz.uno,raiz.dos);
  for(const value of [raiz,hijo,hijo.valores,hijo.valores[0]])assert.equal(Object.isFrozen(value),true);
  assert.throws(()=>{hijo.valores[0].codigo='B';},TypeError);
});

test('congelarLectura no trata objetos especiales como árbol JSON compartible',()=>{
  const fecha=new Date('2026-01-01T00:00:00Z');
  const raiz={fecha,items:[{valor:1}]};
  congelarLectura(raiz);
  assert.equal(Object.isFrozen(raiz),true);
  assert.equal(Object.isFrozen(raiz.items[0]),true);
  assert.equal(Object.isFrozen(fecha),false);
  fecha.setUTCFullYear(2027);
  assert.equal(raiz.fecha.getUTCFullYear(),2027);
});

test('la caché comparte JSON congelado y copia árboles con Date mutable',async()=>{
  const client={query:async()=>({rows:[{aislamiento:'repeatable read',completa:true,guarda:'ok',
    registro_valido:true,snapshot:'1:2:',ultima_transaccion:'1',ahora_ms:'0'}]})};
  const ctx={lab:'laboratorio-sintetico',ahora:0};
  const json=congelarLectura({items:[{id:'A'}]});
  const cacheJson=crearCacheLectura({calcular:async()=>json});
  assert.equal(await cacheJson(client,ctx),json);
  const especial=congelarLectura({fecha:new Date('2026-01-01T00:00:00Z')});
  const cacheEspecial=crearCacheLectura({calcular:async()=>especial});
  const primera=await cacheEspecial(client,ctx);
  const segunda=await cacheEspecial(client,ctx);
  assert.notEqual(primera,especial);
  assert.notEqual(segunda,primera);
  primera.fecha.setUTCFullYear(2027);
  assert.equal(segunda.fecha.getUTCFullYear(),2026);
});

test('congelarLectura acepta primitivos y referencias cíclicas sin perder identidad',()=>{
  assert.equal(congelarLectura(null),null);
  assert.equal(congelarLectura('valor'),'valor');
  const ciclo={};ciclo.self=ciclo;
  assert.equal(congelarLectura(ciclo).self,ciclo);
  assert.equal(Object.isFrozen(ciclo),true);
});
