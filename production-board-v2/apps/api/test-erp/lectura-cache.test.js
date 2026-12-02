import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config} from './helpers.js';
import {estadisticasCache,crearCacheLectura,congelarLectura} from '../src/dominio/salud-cache.js';
import {nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
// Con RLS en health_changes, la caché solo reutiliza si la sesión de la conexión trae el laboratorio (`registro_valido` exige
// laboratorio_sesion()): la API lo fija por conexión; las conexiones de esta prueba también. Se fija al abrirla, antes de su primer uso.
owner.on('connect',c=>{c.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]).catch(()=>{});});
const id=randomUUID(),otro=randomUUID(),tercero=randomUUID(),ctx={lab:config.labId,vis:{material:true},filtro:null};
before(async()=>{for(const user of [id,otro,tercero])await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,'Inicial · SINTÉTICO']);});
after(()=>owner.end());
const begin=c=>c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
const leer=async c=>(await c.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0];
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};

test('lecturas equivalentes comparten cálculo y entregan copias independientes',async()=>{
  const a=await owner.connect(),b=await owner.connect(),entered=deferred(),release=deferred();let n=0;
  const cache=crearCacheLectura({calcular:async c=>{n++;entered.resolve();await release.promise;return leer(c);}});
  try{await begin(a);await begin(b);const first=cache(a,ctx);await entered.promise;const second=cache(b,ctx);
    release.resolve();const [x,y]=await Promise.all([first,second]);assert.equal(n,1);assert.deepEqual(x,y);
    x.display_name='Mutado';assert.notEqual(x.display_name,y.display_name);
    await cache(a,{...ctx,vis:{material:false}});assert.equal(n,2,'la visibilidad separa entradas');
    await cache(a,{...ctx,filtro:'otra'});assert.equal(n,3,'el filtro separa entradas');
  }finally{release.resolve();await a.query('ROLLBACK');await b.query('ROLLBACK');a.release();b.release();}
});

test('el límite conserva un productor pendiente para lectores de la misma instantánea',async()=>{
  const clients=await Promise.all(Array.from({length:4},()=>owner.connect()));
  const started=deferred(),release=deferred(),queries=deferred();
  const counts=new Map(),cache=crearCacheLectura({limite:2,calcular:async(_c,q)=>{
    counts.set(q.filtro,(counts.get(q.filtro)??0)+1);
    if(q.filtro==='A')started.resolve();
    await release.promise;
    return {filtro:q.filtro};
  }});
  let versions=0;
  const observed=clients.map(c=>({query:async(...args)=>{
    const result=await c.query(...args);
    if(String(args[0]).includes('pg_current_snapshot()')&&++versions===4)queries.resolve();
    return result;
  }}));
  const calls=[];
  try{
    await Promise.all(clients.map(begin));
    const snapshots=await Promise.all(clients.map(async c=>(await c.query('SELECT pg_current_snapshot()::text AS s')).rows[0].s));
    assert.equal(new Set(snapshots).size,1,'las lecturas comparten exactamente la instantánea RR');
    calls.push(cache(observed[0],{...ctx,filtro:'A'}));await started.promise;
    // Cada lector hace consultas antes de registrarse: B se registra antes de lanzar C para que ocupe el segundo cupo, y el
    // cuarto lector (A) se reinserta al final de la LRU antes de liberar; alRegistrar avisa tras cada registro. Esperar esos
    // avisos, y no un tick, hace deterministas el cupo y la expulsión (fallaban por tiempos en CI).
    const registradoB=deferred(),registrado=deferred();
    calls.push(cache(observed[1],{...ctx,filtro:'B'},undefined,{alRegistrar:()=>registradoB.resolve()}));await registradoB.promise;
    calls.push(cache(observed[2],{...ctx,filtro:'C'}));
    calls.push(cache(observed[3],{...ctx,filtro:'A'},undefined,{alRegistrar:()=>registrado.resolve()}));
    await queries.promise;await registrado.promise;
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(counts.get('A'),1,'la expulsión no inicia otro productor A');
    assert.equal(counts.get('C')??0,0,'una tercera clave espera un cupo pendiente');
    release.resolve();
    assert.deepEqual(await Promise.all(calls),[{filtro:'A'},{filtro:'B'},{filtro:'C'},{filtro:'A'}]);
    await cache(observed[1],{...ctx,filtro:'B'});
    assert.equal(counts.get('B'),2,'el resultado terminado más antiguo se expulsa al llenar el cupo');
  }finally{release.resolve();await Promise.allSettled(calls);await Promise.all(clients.map(c=>c.query('ROLLBACK')));clients.forEach(c=>c.release());}
});

