import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
import {estadisticasCache} from '../src/dominio/salud-cache.js';

// P7 opción A, sprint 4a: el refrescador de lecturas (extensión de D-A5b) produce tras un COMMIT con marca las claves
// recientes de consumo por UP, diferencias y auditoría de inventario; los lectores siguientes aciertan sin producir.
const de=nombre=>{const t=estadisticasCache()[nombre]??{productores:0,hit:0,wait:0};return {productores:t.productores,hit:t.hit,wait:t.wait};};
const delta=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,b[k]-a[k]]));
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
// Diferencias acotada a una orden propia: en la suite completa la base compartida contiene un evento de orden malformado y
// en cuarentena (nucleo-piloto-r3, R3-G3) con el que la lista sin filtros responde 500 (hallazgo previo, registrado en el
// informe del sprint 4a); esta prueba no depende de lo que dejen otras.
const diferenciasDe=orden=>`/api/v1/inventario/diferencias?order_id=${orden.orderId}`;

test('tras una captura, el refrescador produce consumo y diferencias recientes y los lectores aciertan',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    assert.ok(app.refrescadorLecturas?.activo,'el refrescador de lecturas arranca con el del tablero');
    const nombres=app.lecturasRefrescables.map(l=>l.nombre).sort();
    assert.deepEqual(nombres,['auditoria_inventario','consumo','corte_ordenes','diferencias','salud']);
    // Lecturas que dejan claves recientes.
    const propia=await capturarOrden(http,recepcion,{patient:'Diferencias propias · SINTÉTICO'});
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    ok(await http.get(admin,diferenciasDe(propia)));
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const r0=app.refrescadorLecturas.contadores;
    await capturarOrden(http,recepcion,{patient:'Refrescador lecturas · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const r1=app.refrescadorLecturas.contadores;
    assert.ok(r1.refrescos>r0.refrescos,'hubo refresco tras el commit');
    assert.ok(r1.claves-r0.claves>=2,'refrescó al menos consumo y diferencias');
    assert.equal(r1.fallidos,r0.fallidos,'sin refrescos fallidos');
    const c0=de('consumo'),d0=de('diferencias');
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    ok(await http.get(admin,diferenciasDe(propia)));
    assert.equal(delta(c0,de('consumo')).productores,0,'el lector de consumo no produce');
    assert.equal(delta(d0,de('diferencias')).productores,0,'el lector de diferencias no produce');
  }finally{await app.close();}
});

test('la respuesta tras el refresco es la misma que calcularía el lector (consumo y diferencias)',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  const sin=await nuevaApp({refrescador:false}),http2=cliente(sin);
  try{
    const propia=await capturarOrden(http,recepcion,{patient:'Paridad diferencias · SINTÉTICO'});
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));ok(await http.get(admin,diferenciasDe(propia)));
    await capturarOrden(http,recepcion,{patient:'Paridad refresco · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const refrescado=[ok(await http.get(admin,'/api/v1/inventario/consumo-up')),ok(await http.get(admin,diferenciasDe(propia)))];
    // Otra aplicación sin refrescador comparte el proceso y la caché por configuración solo si es la misma; aquí cada
    // aplicación registra sus propias cachés, así que la segunda calcula en la petición.
    const propio=[ok(await http2.get(admin,'/api/v1/inventario/consumo-up')),ok(await http2.get(admin,diferenciasDe(propia)))];
    assert.deepEqual(refrescado,propio);
  }finally{await app.close();await sin.close();}
});

test('sin lecturas recientes el refrescador solo produce la semilla de arranque y libera la reserva',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),recepcion=await sesion('recepcion');
  try{
    const r0=app.refrescadorLecturas.contadores;
    await capturarOrden(http,recepcion,{patient:'Sin recientes · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const r1=app.refrescadorLecturas.contadores;
    // Solo la semilla de arranque (auditoría de inventario, vigente diez minutos desde el arranque); nada más.
    assert.ok(r1.claves-r0.claves<=1,'solo la semilla de arranque');
    assert.ok(app.lecturasRefrescables.every(l=>l.reservas===0),'ninguna reserva queda tomada');
  }finally{await app.close();}
});

test('corte de Órdenes: tras una captura el refrescador produce el corte reciente y el siguiente corte no produce',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    const antes=ok(await http.post(admin,'/api/v1/tablero/ordenes/consultas',{}),201);
    await capturarOrden(http,recepcion,{patient:'Corte órdenes refresco · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const o0=de('corte_ordenes');
    const despues=ok(await http.post(admin,'/api/v1/tablero/ordenes/consultas',{}),201);
    assert.equal(delta(o0,de('corte_ordenes')).productores,0,'el corte siguiente no produce');
    const total=async id=>ok(await http.get(admin,`/api/v1/tablero/ordenes?consulta_id=${id}&limit=1`)).total;
    assert.equal(await total(despues.consulta_id),await total(antes.consulta_id)+1,'el corte refrescado incluye la orden nueva');
  }finally{await app.close();}
});

