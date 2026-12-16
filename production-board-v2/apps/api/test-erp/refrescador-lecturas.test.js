import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';
import {createApp} from '../src/app.js';
import {estadisticasCache} from '../src/dominio/salud-cache.js';

// P7 opción A, sprint 4a: el refrescador de lecturas (extensión de D-A5b) produce tras un COMMIT con marca las claves
// recientes de consumo por UP, diferencias y auditoría de inventario; los lectores siguientes aciertan sin producir.
// Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. El cambio que mueve las lecturas es el de la aprobación real del
// tablero (comando con marca que emite la demanda), no el alta heredada, que ya no escribe inventario.
const capturarYAprobar=async(http,recepcion,opciones)=>{
  const o=await capturarOrden(http,recepcion,{...opciones,emitirEvento:false});
  await aprobarOrden(http,await sesion('coordinador'),o.orderId);
  return o;
};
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
    assert.deepEqual(nombres,['auditoria_inventario','consumo','corte_ordenes','diferencias','resumen_ordenes','resumen_produccion','salud']);
    // Lecturas que dejan claves recientes.
    const propia=await capturarOrden(http,recepcion,{patient:'Diferencias propias · SINTÉTICO'});
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    ok(await http.get(admin,diferenciasDe(propia)));
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const r0=app.refrescadorLecturas.contadores;
    await capturarYAprobar(http,recepcion,{patient:'Refrescador lecturas · SINTÉTICO'});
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
    // LIS-30: `calculado_en` de Diferencias es la hora de la foto de cada aplicación, no un dato.
    const sinHora=([consumo,{calculado_en:_h,...dif}])=>[consumo,dif];
    assert.deepEqual(sinHora(refrescado),sinHora(propio));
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
    await capturarYAprobar(http,recepcion,{patient:'Corte órdenes refresco · SINTÉTICO'});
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

