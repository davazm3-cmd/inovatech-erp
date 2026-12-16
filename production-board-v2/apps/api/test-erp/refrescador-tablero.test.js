import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,nuevaAppListasSinAtraso,cliente,sesion,capturarOrden,aprobarOrden,USERS} from './helpers.js';
import {estadisticasCache} from '../src/dominio/salud-cache.js';
import {estadisticasHistorialParalelo} from '../src/dominio/tablero-produccion.js';

const tablero=()=>{const t=estadisticasCache().tablero??{productores:0,hit:0,wait:0,miss:{},fallback:{}};return {productores:t.productores,hit:t.hit,wait:t.wait,esperas_reserva:t.esperas_reserva??0};};
// Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. El cambio que mueve las lecturas es el de la aprobación real del
// tablero (comando con marca que emite la demanda), no el alta heredada, que ya no escribe inventario.
const delta=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,b[k]-a[k]]));
// Lectura exacta («Actualizar» del panel): el resumen sirve una foto de hasta 1 min (P7 frescura); estas pruebas miden el
// tablero, que sigue exacto, así que leen por el camino que lo consulta.
const leer=(http,s,n)=>Promise.all(Array.from({length:n},()=>http.get(s,'/api/v1/produccion/resumen?actualizar=1')));

// P7 opción A, sprint 1: con el refrescador encendido, tras un COMMIT con marca hay exactamente un productor del tablero
// (el refrescador, con la instantánea posterior al COMMIT) y ningún lector produce dentro de su petición.
test('una marca, un productor: el refrescador reconstruye al confirmar y los lectores posteriores aciertan',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  try{
    assert.ok(app.refrescador?.activo,'el refrescador está encendido por la opción');
    const calentar=await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');assert.equal(calentar.status,200);
    // Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. La orden se captura antes de medir; el comando con marca
    // que se mide es la aprobación del tablero.
    const o1=await capturarOrden(http,recepcion,{patient:'Refrescador 1 · SINTÉTICO',emitirEvento:false});
    await app.refrescador.esperar();
    const calentar2=await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');assert.equal(calentar2.status,200);
    const antes=tablero(),refrescosAntes=app.refrescador.contadores.refrescos,paraleloAntes=estadisticasHistorialParalelo();
    await aprobarOrden(http,await sesion('coordinador'),o1.orderId);
    await app.refrescador.esperar();
    assert.equal(app.refrescador.contadores.refrescos-refrescosAntes,1,'un refresco por el commit');
    // Etapa C de LIS-30: el refrescador lee el historial en la conexión auxiliar, con la misma instantánea.
    const paralelo=estadisticasHistorialParalelo();
    assert.equal(paralelo.paralelo-paraleloAntes.paralelo,1,'el refresco leyó el historial en paralelo');
    assert.equal(paralelo.serie-paraleloAntes.serie,0,'y no en serie');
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
    await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');
    // Decisión 35 (David, 2026-10-21): la demanda nace al aprobar; se mide la aprobación del tablero, no la captura.
    const o2=await capturarOrden(http,recepcion,{patient:'Refrescador 2 · SINTÉTICO',emitirEvento:false});
    await app.refrescador.esperar();
    await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');
    const antes=tablero();
    // La aprobación responde después de su COMMIT y del aviso al refrescador: las lecturas siguientes ven la marca.
    await aprobarOrden(http,await sesion('coordinador'),o2.orderId);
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
    await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');await app.refrescador.esperar();
    const antes=tablero(),r0=app.refrescador.contadores;
    // Sin el evento heredado que el ayudante escribe directo en la base (decisión 35, como las pruebas anteriores): esa
    // escritura deja marca sin aviso en proceso y, si el refresco tomó su instantánea antes, el primer lector producía
    // (intermitente 2026-11-23). Los dos comandos con marca medidos son las altas.
    await Promise.all([capturarOrden(http,recepcion,{patient:'Solapada A · SINTÉTICO',emitirEvento:false}),
      capturarOrden(http,recepcion,{patient:'Solapada B · SINTÉTICO',emitirEvento:false})]);
    await app.refrescador.esperar();
    const r1=app.refrescador.contadores;
    const refrescos=r1.refrescos-r0.refrescos;
    assert.ok(refrescos>=1&&refrescos<=2,'coalescencia: uno en curso y a lo sumo uno pendiente');
    // Si la instantánea del primer refresco ya vio los dos COMMIT, el segundo encuentra la entrada vigente y no produce.
    const trasRefrescos=tablero(),d=delta(antes,trasRefrescos);
    assert.ok(d.productores>=1&&d.productores<=refrescos,'todos los productores son refrescos');
    const lecturas=await leer(http,admin,10);
    assert.ok(lecturas.every(r=>r.status===200));
    assert.equal(delta(trasRefrescos,tablero()).productores,0,'los lectores aciertan tras el último commit');
  }finally{await app.close();}
});

