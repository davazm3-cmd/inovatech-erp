import test from 'node:test';
import assert from 'node:assert/strict';
import {crearCacheLectura,frescuraDeLista} from '../apps/api/src/dominio/salud-cache.js';
import {marcarAutor,autorReciente,opcionesLista} from '../apps/api/src/dominio/marca-autor.js';

// LIS-30 (David, 2026-11-20): las cuatro listas aceptan una foto de hasta 30 s, medida desde la hora de la instantánea que
// la comprobó. Cliente falso: el reloj de la base (`ahora_ms`) y la última marca (`ultima_transaccion`) los fija la prueba.
const T0=1_800_000_000_000,FRESCURA=30_000;
function clienteFalso(){
  const estado={ahora:T0,ultima:'100'};
  const c={query:async()=>({rows:[{aislamiento:'repeatable read',completa:true,guarda:'1',registro_valido:true,registro:'1',instancia:'i',base:'b',
    tablas:'t',snapshot:`${estado.ultima}:${Number(estado.ultima)+1}:`,ultima_transaccion:estado.ultima,ahora_ms:String(estado.ahora)}]})};
  return {c,estado};
}
function lista(opciones={}){
  let producciones=0;
  const cache=crearCacheLectura({nombre:'prueba_lista',frescuraMs:FRESCURA,deLista:true,...opciones,
    calcular:async()=>({n:++producciones})});
  return {cache,producciones:()=>producciones};
}

test('lista: la foto se sirve con 29 s de edad y no con 31 s; calculado_en es la hora de su instantánea',async()=>{
  const {c,estado}=clienteFalso(),{cache,producciones}=lista();
  const meta={};
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true,meta}),{n:1});
  assert.equal(meta.calculado_en,new Date(T0).toISOString());
  // Un COMMIT cambia la marca: a los 29 s el lector que acepta la foto recibe la anterior, sin calcular.
  estado.ultima='101';estado.ahora=T0+29_000;
  const meta2={};
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true,meta:meta2}),{n:1});
  assert.equal(producciones(),1);
  assert.equal(meta2.calculado_en,new Date(T0).toISOString(),'la hora es la de la foto, no la de la petición');
  // A los 31 s ya no: se lee exacto y la foto nueva lleva su propia hora.
  estado.ahora=T0+31_000;
  const meta3={};
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true,meta:meta3}),{n:2});
  assert.equal(meta3.calculado_en,new Date(T0+31_000).toISOString());
});

test('lista: sin `foto` (autor, resumen, formularios, refrescador) la lectura es exacta aunque haya foto reciente',async()=>{
  const {c,estado}=clienteFalso(),{cache,producciones}=lista();
  await cache(c,{lab:'L'},undefined,{foto:true});
  estado.ultima='101';estado.ahora=T0+1_000;
  assert.deepEqual(await cache(c,{lab:'L'}),{n:2},'sin foto: exacto');
  estado.ultima='102';estado.ahora=T0+2_000;
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true,exacta:true}),{n:3},'exacta manda sobre foto');
  assert.equal(producciones(),3);
});

test('lista: la edad cuenta desde la última instantánea que comprobó la foto, no desde su cálculo',async()=>{
  const {c,estado}=clienteFalso(),{cache,producciones}=lista();
  await cache(c,{lab:'L'},undefined,{foto:true});
  // Sin cambios, una lectura exacta a los 20 s comprueba la misma foto: su hora pasa a T0+20 s sin recalcular.
  estado.ahora=T0+20_000;
  const meta={};
  await cache(c,{lab:'L'},undefined,{meta});
  assert.equal(producciones(),1);
  assert.equal(meta.calculado_en,new Date(T0+20_000).toISOString());
  // Un COMMIT a los 21 s: a los 45 s la foto tiene 25 s desde su última comprobación y se sirve.
  estado.ultima='101';estado.ahora=T0+45_000;
  const meta2={};
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true,meta:meta2}),{n:1});
  assert.equal(meta2.calculado_en,new Date(T0+20_000).toISOString());
  // A los 51 s pasa de 30 s: exacto.
  estado.ahora=T0+51_000;
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true}),{n:2});
});

