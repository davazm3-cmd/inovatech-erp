import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
import {createApp} from '../src/app.js';
import {estadisticasCache} from '../src/dominio/salud-cache.js';

// P7 frescura (decisión de David 2026-10-17): los resúmenes del panel (Órdenes y Producción) son una foto compartida con
// atraso de hasta 1 minuto; el refrescador de lecturas la renueva por temporizador, no tras cada escritura.
after(()=>owner.end());
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
const productores=nombre=>estadisticasCache()[nombre]?.productores??0;
const sinHora=({calculado_en:_c,...resto})=>resto;
// Espera a que el temporizador recalcule la foto. No basta el primer disparo: si el reloj de la base va por detrás del de
// Node, la foto aún no venció y el refrescador reintenta al poco (programarFrontera).
const esperarRenovacion=async(app,nombre)=>{
  const p0=productores(nombre),limite=Date.now()+5000;
  while(productores(nombre)===p0&&Date.now()<limite)await new Promise(r=>setTimeout(r,50));
  assert.ok(productores(nombre)>p0,'el temporizador recalculó la foto');
  await app.refrescadorLecturas.esperar();
};

test('panel: tras una captura los resúmenes sirven la misma foto sin recalcular, con su hora de cálculo',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    const ordenes=ok(await http.get(admin,'/api/v1/tablero/ordenes/resumen')),produccion=ok(await http.get(admin,'/api/v1/produccion/resumen'));
    for(const r of [ordenes,produccion])assert.match(r.calculado_en,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(ordenes.vence_ms,undefined,'la vigencia interna no sale en la respuesta');
    await app.refrescadorLecturas.esperar();
    const o0=productores('resumen_ordenes'),p0=productores('resumen_produccion');
    await capturarOrden(http,recepcion,{patient:'Panel frescura · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const ordenes2=ok(await http.get(admin,'/api/v1/tablero/ordenes/resumen')),produccion2=ok(await http.get(admin,'/api/v1/produccion/resumen'));
    assert.equal(productores('resumen_ordenes')-o0,0,'ni el COMMIT ni el lector recalculan el resumen de Órdenes');
    assert.equal(productores('resumen_produccion')-p0,0,'ni el COMMIT ni el lector recalculan el resumen de Producción');
    assert.deepEqual(ordenes2,ordenes);assert.deepEqual(produccion2,produccion);
  }finally{await app.close();}
});

test('panel: el temporizador renueva el resumen de Órdenes y cuenta la orden nueva igual que una aplicación sin caché previa',async()=>{
  const app=await createApp({...config,frescura:{...config.frescura,panelMs:1500}},{refrescador:true});
  const http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion'),otra=await nuevaApp(),http2=cliente(otra);
  try{
    const antes=ok(await http.get(admin,'/api/v1/tablero/ordenes/resumen'));
    await capturarOrden(http,recepcion,{patient:'Panel temporizador · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    await esperarRenovacion(app,'resumen_ordenes');
    const o0=productores('resumen_ordenes');
    const renovado=ok(await http.get(admin,'/api/v1/tablero/ordenes/resumen'));
    assert.equal(productores('resumen_ordenes')-o0,0,'el lector recibe la foto renovada sin producir');
    assert.ok(renovado.calculado_en>antes.calculado_en);
    assert.equal(renovado.counts.all,antes.counts.all+1,'la foto renovada incluye la orden capturada');
    assert.deepEqual(sinHora(renovado),sinHora(ok(await http2.get(admin,'/api/v1/tablero/ordenes/resumen'))));
    const recepcionVe=ok(await http.get(recepcion,'/api/v1/tablero/ordenes/resumen'));
    assert.equal(recepcionVe.economy_visible,false);assert.equal(recepcionVe.saldo,null,'la foto sin economía es otra');
  }finally{await app.close();await otra.close();}
});

test('panel: el resumen de Producción vence con el reloj aunque nada cambie y el temporizador lo renueva antes',async()=>{
  const app=await createApp({...config,frescura:{...config.frescura,panelMs:1500}},{refrescador:true});
  const http=cliente(app),admin=await sesion('admin');
  try{
    const antes=ok(await http.get(admin,'/api/v1/produccion/resumen'));
    await app.refrescadorLecturas.esperar();
    const p0=productores('resumen_produccion');
    const limite=Date.now()+5000;
    while(productores('resumen_produccion')===p0&&Date.now()<limite)await new Promise(r=>setTimeout(r,50));
    assert.ok(productores('resumen_produccion')-p0>=1,'sin escrituras, el refrescador lo recalcula al vencer su minuto');
    await app.refrescadorLecturas.esperar();
    const p1=productores('resumen_produccion');
    const renovado=ok(await http.get(admin,'/api/v1/produccion/resumen'));
    assert.equal(productores('resumen_produccion')-p1,0,'el lector no produce');
    assert.ok(renovado.calculado_en>antes.calculado_en);
  }finally{await app.close();}
});

// LIS-30: con la foto vencida y el refrescador de lecturas ocupado en otras cachés (reserva tomada), el lector calcula en vez de
// esperar hasta 10 s, y los lectores simultáneos comparten ese cálculo.
test('panel: con la foto vencida y una reserva pendiente, el resumen de Producción se calcula una vez sin esperar',async()=>{
  // Sin refrescador de lecturas nadie renueva la foto ni libera la reserva: es el refrescador ocupado, a voluntad.
  const app=await createApp({...config,frescura:{...config.frescura,panelMs:1000}},{refrescador:true,refrescadorLecturas:false});
  const http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  const lectura=app.lecturasRefrescables.find(l=>l.nombre==='resumen_produccion');
  try{
    assert.ok(lectura,'el resumen es una lectura refrescable');
    const antes=ok(await http.get(admin,'/api/v1/produccion/resumen'));
    await capturarOrden(http,recepcion,{patient:'Panel sin espera · SINTÉTICO'});
    await app.refrescador.esperar();
    await new Promise(r=>setTimeout(r,1100));
    lectura.reservar();
    const c0=estadisticasCache().resumen_produccion;
    const leidos=(await Promise.all(Array.from({length:5},()=>http.get(admin,'/api/v1/produccion/resumen')))).map(r=>ok(r));
    const c1=estadisticasCache().resumen_produccion;
    assert.equal(c1.esperas_reserva-c0.esperas_reserva,0,'ningún lector espera la reserva');
    assert.equal(c1.productores-c0.productores,1,'los cinco comparten un cálculo');
    assert.equal(c1.calculos_propios-c0.calculos_propios,0);
    for(const r of leidos)assert.ok(r.calculado_en>antes.calculado_en,'la respuesta no es la foto vencida');
    assert.equal(lectura.reservas,1,'la reserva seguía tomada');
  }finally{lectura?.liberarReserva(Infinity);await app.close();}
});

// Reportes (15 min): Rentabilidad sirve la foto tras una escritura; «Actualizar» devuelve lo mismo que otra aplicación.
test('reportes: Rentabilidad sirve la misma foto tras una captura; «Actualizar» calcula lo mismo que otra aplicación',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion'),otra=await nuevaApp(),http2=cliente(otra);
  try{
    const foto=ok(await http.get(admin,'/api/v1/finanzas/rentabilidad/ordenes'));
    assert.match(foto.calculado_en,/^\d{4}-\d{2}-\d{2}T/);
    const p0=productores('rentabilidad');
    await capturarOrden(http,recepcion,{patient:'Reporte frescura · SINTÉTICO'});
    assert.deepEqual(ok(await http.get(admin,'/api/v1/finanzas/rentabilidad/ordenes')),foto,'misma foto, con su misma hora');
    assert.equal(productores('rentabilidad')-p0,0,'el lector no recalcula');
    const exacta=ok(await http.get(admin,'/api/v1/finanzas/rentabilidad/ordenes?actualizar=1'));
    assert.ok(exacta.calculado_en>=foto.calculado_en);
    assert.deepEqual(sinHora(exacta),sinHora(ok(await http2.get(admin,'/api/v1/finanzas/rentabilidad/ordenes'))));
    assert.equal((await http.get(admin,'/api/v1/finanzas/rentabilidad/ordenes?actualizar=2')).status,400,'solo actualizar=1');
  }finally{await app.close();await otra.close();}
});