test('una instantánea incompatible calcula aparte aunque la clave tenga un productor pendiente',async()=>{
  const old=await owner.connect(),fresh=await owner.connect(),release=deferred(),firstEntered=deferred(),secondEntered=deferred();
  const empty={lab:randomUUID(),filtro:'igual'},runs=[];
  const cache=crearCacheLectura({limite:1,calcular:async(c)=>{
    runs.push(c);if(runs.length===1)firstEntered.resolve();if(runs.length===2)secondEntered.resolve();
    await release.promise;return {valor:'SINTÉTICO'};
  }});
  const pending=[];
  try{
    await begin(old);const earlier=(await old.query('SELECT pg_current_snapshot()::text AS s')).rows[0].s;
    await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',
      [config.labId,otro,'Instantánea independiente · SINTÉTICO']);
    await begin(fresh);const later=(await fresh.query('SELECT pg_current_snapshot()::text AS s')).rows[0].s;
    assert.notEqual(earlier,later);
    pending.push(cache(fresh,empty));
    await firstEntered.promise;
    pending.push(cache(old,empty));
    await secondEntered.promise;
    assert.equal(runs.length,2,'el lector antiguo no reutiliza datos de una vista futura');
    release.resolve();await Promise.all(pending);
  }finally{release.resolve();await Promise.allSettled(pending);await old.query('ROLLBACK');await fresh.query('ROLLBACK');old.release();fresh.release();}
});

test('un productor fallido libera el cupo y una escritura visible invalida la versión retenida',async()=>{
  const old=await owner.connect(),fresh=await owner.connect();
  let rejectFirst,firstEntered=deferred(),runs=0;
  const gate=new Promise((_resolve,reject)=>{rejectFirst=reject;});
  const cache=crearCacheLectura({limite:1,calcular:async(c,q)=>{
    runs++;
    if(q.filtro==='fallar'){firstEntered.resolve();await gate;}
    return leer(c);
  }});
  try{
    await begin(old);
    const failed=cache(old,{...ctx,filtro:'fallar'}).catch(e=>e);
    await firstEntered.promise;
    const queued=cache(old,{...ctx,filtro:'otra'});
    rejectFirst(new Error('Falla sintética'));
    assert.match((await failed).message,/Falla sintética/);
    await queued;assert.equal(runs,2,'el fallo libera el cupo para la siguiente clave');
    await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',
      [config.labId,id,'Invalidación tras escritura · SINTÉTICO']);
    await begin(fresh);
    assert.equal((await cache(fresh,{...ctx,filtro:'otra'})).display_name,'Invalidación tras escritura · SINTÉTICO');
    assert.equal(runs,3,'la entrada anterior no sirve después del commit');
  }finally{await old.query('ROLLBACK');await fresh.query('ROLLBACK');old.release();fresh.release();}
});

