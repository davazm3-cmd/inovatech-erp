import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
import {createApp} from '../src/app.js';
import {estadisticasCache,cachesConFrescura} from '../src/dominio/salud-cache.js';

// LIS-30 (David, 2026-11-20): Órdenes, Tablero de producción, Consumo UP y Diferencias pueden mostrar datos de hasta 30 s,
// como tope; quien hizo el cambio lo ve de inmediato en su sesión (LIS-30a). El panel sigue en 60 s (LIS-30b).
after(()=>owner.end());
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
const cuenta=(nombre,k)=>estadisticasCache()[nombre]?.[k]??0;
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// El cursor de página lleva el id de su corte; lo demás debe coincidir.
const sinCorte=({operation_id:_o,consulta_id:_c,corte:_t,expires_at:_e,calculado_en:_h,next_cursor:c,...resto})=>({...resto,hay_siguiente:Boolean(c)});

// Cada lista: su caché, cómo la lee la pantalla (corte + primera página, o GET) y su conteo de filas.
const LISTAS=[
  {cache:'corte_ordenes',async leer(http,s){
    const r=ok(await http.post(s,'/api/v1/tablero/ordenes/consultas',{}),201);
    return {calculado_en:r.calculado_en,pagina:ok(await http.get(s,`/api/v1/tablero/ordenes?consulta_id=${r.consulta_id}&limit=50`))};}},
  {cache:'tablero',async leer(http,s){
    const r=ok(await http.post(s,'/api/v1/produccion/tablero/consultas',{}),201);
    return {calculado_en:r.calculado_en,pagina:ok(await http.get(s,`/api/v1/produccion/tablero?consulta_id=${r.consulta_id}&limit=50`))};}},
  {cache:'consumo',async leer(http,s){
    const r=ok(await http.post(s,'/api/v1/inventario/consumo-up/lista/consultas',{}),201);
    return {calculado_en:r.calculado_en,pagina:ok(await http.get(s,`/api/v1/inventario/consumo-up/lista?consulta_id=${r.consulta_id}&limit=50`))};}},
  {cache:'diferencias',async leer(http,s){
    const r=ok(await http.get(s,'/api/v1/inventario/diferencias'));
    return {calculado_en:r.calculado_en,pagina:r};}},
];
const totalOrdenes=l=>l.pagina.counts?.all;
// El tablero presenta la foto con el reloj del segundo de cada petición (now, etaTs, bufferH, riesgo de plazo): dos lecturas
// de la misma foto en segundos distintos difieren en eso. Lo que viene de la foto son las filas y su conteo.
const deLaFoto=(cache,pagina)=>cache==='tablero'
  ?{filas:pagina.items.map(({id,uuid,revision,station,status})=>({id,uuid,revision,station,status})),counts:pagina.summary?.counts,
    economyVisible:pagina.economyVisible,costsVisible:pagina.costsVisible}
  :sinCorte(pagina);

test('frescura de listas: 30 s por omisión y la lista fija de cachés que no son exactas',()=>{
  assert.equal(config.frescura.listasMs,30_000);
  assert.equal(config.frescura.panelMs,60_000,'LIS-30b: el panel sigue en 60 s');
  // Agregar o quitar una lectura con atraso exige cambiar esta lista a propósito (las demás pantallas siguen exactas).
  return nuevaApp().then(async app=>{try{
    assert.deepEqual(cachesConFrescura(),{
      auditoria_inventario:{frescura_ms:900_000,de_lista:false},
      consumo:{frescura_ms:30_000,de_lista:true},
      corte_ordenes:{frescura_ms:30_000,de_lista:true},
      diferencias:{frescura_ms:30_000,de_lista:true},
      rentabilidad:{frescura_ms:900_000,de_lista:false},
      resumen_ordenes:{frescura_ms:60_000,de_lista:false},
      resumen_produccion:{frescura_ms:60_000,de_lista:false},
      salud:{frescura_ms:900_000,de_lista:false},
      tablero:{frescura_ms:30_000,de_lista:true},
    });
  }finally{await app.close();}});
});