test('lista: una caché de lista sin frescura es un error de construcción',()=>{
  assert.throws(()=>crearCacheLectura({nombre:'prueba_lista',deLista:true}),/necesita su frescura/);
});

test('frescura 0 (solo arnés, fuera de producción): la lista lee exacto con foto o sin ella y no marca autor',async()=>{
  assert.deepEqual(frescuraDeLista({frescura:{listasMs:30_000}}),{frescuraMs:30_000,deLista:true});
  assert.deepEqual(frescuraDeLista({frescura:{listasMs:0}}),{});
  const {c,estado}=clienteFalso();
  let producciones=0;
  const cache=crearCacheLectura({nombre:'prueba_lista_exacta',...frescuraDeLista({frescura:{listasMs:0}}),calcular:async()=>({n:++producciones})});
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true}),{n:1});
  estado.ultima='101';estado.ahora=T0+1_000;
  assert.deepEqual(await cache(c,{lab:'L'},undefined,{foto:true}),{n:2},'un COMMIT ajeno se ve en la lectura siguiente');
  const config={frescura:{listasMs:0}};
  marcarAutor(config,'U-1',T0);
  assert.equal(autorReciente(config,'U-1',T0),false);
});

test('marca del autor: dura el atraso de las listas más 5 s, por persona y por configuración',()=>{
  const config={frescura:{listasMs:FRESCURA}},otra={frescura:{listasMs:FRESCURA}};
  marcarAutor(config,'u1',T0);
  assert.equal(autorReciente(config,'u1',T0+34_999),true);
  assert.equal(autorReciente(config,'u2',T0+1),false,'otra persona no');
  assert.equal(autorReciente(otra,'u1',T0+1),false,'otra configuración no');
  assert.equal(autorReciente(config,'u1',T0+35_000),false);
  marcarAutor({frescura:{}},'u1',T0);
  assert.equal(autorReciente({frescura:{}},'u1',T0),false,'sin atraso de listas no hay marca');
  assert.equal(autorReciente(config,null,T0),false);
});

// Autor sin espera (David, 2026-12-03): en la jornada de Railway del 2026-11-21 el autor esperaba hasta 10 s la reserva
// del refrescador (esperas_reserva = lecturas lentas, una a una). Su lectura exacta ya incluye su COMMIT: calcula sin esperar.
test('opciones de lista: el autor lee exacto sin esperar la reserva; quien no escribió acepta la foto',()=>{
  const config={frescura:{listasMs:FRESCURA}};
  marcarAutor(config,'autor');
  assert.deepEqual(opcionesLista(config,'autor'),{foto:false,esperarReserva:false});
  assert.deepEqual(opcionesLista(config,'lector'),{foto:true});
  assert.deepEqual(opcionesLista(config,null),{foto:true});
});

test('reserva pendiente: el lector exacto espera al refrescador; el autor calcula al momento con su instantánea',async()=>{
  const {c,estado}=clienteFalso(),{cache,producciones}=lista();
  await cache(c,{lab:'L'},undefined,{foto:true});
  // Otro COMMIT anunciado y aún no cubierto por el refrescador; la base ya tiene la marca nueva.
  cache.reservar();estado.ultima='101';estado.ahora=T0+1_000;
  const pendiente=Symbol('pendiente'),aTiempo=p=>Promise.race([p,new Promise(r=>setTimeout(()=>r(pendiente),50))]);
  const lector=cache(c,{lab:'L'});
  assert.equal(await aTiempo(lector),pendiente,'el lector exacto espera la reserva');
  const meta={};
  assert.deepEqual(await aTiempo(cache(c,{lab:'L'},undefined,{...opcionesLista((()=>{const k={frescura:{listasMs:FRESCURA}};marcarAutor(k,'u');return k;})(),'u'),meta})),{n:2},
    'el autor no espera: calcula con la marca nueva');
  assert.equal(meta.calculado_en,new Date(T0+1_000).toISOString(),'exacto a su hora');
  cache.liberarReserva(1);
  assert.deepEqual(await lector,{n:2},'el lector que esperaba comparte el cálculo del autor');
  assert.equal(producciones(),2);
});