test('sin refrescador, el primer lector tras la marca sigue siendo el único productor',async()=>{
  const app=await nuevaApp(),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  try{
    assert.equal(app.refrescador,undefined);
    await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');
    const antes=tablero();
    await capturarOrden(http,recepcion,{patient:'Sin refrescador · SINTÉTICO'});
    const lecturas=await leer(http,admin,20);
    assert.ok(lecturas.every(r=>r.status===200));
    const d=delta(antes,tablero());
    assert.equal(d.productores,1,'un solo productor entre veinte lectores simultáneos');
  }finally{await app.close();}
});

// D-A5c: la caducidad de la versión en una frontera temporal la reconstruye el refrescador, no el primer lector. La frontera
// que queda es la hora en punto (y medianoche): el historial (2026-12-07) y las entregadas (David, 2026-12-15) son de días
// completos, así que un evento o una entrega que cumple 30 días ya no vence la preparación.
const moverEntrega=async(id,expresion,params=[])=>{
  const c=await owner.connect();
  try{
    await c.query('BEGIN');await c.query('ALTER TABLE public.production_units DISABLE TRIGGER guard_production_unit');
    await c.query(`UPDATE production_units SET delivered_at=${expresion} WHERE laboratory_id=$1 AND id=$2`,[config.labId,id,...params]);
    await c.query('ALTER TABLE public.production_units ENABLE TRIGGER guard_production_unit');await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
};
test('una entrega o un evento que cumple 30 días no es frontera; la hora en punto sí, y el refrescador la atiende',async()=>{
  // Cuenta aciertos exactos de la preparación; la foto de lista (LIS-30) los contaría aparte: listas sin atraso (helpers.js).
  const app=await nuevaAppListasSinAtraso({refrescador:true}),http=cliente(app),admin=await sesion('admin');
  const entregada=(await owner.query("SELECT id,delivered_at FROM production_units WHERE laboratory_id=$1 AND status='entregada' AND delivered_at IS NOT NULL ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];
  assert.ok(entregada,'hay una UP entregada en las semillas');
  try {
    // Solo cortes del tablero: el resumen del panel dejaría una foto que el refrescador de lecturas renueva por su cuenta
    // (y lee el tablero) en el mismo intervalo, y sus aciertos se mezclarían con los de los lectores medidos.
    const corte=()=>http.post(admin,'/api/v1/produccion/tablero/consultas',{});
    assert.equal((await corte()).status,201);await app.refrescador.esperar();
    // Un evento de estación que sale de la ventana de 30 días en ~1,5 s ya no vence la preparación.
    const unit=(await owner.query("SELECT id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];
    assert.ok(unit);
    await owner.query(`INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,at,actor_id)
      SELECT $1,gen_random_uuid(),$2,coalesce(max(seq),0)+1,'entrada',now()-interval '30 days'+interval '1500 milliseconds',$3
      FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2`,[config.labId,unit.id,USERS.admin]);
    assert.equal((await corte()).status,201);
    const e0=app.refrescador.contadores;
    await new Promise(r=>setTimeout(r,2500));await app.refrescador.esperar();
    const e1=app.refrescador.contadores;
    assert.equal(e1.fronteras_programadas-e0.fronteras_programadas,0,'la salida de un evento de la ventana no dispara frontera');
    // Tampoco una entrega que cumple 30 días en ~1,5 s: sigue en el tablero hasta que termina el día.
    await moverEntrega(entregada.id,"now()-interval '30 days'+interval '1500 milliseconds'");
    // La escritura directa deja marca sin aviso en proceso: este lector produce la versión nueva.
    assert.equal((await corte()).status,201);
    const r0=app.refrescador.contadores;
    await new Promise(r=>setTimeout(r,2500));await app.refrescador.esperar();
    const r1=app.refrescador.contadores;
    assert.equal(r1.fronteras_programadas-r0.fronteras_programadas,0,'la entrega que cumple 30 días no dispara frontera');
    assert.equal(r1.refrescos-r0.refrescos,0,'ni refresco');
    const antes=tablero();
    // Cortes del tablero (exacto): cada uno lee la preparación; el resumen del panel la compartiría en una sola foto. Uno tras
    // otro: cinco cortes simultáneos del mismo actor chocan al recortar sus tres cortes guardados (40001) y se repiten, y cada
    // repetición volvería a leer la preparación.
    for(let i=0;i<5;i++){const r=await corte();assert.equal(r.status,201,JSON.stringify(r.body));}
    const d=delta(antes,tablero());
    assert.equal(d.productores,0,'ningún lector produce: la preparación sigue vigente');
    assert.equal(d.hit,5,JSON.stringify(d));
    // La hora en punto sí: con el reloj de Node a 1 s de ella al producir, el temporizador dispara y el refrescador la atiende.
    const real=Date.now,{falta}=(await owner.query(`SELECT (extract(epoch FROM date_trunc('hour',now())+interval '1 hour'-now())*1000)::float8 AS falta`)).rows[0];
    const f0=app.refrescador.contadores;
    try{
      Date.now=()=>real()+falta-1000;
      await owner.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=(SELECT order_id FROM production_units WHERE laboratory_id=$1 AND id=$2)',[config.labId,unit.id]);
      assert.equal((await corte()).status,201);
    }finally{Date.now=real;}
    await new Promise(r=>setTimeout(r,1500));await app.refrescador.esperar();
    const f1=app.refrescador.contadores;
    assert.ok(f1.fronteras_programadas-f0.fronteras_programadas>=1,'la hora en punto dispara la frontera');
    assert.ok(f1.refrescos-f0.refrescos>=1,'y el refrescador la atiende');
  } finally { await moverEntrega(entregada.id,'$3',[entregada.delivered_at]);await app.close(); }
});

// Sprint 3 (arranque): calentar() produce la preparación antes del primer lector; el primer Resumen tras arrancar acierta.
test('arranque: calentar produce la preparación y el primer lector no produce',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin');
  try {
    const r0=app.refrescador.contadores;
    await app.refrescador.calentar();
    assert.equal(app.refrescador.contadores.refrescos-r0.refrescos,1,'un refresco de arranque');
    const antes=tablero();
    const r=await http.get(admin,'/api/v1/produccion/resumen?actualizar=1');assert.equal(r.status,200);
    assert.equal(delta(antes,tablero()).productores,0,'el primer lector acierta');
  } finally { await app.close(); }
});

// Plan P7 de uso real §6.1: con un año de datos el calentamiento pasa de los 10 s con que Fastify corta onReady. Más allá del
// tope la API queda lista y el calentamiento termina en segundo plano.
test('arranque: un calentamiento más largo que el tope no impide arrancar y termina en segundo plano',async()=>{
  const lineas=[],lento=()=>new Promise(r=>setTimeout(r,1500));
  const app=await nuevaApp({refrescador:{antesDeRefrescar:lento},refrescadorLecturas:false,calentarConexiones:true,
    topeCalentamientoMs:200,registro:l=>lineas.push(l)});
  try {
    const t0=performance.now();await app.ready();
    assert.ok(performance.now()-t0<1500,`lista en ${Math.round(performance.now()-t0)} ms, antes que el calentamiento`);
    assert.ok(lineas.some(l=>l.evento==='lecturas_calientes_segundo_plano'&&l.tope_ms===200),JSON.stringify(lineas));
    assert.ok(!lineas.some(l=>l.evento==='lecturas_calientes'),'el calentamiento sigue en curso');
    for(let i=0;i<50&&!lineas.some(l=>l.evento==='lecturas_calientes');i++)await new Promise(r=>setTimeout(r,100));
    assert.ok(lineas.some(l=>l.evento==='lecturas_calientes'),'termina en segundo plano');
    assert.ok(!lineas.some(l=>l.evento==='lecturas_calientes_fallo'),JSON.stringify(lineas));
  } finally { await app.close(); }
});

// Sprint 3: con cortes recientes, el refrescador deja construida y serializada la versión de la generación nueva; el
// primer corte de esa generación la reutiliza (misma versión, sin serializar en su petición).
test('versión precalculada: el refrescador la deja lista y el primer corte de la generación la usa',async()=>{
  const {estadisticasVersiones}=await import('../src/dominio/version-tablero.js');
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try {
    // La aprobación es la que se mide (decisión 35: la demanda nace al aprobar); la captura se asienta antes para no
    // competir con su refresco.
    const o=await capturarOrden(http,recepcion,{patient:'Versión precalculada · SINTÉTICO',emitirEvento:false});
    await app.refrescador.esperar();
    assert.equal((await http.post(admin,'/api/v1/produccion/tablero/consultas',{})).status,201);
    const r0=app.refrescador.contadores,v0=estadisticasVersiones();
    await aprobarOrden(http,await sesion('coordinador'),o.orderId);
    await app.refrescador.esperar();
    const r1=app.refrescador.contadores;
    assert.ok((r1.versiones_precalculadas??0)-(r0.versiones_precalculadas??0)>=1,'precalculó al menos una versión');
    const construidas=estadisticasVersiones().construidas;
    assert.ok(construidas>v0.construidas,'la versión nueva se construyó en el refresco');
    assert.equal((await http.post(admin,'/api/v1/produccion/tablero/consultas',{})).status,201);
    assert.equal(estadisticasVersiones().construidas,construidas,'el corte no construyó otra versión');
  } finally { await app.close(); }
});

// Con escrituras seguidas y sin cortes nuevos, el refrescador no precalcula otra versión (una por tanda de cortes).
test('versión precalculada: sin cortes nuevos, varias escrituras seguidas no precalculan más versiones',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try {
    assert.equal((await http.post(admin,'/api/v1/produccion/tablero/consultas',{})).status,201);
    await capturarOrden(http,recepcion,{patient:'Precálculo 1 · SINTÉTICO'});await app.refrescador.esperar();
    const p1=app.refrescador.contadores.versiones_precalculadas??0;
    for(let i=2;i<=3;i++){await capturarOrden(http,recepcion,{patient:`Precálculo ${i} · SINTÉTICO`});await app.refrescador.esperar();}
    assert.equal(app.refrescador.contadores.versiones_precalculadas??0,p1,'sin cortes nuevos no hay más precálculos');
    assert.equal((await http.post(admin,'/api/v1/produccion/tablero/consultas',{})).status,201);
    await capturarOrden(http,recepcion,{patient:'Precálculo 4 · SINTÉTICO'});await app.refrescador.esperar();
    assert.equal(app.refrescador.contadores.versiones_precalculadas,p1+1,'un corte nuevo habilita un precálculo');
  } finally { await app.close(); }
});