test('frescura de listas: tras una captura, quien no escribió recibe la foto de las cuatro listas y el autor la lectura exacta',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    const antes={};
    for(const l of LISTAS){antes[l.cache]=await l.leer(http,admin);assert.match(antes[l.cache].calculado_en,ISO,l.cache);}
    assert.ok(totalOrdenes(antes.corte_ordenes)>0,'la semilla tiene órdenes');
    const ordenesAutor=await LISTAS[0].leer(http,recepcion);
    await capturarOrden(http,recepcion,{patient:'Listas 30 s · SINTÉTICO'});
    for(const l of LISTAS){
      const f0=cuenta(l.cache,'frescura'),p0=cuenta(l.cache,'productores');
      const despues=await l.leer(http,admin);
      assert.equal(cuenta(l.cache,'frescura')-f0,1,`${l.cache}: la lectura sale de la foto`);
      assert.equal(cuenta(l.cache,'productores')-p0,0,`${l.cache}: sin recalcular en la petición`);
      assert.equal(despues.calculado_en,antes[l.cache].calculado_en,`${l.cache}: la hora es la de la foto`);
      assert.deepEqual(deLaFoto(l.cache,despues.pagina),deLaFoto(l.cache,antes[l.cache].pagina),`${l.cache}: la foto es la misma lectura`);
    }
    assert.equal(totalOrdenes(await LISTAS[0].leer(http,admin)),totalOrdenes(antes.corte_ordenes),'quien no escribió aún no ve la orden');
    // El autor, en esta sesión y en otra (otra pestaña u otro dispositivo), lee exacto y ve su orden.
    const f0=cuenta('corte_ordenes','frescura');
    for(const s of [recepcion,await sesion('recepcion')]){
      const propia=await LISTAS[0].leer(http,s);
      assert.equal(totalOrdenes(propia),totalOrdenes(ordenesAutor)+1,'el autor ve su orden');
      assert.ok(propia.calculado_en>ordenesAutor.calculado_en);
    }
    assert.equal(cuenta('corte_ordenes','frescura')-f0,0,'el autor no recibe la foto');
  }finally{await app.close();}
});

test('frescura de listas: quien recibe un 409 lee exactas las cuatro listas (su pantalla relee para ver lo que cambió)',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    const antes={};
    for(const l of LISTAS)antes[l.cache]=await l.leer(http,admin);
    await capturarOrden(http,recepcion,{patient:'Listas 30 s 409 · SINTÉTICO'});
    // Revisión vieja: el comando se rechaza con 409 y no escribe nada.
    const [u]=(await owner.query(`SELECT id,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' ORDER BY unit_number LIMIT 1`,
      [config.labId])).rows;
    const r=await http.post(admin,`/api/v1/produccion/unidades/${u.id}/inicio`,{expected_revision:String(BigInt(u.revision)+100n)});
    assert.equal(r.status,409,JSON.stringify(r.body));
    for(const l of LISTAS){
      const f0=cuenta(l.cache,'frescura');
      const propia=await l.leer(http,admin);
      assert.equal(cuenta(l.cache,'frescura')-f0,0,`${l.cache}: tras el 409 no recibe la foto`);
      assert.ok(propia.calculado_en>antes[l.cache].calculado_en,`${l.cache}: la lectura es posterior a la foto`);
    }
    assert.equal(totalOrdenes(await LISTAS[0].leer(http,admin)),totalOrdenes(antes.corte_ordenes)+1,'ve la orden que capturó la otra sesión');
  }finally{await app.close();}
});