test('las estadísticas de caché cuentan por nombre productores, aciertos, esperas y motivos de fallo',async()=>{
  const nombre='prueba_estadisticas';
  const release=deferred();
  const cache=crearCacheLectura({nombre,limite:2,calcular:async c=>{await release.promise;return leer(c);}});
  const a=await owner.connect(),b=await owner.connect();
  try{
    await begin(a);await begin(b);
    const antes=estadisticasCache()[nombre]??{productores:0,calculos_propios:0,hit:0,wait:0,miss:{},fallback:{}};
    // Determinista (antes dependía de un setImmediate y fallaba en el runner de CI): el segundo lector solo arranca cuando
    // el primero ya registró su productor, y la liberación solo ocurre cuando el segundo ya está esperando.
    const hasta=async(cond,que)=>{for(let i=0;i<500&&!cond();i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(cond(),que);};
    const delta=k=>(estadisticasCache()[nombre]?.[k]??0)-(antes[k]??0);
    const primera=cache(a,ctx);
    await hasta(()=>delta('productores')===1,'el primer lector registra su productor');
    const segunda=cache(b,ctx);
    await hasta(()=>delta('wait')===1,'el segundo lector queda esperando');
    release.resolve();await Promise.all([primera,segunda]);
    await cache(a,ctx);
    const despues=estadisticasCache()[nombre];
    assert.equal(despues.productores-antes.productores,1,'un solo productor para la misma clave');
    assert.equal((despues.miss.empty??0)-(antes.miss.empty??0),1,'el primer fallo es por caché vacía');
    assert.equal(despues.wait-antes.wait,1,'el segundo lector espera al productor');
    assert.equal(despues.hit-antes.hit,1,'el tercer lector acierta');
    assert.equal(despues.calculos_propios-antes.calculos_propios,0,'ni el productor ni la espera son cálculos propios');
    assert.equal(despues.fuente,'global');
    assert.throws(()=>crearCacheLectura({nombre:'Nombre Inválido',calcular:async()=>null}),/Nombre de caché inválido/);
  }finally{release.resolve();await a.query('ROLLBACK');await b.query('ROLLBACK');a.release();b.release();}
});

test('dos cachés globales en la misma transacción comparten la huella de catálogo; otra transacción la vuelve a leer',async()=>{
  const a=await owner.connect();let huellas=0;
  const observado={cliente:a,transaccion:null,query:async(...args)=>{if(String(args[0]).startsWith('WITH tablas AS'))huellas++;return a.query(...args);}};
  const uno=crearCacheLectura({nombre:'huella_uno',calcular:async c=>leer(c)}),dos=crearCacheLectura({nombre:'huella_dos',calcular:async c=>leer(c)});
  try{
    await begin(a);a.transaccion={huellas:new Map()};
    const antes=estadisticasCache().huella_dos?.huella_compartida??0;
    await uno(observado,ctx);await dos(observado,ctx);
    assert.equal(huellas,1,'una sola huella por transacción para dos cachés globales');
    assert.equal((estadisticasCache().huella_dos.huella_compartida)-antes,1);
    delete a.transaccion;await a.query('ROLLBACK');
    await begin(a);
    await uno(observado,ctx);
    assert.equal(huellas,2,'sin estado de transacción cada caché lee su huella');
  }finally{delete a.transaccion;await a.query('ROLLBACK').catch(()=>{});a.release();}
});

test('rollback conserva la entrada; un cambio confirmado obliga a recalcular',async()=>{
  let n=0;const cache=crearCacheLectura({calcular:async c=>{n++;return leer(c);}});
  async function read(){const c=await owner.connect();try{await begin(c);return await cache(c,ctx);}finally{await c.query('ROLLBACK');c.release();}}
  const expected=await read(),writer=await owner.connect();
  try{await writer.query('BEGIN');await writer.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,'Revertido · SINTÉTICO']);await writer.query('ROLLBACK');
    assert.deepEqual(await read(),expected);assert.equal(n,1);
    await writer.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,'Confirmado · SINTÉTICO']);
    assert.equal((await read()).display_name,'Confirmado · SINTÉTICO');assert.equal(n,2);
  }finally{await writer.query('ROLLBACK');writer.release();}
});