test('arranque: la auditoría de inventario sembrada se produce antes del primer lector de Salud',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin');
  try{
    const a0=de('auditoria_inventario');
    await app.refrescadorLecturas.calentar();
    const a1=de('auditoria_inventario');
    assert.ok(a1.productores-a0.productores<=1,'a lo sumo un productor de arranque');
    ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    assert.equal(delta(a1,de('auditoria_inventario')).productores,0,'Salud reutiliza la auditoría de arranque');
  }finally{await app.close();}
});

test('Salud: tras una captura el refrescador produce la Salud reciente y el lector siguiente no produce; mismo resultado',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  const sin=await nuevaApp({refrescador:false}),http2=cliente(sin);
  try{
    ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    await capturarOrden(http,recepcion,{patient:'Salud refresco · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    assert.equal(app.refrescadorLecturas.contadores.fallidos,0,'el refresco de Salud no falla');
    const s0=de('salud');
    const refrescada=ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    assert.equal(delta(s0,de('salud')).productores,0,'el lector de Salud no produce');
    const propia=ok(await http2.get(admin,'/api/v1/inteligencia/salud'));
    const sinHora=x=>JSON.parse(JSON.stringify(x,(k,v)=>['generado','generated_at','ahora','at','corte'].includes(k)?undefined:v));
    assert.deepEqual(sinHora(refrescada),sinHora(propia));
  }finally{await app.close();await sin.close();}
});

test('arranque: los cortes por defecto de Órdenes y Consumo quedan calientes y el primer corte no produce',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin');
  try{
    await app.refrescadorLecturas.calentar();
    assert.equal(app.refrescadorLecturas.contadores.fallidos,0,'los calentadores no fallan');
    const o0=de('corte_ordenes'),c0=de('consumo');
    ok(await http.post(admin,'/api/v1/tablero/ordenes/consultas',{}),201);
    ok(await http.post(admin,'/api/v1/inventario/consumo-up/lista/consultas',{}),201);
    assert.equal(delta(o0,de('corte_ordenes')).productores,0,'el primer corte de Órdenes acierta');
    assert.equal(delta(c0,de('consumo')).productores,0,'el primer corte de Consumo acierta');
  }finally{await app.close();}
});

// Puerta diurna (2026-10-15, extensión de D-A5c a las lecturas): la lista de consumo vence cuando una UP entregada sale
// de la ventana de N días. El refrescador de lecturas la reconstruye en esa frontera y el lector siguiente no produce.
// Una UP entregada está cerrada (guard_production_unit); la prueba mueve su entrega con el guardián suspendido solo
// dentro de esa transacción del propietario.
const moverEntrega=async(id,expresion,params=[])=>{
  const c=await owner.connect();
  try{
    await c.query('BEGIN');await c.query('ALTER TABLE public.production_units DISABLE TRIGGER guard_production_unit');
    await c.query(`UPDATE production_units SET delivered_at=${expresion} WHERE laboratory_id=$1 AND id=$2`,[config.labId,id,...params]);
    await c.query('ALTER TABLE public.production_units ENABLE TRIGGER guard_production_unit');await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
};
test('frontera de la ventana de entregadas: el refrescador reconstruye consumo al vencer y el lector siguiente acierta',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin');
  const unit=(await owner.query("SELECT id,delivered_at FROM production_units WHERE laboratory_id=$1 AND status='entregada' AND delivered_at IS NOT NULL ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];
  assert.ok(unit,'hay una UP entregada en las semillas');
  try{
    // Sale de la ventana de 30 días dentro de ~1,5 s; la escritura directa deja marca sin aviso en proceso.
    await moverEntrega(unit.id,"now()-interval '30 days'+interval '1500 milliseconds'");
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    await app.refrescadorLecturas.esperar();
    const r0=app.refrescadorLecturas.contadores;
    await new Promise(r=>setTimeout(r,2500));await app.refrescadorLecturas.esperar();
    const r1=app.refrescadorLecturas.contadores;
    assert.ok(r1.fronteras_programadas-r0.fronteras_programadas>=1,'disparó en la frontera');
    assert.equal(r1.fronteras-r0.fronteras,1,'un refresco de frontera');
    assert.equal(r1.fallidos,r0.fallidos,'sin refrescos fallidos');
    const c0=de('consumo');
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    assert.equal(delta(c0,de('consumo')).productores,0,'el lector tras la frontera no produce');
  }finally{
    await moverEntrega(unit.id,'$3',[unit.delivered_at]);
    await app.close();
  }
});