test('frescura de listas: la foto no cruza facetas: quien no ve economía ni costos recibe su propia foto, igual a su lectura exacta',async()=>{
  // STRIDE I (DTO por contexto): la foto que calculó Administración (con economía y costos) no se sirve a otro rol. Cada
  // actor recibe la foto de su clave, igual a lo que leería exacto en una aplicación sin caché.
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  const otra=await nuevaApp(),http2=cliente(otra);
  try{
    for(const l of LISTAS)await l.leer(http,admin);
    for(const [perfil,listas] of [['recepcion',['corte_ordenes']],['tecnico',['tablero','consumo','diferencias']]]){
      const s=await sesion(perfil);
      for(const l of LISTAS.filter(x=>listas.includes(x.cache))){
        await l.leer(http,s);
        const f0=cuenta(l.cache,'frescura');
        const foto=await l.leer(http,s);
        assert.equal(cuenta(l.cache,'frescura')-f0,1,`${perfil} ${l.cache}: la segunda lectura sale de su foto`);
        const exacta=await l.leer(http2,s);
        assert.deepEqual(deLaFoto(l.cache,foto.pagina),deLaFoto(l.cache,exacta.pagina),`${perfil} ${l.cache}: su foto es su lectura exacta`);
      }
    }
    const ordenes=await LISTAS[0].leer(http,await sesion('recepcion'));
    assert.equal(ordenes.pagina.economy_visible,false,'recepción no ve economía en la foto');
  }finally{await otra.close();await app.close();}
});

test('frescura de listas: pasado el atraso la lectura es exacta e igual a la de una aplicación sin caché previa',async()=>{
  const app=await createApp({...config,frescura:{...config.frescura,listasMs:1500}}),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    for(const l of LISTAS)await l.leer(http,admin);
    const antes=totalOrdenes(await LISTAS[0].leer(http,admin));
    await capturarOrden(http,recepcion,{patient:'Listas 30 s vencida · SINTÉTICO'});
    await new Promise(r=>setTimeout(r,1600));
    const otra=await nuevaApp(),http2=cliente(otra);
    try{
      for(const l of LISTAS){
        const f0=cuenta(l.cache,'frescura');
        const vencida=await l.leer(http,admin);
        assert.equal(cuenta(l.cache,'frescura')-f0,0,`${l.cache}: con la foto vencida no se sirve`);
        const exacta=await l.leer(http2,admin);
        if(l.cache==='tablero'){
          // El modelo del tablero usa el reloj de cada lector (SLA, «hoy»): se comparan las filas y el resumen.
          assert.ok(vencida.pagina.items?.length>0&&vencida.pagina.items.every(u=>u.id),'el tablero tiene filas con id');
          assert.deepEqual(vencida.pagina.items.map(u=>u.id),exacta.pagina.items.map(u=>u.id),l.cache);
          assert.deepEqual(vencida.pagina.summary?.counts,exacta.pagina.summary?.counts,l.cache);
        }else assert.deepEqual(sinCorte(vencida.pagina),sinCorte(exacta.pagina),`${l.cache}: igual a la lectura exacta`);
      }
      assert.equal(totalOrdenes(await LISTAS[0].leer(http,admin)),antes+1,'pasado el atraso, todos ven la orden');
    }finally{await otra.close();}
  }finally{await app.close();}
});

test('frescura de listas: los formularios de Consumo (GET /consumo-up) y el resumen del panel no reciben la foto de lista',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    await LISTAS[2].leer(http,admin);
    await capturarOrden(http,recepcion,{patient:'Listas 30 s formulario · SINTÉTICO'});
    const f0=cuenta('consumo','frescura'),t0=cuenta('tablero','frescura');
    ok(await http.get(admin,'/api/v1/inventario/consumo-up'));
    ok(await http.get(admin,'/api/v1/produccion/resumen?actualizar=1'));
    assert.equal(cuenta('consumo','frescura')-f0,0,'el GET de los formularios es exacto');
    assert.equal(cuenta('tablero','frescura')-t0,0,'el resumen lee la preparación exacta');
  }finally{await app.close();}
});