test('READ COMMITTED calcula siempre y no comparte una instantánea incoherente',async()=>{
  let n=0;const cache=crearCacheLectura({calcular:async c=>{n++;return leer(c);}}),c=await owner.connect();
  try{await c.query('BEGIN');await cache(c,ctx);await cache(c,ctx);assert.equal(n,2);}
  finally{await c.query('ROLLBACK');c.release();}
});

test('sin horizonte de cambios conserva la inclusión conservadora de instantáneas',async()=>{
  // Contexto vacío del utilitario, sin crear otro laboratorio ni leer datos de
  // negocio: permite probar el token NULL sin borrar marcas ni quitar guardias.
  const empty={lab:randomUUID()},old=await owner.connect(),fresh=await owner.connect();let n=0;
  const cache=crearCacheLectura({calcular:async()=>{n++;return congelarLectura({valor:'catálogo'});}});
  try{
    await begin(old);await old.query('SELECT 1');
    await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,otro,'Frontera de instantánea · SINTÉTICO']);
    await begin(fresh);const current=await cache(fresh,empty);
    assert.deepEqual(await cache(old,empty),current);assert.equal(n,2,'el lector antiguo calcula con su propia vista');
    assert.equal(await cache(fresh,empty),current,'el lector antiguo no sustituye la versión más nueva');
    assert.equal(n,2);
  }finally{for(const c of [old,fresh]){await c.query('ROLLBACK');c.release();}}
});

test('los árboles JSON compartidos son inmutables; Date y Map conservan copias independientes',async()=>{
  const c=await owner.connect(),shared={valor:'SINTÉTICO'},payload=congelarLectura({items:[shared,shared],nullable:null});
  const json=crearCacheLectura({calcular:async()=>payload});
  const special=crearCacheLectura({calcular:async()=>congelarLectura({fecha:new Date('2000-01-01T00:00:00Z'),map:new Map([['clave','inicial']])})});
  try{await begin(c);
    const first=await json(c,ctx),second=await json(c,ctx);
    assert.equal(first,second);assert.equal(first.items[0],first.items[1]);
    assert.throws(()=>{first.items[0].valor='Mutado';},TypeError);
    assert.throws(()=>{first.items.push({});},TypeError);
    const a=await special(c,ctx);a.fecha.setUTCFullYear(2020);a.map.set('clave','Mutado');
    const b=await special(c,ctx);assert.equal(b.fecha.getUTCFullYear(),2000);assert.equal(b.map.get('clave'),'inicial');
  }finally{await c.query('ROLLBACK');c.release();}
});

test('lectores antiguos comparten su versión mientras otra escritura publica una versión nueva',async()=>{
  const a=await owner.connect(),b=await owner.connect(),fresh=await owner.connect();let n=0;
  const cache=crearCacheLectura({limite:4,calcular:async c=>{n++;return leer(c);}});
  try{
    await begin(a);await begin(b);const expected=await cache(a,ctx);await leer(b);
    await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,'Dos versiones · SINTÉTICO']);
    await begin(fresh);assert.equal((await cache(fresh,ctx)).display_name,'Dos versiones · SINTÉTICO');
    assert.deepEqual(await cache(b,ctx),expected);assert.equal(n,2,'el lector antiguo reutiliza su versión sin recalcular');
  }finally{for(const c of [a,b,fresh]){await c.query('ROLLBACK');c.release();}}
});

test('detecta el commit tardío de un xid menor que el último registrado',async()=>{
  const early=await owner.connect(),later=await owner.connect(),reader=await owner.connect();let n=0;
  const cache=crearCacheLectura({calcular:async c=>{n++;return leer(c);}});
  try{await early.query('BEGIN');await early.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,'Commit tardío · SINTÉTICO']);
    await later.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,otro,'Xid posterior · SINTÉTICO']);
    await begin(reader);assert.notEqual((await cache(reader,ctx)).display_name,'Commit tardío · SINTÉTICO');await reader.query('ROLLBACK');
    await early.query('COMMIT');await begin(reader);assert.equal((await cache(reader,ctx)).display_name,'Commit tardío · SINTÉTICO');assert.equal(n,2);
  }finally{for(const c of [early,later,reader]){await c.query('ROLLBACK');c.release();}}
});