// P7 frescura (decisión de David 2026-10-17): Salud ya no se rehace tras cada COMMIT; sirve su foto hasta 15 min.
const sinHora=x=>JSON.parse(JSON.stringify(x,(k,v)=>['generado','generated_at','ahora','at','corte','calculado_en'].includes(k)?undefined:v));
test('Salud: tras una captura sirve la misma foto sin producir; «Actualizar» calcula lo mismo que otra aplicación',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  const sin=await nuevaApp({refrescador:false}),http2=cliente(sin);
  try{
    const foto=ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    assert.match(foto.calculado_en,/^\d{4}-\d{2}-\d{2}T/);
    await app.refrescadorLecturas.esperar();
    const s0=de('salud'),r0=app.refrescadorLecturas.contadores;
    await capturarOrden(http,recepcion,{patient:'Salud frescura · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    assert.equal(app.refrescadorLecturas.contadores.fallidos,r0.fallidos,'sin refrescos fallidos');
    assert.equal(delta(s0,de('salud')).productores,0,'el COMMIT no rehace Salud');
    const servida=ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    assert.equal(delta(s0,de('salud')).productores,0,'el lector de Salud no produce');
    assert.equal(servida.calculado_en,foto.calculado_en,'misma foto');
    const exacta=ok(await http.get(admin,'/api/v1/inteligencia/salud?actualizar=1'));
    assert.ok(exacta.calculado_en>foto.calculado_en,'«Actualizar» toma una foto nueva');
    const propia=ok(await http2.get(admin,'/api/v1/inteligencia/salud'));
    assert.deepEqual(sinHora(exacta),sinHora(propia));
    assert.equal((await http.get(admin,'/api/v1/inteligencia/salud?actualizar=2')).status,400);
  }finally{await app.close();await sin.close();}
});

test('Salud: el refrescador renueva la foto por temporizador antes de que venza, sin esperar a un lector',async()=>{
  // Atraso corto solo en esta aplicación de prueba; el objetivo de renovación es el 75 % del atraso.
  const app=await createApp({...config,frescura:{...config.frescura,reportesMs:2000}},{refrescador:true});
  const http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    const foto=ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    await app.refrescadorLecturas.esperar();const sA=de('salud');
    await capturarOrden(http,recepcion,{patient:'Salud temporizador · SINTÉTICO'});
    await app.refrescador.esperar();await app.refrescadorLecturas.esperar();
    const f0=app.refrescadorLecturas.contadores.fronteras_programadas;
    // Se espera la foto nueva, no el primer disparo: si el temporizador llega cuando la foto aún no cuenta como vencida
    // (reloj de la base por detrás del de Node), el refrescador reintenta a los 500 ms (CI 2026-11-24: la prueba dejaba de
    // esperar en el primer disparo; reproducido adelantando 5 ms el temporizador).
    const limite=Date.now()+5000;
    while(delta(sA,de('salud')).productores===0&&Date.now()<limite)await new Promise(r=>setTimeout(r,50));
    assert.ok(app.refrescadorLecturas.contadores.fronteras_programadas>f0,'el temporizador disparó');
    await app.refrescadorLecturas.esperar();
    const s0=de('salud');
    assert.ok(delta(sA,s0).productores>=1,'el temporizador recalculó la foto tras la captura');
    const renovada=ok(await http.get(admin,'/api/v1/inteligencia/salud'));
    assert.equal(delta(s0,de('salud')).productores,0,'el lector recibe la foto renovada sin producir');
    assert.ok(renovada.calculado_en>foto.calculado_en,'la foto es posterior a la captura');
    assert.equal(app.refrescadorLecturas.contadores.fallidos,0,'sin refrescos fallidos');
  }finally{await app.close();}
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

// Puerta diurna (2026-10-15, extensión de D-A5c a las lecturas): la lista de consumo vence a medianoche, cuando salen las
// UP que cumplieron N días (días completos; David, 2026-12-15). El refrescador de lecturas atiende esa frontera y el lector
// siguiente no produce; una entrega que cumple 30 días a media jornada no es frontera.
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
test('consumo: una entrega que cumple 30 días no es frontera; la medianoche sí, y el refrescador la atiende',async()=>{
  const app=await nuevaApp({refrescador:true}),http=cliente(app),admin=await sesion('admin');
  const unit=(await owner.query("SELECT id,delivered_at FROM production_units WHERE laboratory_id=$1 AND status='entregada' AND delivered_at IS NOT NULL ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];
  assert.ok(unit,'hay una UP entregada en las semillas');
  try{
    // Cumple 30 días dentro de ~1,5 s; la escritura directa deja marca sin aviso en proceso.
    await moverEntrega(unit.id,"now()-interval '30 days'+interval '1500 milliseconds'");
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    await app.refrescadorLecturas.esperar();
    const r0=app.refrescadorLecturas.contadores;
    await new Promise(r=>setTimeout(r,2500));await app.refrescadorLecturas.esperar();
    const r1=app.refrescadorLecturas.contadores;
    assert.equal(r1.fronteras_programadas-r0.fronteras_programadas,0,'la entrega que cumple 30 días no dispara frontera');
    const lista=ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    assert.ok(lista.items.some(u=>u.id===unit.id),'sigue en la lista hasta que termina el día');
    // La medianoche sí: con el reloj de Node a 1 s de ella al leer, el temporizador dispara y el refrescador la atiende.
    const real=Date.now,{falta}=(await owner.query(`SELECT (extract(epoch FROM ((now() AT TIME ZONE $1)::date+1)::timestamp AT TIME ZONE $1)*1000
      -extract(epoch FROM clock_timestamp())*1000)::float8 AS falta`,[config.laboratoryTimezone])).rows[0];
    try{
      Date.now=()=>real()+falta-1000;
      await moverEntrega(unit.id,"now()-interval '29 days'");
      ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
      await new Promise(r=>setTimeout(r,2000));await app.refrescadorLecturas.esperar();
    }finally{Date.now=real;}
    const r2=app.refrescadorLecturas.contadores;
    assert.ok(r2.fronteras_programadas-r1.fronteras_programadas>=1,'disparó en la medianoche');
    assert.ok(r2.fronteras-r1.fronteras>=1,'con su refresco de frontera');
    assert.equal(r2.fallidos,r0.fallidos,'sin refrescos fallidos');
    const c0=de('consumo');
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    assert.equal(delta(c0,de('consumo')).productores,0,'el lector tras la frontera no produce');
  }finally{
    await moverEntrega(unit.id,'$3',[unit.delivered_at]);
    await app.close();
  }
});
