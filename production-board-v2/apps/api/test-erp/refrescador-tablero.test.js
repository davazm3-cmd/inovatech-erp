import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
import {estadisticasCache} from '../src/dominio/salud-cache.js';

const tablero=()=>{const t=estadisticasCache().tablero??{productores:0,hit:0,wait:0,miss:{},fallback:{}};return {productores:t.productores,hit:t.hit,wait:t.wait,esperas_reserva:t.esperas_reserva??0};};
const delta=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,b[k]-a[k]]));
const leer=(http,s,n)=>Promise.all(Array.from({length:n},()=>http.get(s,'/api/v1/produccion/resumen')));

// P7 opción A, sprint 1: con el refrescador encendido, tras un COMMIT con marca hay exactamente un productor del tablero
// (el refrescador, con la instantánea posterior al COMMIT) y ningún lector produce dentro de su petición.
test('una marca, un productor: el refrescador reconstruye al confirmar y los lectores posteriores aciertan',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  try{
    assert.ok(app.refrescador?.activo,'el refrescador está encendido por la opción');
    const calentar=await http.get(admin,'/api/v1/produccion/resumen');assert.equal(calentar.status,200);
    const antes=tablero(),refrescosAntes=app.refrescador.contadores.refrescos;
    await capturarOrden(http,recepcion,{patient:'Refrescador 1 · SINTÉTICO'});
    await app.refrescador.esperar();
    assert.equal(app.refrescador.contadores.refrescos-refrescosAntes,1,'un refresco por el commit');
    const trasRefresco=tablero();
    assert.equal(trasRefresco.productores-antes.productores,1,'el único productor es el refrescador');
    const lecturas=await leer(http,admin,20);
    assert.ok(lecturas.every(r=>r.status===200));
    const despues=delta(trasRefresco,tablero());
    assert.equal(despues.productores,0,'ningún lector posterior al commit produce');
    assert.ok(despues.hit+despues.wait>=1,'los lectores sirven desde la preparación del refrescador');
  }finally{await app.close();}
});

test('lectores que llegan mientras el refresco está en curso esperan la reserva en vez de producir',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  try{
    await http.get(admin,'/api/v1/produccion/resumen');
    const antes=tablero();
    // La captura responde después de su COMMIT y del aviso al refrescador: las lecturas siguientes ven la marca.
    await capturarOrden(http,recepcion,{patient:'Refrescador 2 · SINTÉTICO'});
    const lecturas=await leer(http,admin,20);
    assert.ok(lecturas.every(r=>r.status===200));
    await app.refrescador.esperar();
    const d=delta(antes,tablero());
    assert.equal(d.productores,1,'solo el refrescador produjo, aunque los lectores llegaran durante el refresco');
  }finally{await app.close();}
});

test('dos comandos con marca solapados: a lo sumo dos refrescos y ningún lector produce',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  try{
    await http.get(admin,'/api/v1/produccion/resumen');await app.refrescador.esperar();
    const antes=tablero(),r0=app.refrescador.contadores;
    await Promise.all([capturarOrden(http,recepcion,{patient:'Solapada A · SINTÉTICO'}),capturarOrden(http,recepcion,{patient:'Solapada B · SINTÉTICO'})]);
    await app.refrescador.esperar();
    const r1=app.refrescador.contadores;
    assert.ok(r1.refrescos-r0.refrescos>=1&&r1.refrescos-r0.refrescos<=2,'coalescencia: uno en curso y a lo sumo uno pendiente');
    const lecturas=await leer(http,admin,10);
    assert.ok(lecturas.every(r=>r.status===200));
    const d=delta(antes,tablero());
    assert.equal(d.productores,r1.refrescos-r0.refrescos,'todos los productores son refrescos; los lectores aciertan tras el último commit');
  }finally{await app.close();}
});

test('sin refrescador, el primer lector tras la marca sigue siendo el único productor',async()=>{
  const app=await nuevaApp(),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  try{
    assert.equal(app.refrescador,undefined);
    await http.get(admin,'/api/v1/produccion/resumen');
    const antes=tablero();
    await capturarOrden(http,recepcion,{patient:'Sin refrescador · SINTÉTICO'});
    const lecturas=await leer(http,admin,20);
    assert.ok(lecturas.every(r=>r.status===200));
    const d=delta(antes,tablero());
    assert.equal(d.productores,1,'un solo productor entre veinte lectores simultáneos');
  }finally{await app.close();}
});