test('un lector que termina su comprobación no reemplaza una entrada publicada mientras esperaba',async()=>{
  const early=await owner.connect(),later=await owner.connect(),warm=await owner.connect(),old=await owner.connect(),fresh=await owner.connect();
  const entered=deferred(),release=deferred();let pause=true,pending;
  const cache=crearCacheLectura({calcular:async c=>congelarLectura({items:(await c.query(
    'SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[config.labId,[id,otro]])).rows})});
  const delayed={async query(...args){
    const result=await old.query(...args);
    if(pause&&typeof result.rows[0]?.cambio==='boolean'){
      assert.equal(result.rows[0].cambio,true,'la carrera comprueba una invalidación real');
      pause=false;entered.resolve();await release.promise;
    }
    return result;
  }};
  try{
    await early.query('BEGIN');
    await early.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,'Publicación durante comprobación · SINTÉTICO']);
    await later.query('BEGIN');
    await later.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,otro,'Segunda publicación tardía · SINTÉTICO']);
    await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,tercero,'Horizonte posterior · SINTÉTICO']);
    await begin(warm);await cache(warm,ctx);
    await early.query('COMMIT');
    await begin(old);await leer(old);
    const expected={items:(await old.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[config.labId,[id,otro]])).rows};
    pending=cache(delayed,ctx);
    await Promise.race([entered.promise,pending.then(()=>{throw new Error('La lectura no llegó a la comprobación compartida');})]);
    await later.query('COMMIT');await begin(fresh);
    const current=await cache(fresh,ctx);
    assert.equal(current.items.find(x=>x.id===otro).display_name,'Segunda publicación tardía · SINTÉTICO');
    release.resolve();assert.deepEqual(await pending,expected);
    await warm.query('ROLLBACK');await begin(warm);
    assert.equal(await cache(warm,ctx),current,'la entrada nueva inmutable se conserva para otros lectores');
  }finally{
    release.resolve();await pending?.catch(()=>{});
    for(const c of [early,later,warm,old,fresh]){await c.query('ROLLBACK');c.release();}
  }
});

test('un lector antiguo conserva su instantánea aunque exista una entrada futura',async()=>{
  const old=await owner.connect(),fresh=await owner.connect(),writer=await owner.connect();
  const cache=crearCacheLectura({calcular:leer});
  try{await begin(old);const expected=await leer(old);
    await writer.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,'Futuro · SINTÉTICO']);
    await begin(fresh);assert.equal((await cache(fresh,ctx)).display_name,'Futuro · SINTÉTICO');
    assert.deepEqual(await cache(old,ctx),expected);
  }finally{for(const c of [old,fresh,writer]){await c.query('ROLLBACK');c.release();}}
});

test('los cortes de lectura no invalidan datos; una captura real sí los invalida',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  const marks=async()=>Number((await owner.query('SELECT count(*) AS n FROM health_changes WHERE laboratory_id=$1',[config.labId])).rows[0].n);
  try{const before=await marks();
    for(const path of ['/api/v1/tablero/ordenes/consultas','/api/v1/produccion/tablero/consultas','/api/v1/calidad/no-conformidades/consultas','/api/v1/inventario/consumo-up/lista/consultas']){
      const r=await http.post(admin,path,{});assert.equal(r.status,201,JSON.stringify(r.body));
    }
    assert.equal(await marks(),before,'los recibos de lectura no son cambios de negocio');
    await capturarOrden(http,await sesion('recepcion'));
    assert.ok(await marks()>before,'la captura registra su cambio en la misma transacción');
  }finally{await app.close();}
});

test('la vigencia temporal conserva ventanas anteriores y vence sin escrituras',async()=>{
  let n=0;const c=await owner.connect();
  const cache=crearCacheLectura({vigencia:x=>x.hasta,vigenciaDesde:x=>x.desde,calcular:async(_c,q)=>{
    n++;return q.ahora<100?{valor:'anterior',desde:-Infinity,hasta:100}:q.ahora<200?{valor:'actual',desde:100,hasta:200}:{valor:'siguiente',desde:200,hasta:Infinity};
  }});
  try{await begin(c);
    assert.equal((await cache(c,{...ctx,ahora:150})).valor,'actual');
    assert.equal((await cache(c,{...ctx,ahora:175})).valor,'actual');assert.equal(n,1);
    assert.equal((await cache(c,{...ctx,ahora:99})).valor,'anterior');
    assert.equal((await cache(c,{...ctx,ahora:180})).valor,'actual');assert.equal(n,2,'el lector anterior no sustituye la entrada nueva');
    assert.equal((await cache(c,{...ctx,ahora:200})).valor,'siguiente');assert.equal(n,3);
  }finally{await c.query('ROLLBACK');c.release();}
});

// P7 frescura (decisión de David 2026-10-17): con atraso acotado, la foto se sirve pese a escrituras hasta que vence;
// «exacta» resuelve al momento; al vencer, sin cambios solo se comprueba y con cambios se recalcula.
test('frescura acotada: sirve la última foto pese a un commit, «exacta» recalcula y al vencer resuelve al momento',async()=>{
  let n=0;const cache=crearCacheLectura({nombre:'prueba_frescura',frescuraMs:400,calcular:async c=>{n++;return leer(c);}});
  const read=async(opciones={})=>{const c=await owner.connect(),meta={};
    try{await begin(c);return {v:await cache(c,ctx,undefined,{...opciones,meta}),meta};}finally{await c.query('ROLLBACK');c.release();}};
  const escribir=nombre=>owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,nombre]);
  const esperar=ms=>new Promise(r=>setTimeout(r,ms));
  await escribir('Foto · SINTÉTICO');
  const primera=await read();assert.equal(n,1);assert.equal(primera.v.display_name,'Foto · SINTÉTICO');
  assert.match(primera.meta.calculado_en,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  await escribir('Nueva · SINTÉTICO');
  const servida=await read();
  assert.equal(n,1,'dentro del atraso no recalcula pese al commit');
  assert.deepEqual(servida,primera,'misma foto y misma hora de cálculo');
  const exacta=await read({exacta:true});
  assert.equal(n,2);assert.equal(exacta.v.display_name,'Nueva · SINTÉTICO');assert.ok(exacta.meta.calculado_en>primera.meta.calculado_en);
  const tras=await read();
  assert.equal(n,2,'la foto exacta reemplaza a la anterior');assert.equal(tras.v.display_name,'Nueva · SINTÉTICO');
  await esperar(450);
  const comprobada=await read();
  assert.equal(n,2,'vencida y sin cambios, solo se comprueba');assert.equal(comprobada.v.display_name,'Nueva · SINTÉTICO');
  assert.ok(comprobada.meta.calculado_en>exacta.meta.calculado_en,'la hora avanza con la comprobación');
  await escribir('Otra · SINTÉTICO');await esperar(450);
  const recalculada=await read();
  assert.equal(n,3,'vencida y con cambios, recalcula');assert.equal(recalculada.v.display_name,'Otra · SINTÉTICO');
});

test('frescura acotada: solo en fuente global y con un atraso entero positivo',()=>{
  for(const frescuraMs of [0,-1,1.5,'60'])assert.throws(()=>crearCacheLectura({calcular:async()=>null,frescuraMs}),/Frescura de caché inválida/);
  assert.throws(()=>crearCacheLectura({calcular:async()=>null,fuente:'historial',frescuraMs:1000}),/Frescura de caché inválida/);
});
