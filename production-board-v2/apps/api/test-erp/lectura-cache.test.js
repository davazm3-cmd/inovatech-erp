import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config} from './helpers.js';
import {crearCacheLectura,congelarLectura} from '../src/dominio/salud-cache.js';
import {nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
const id=randomUUID(),otro=randomUUID(),ctx={lab:config.labId,vis:{material:true},filtro:null};
before(async()=>{for(const user of [id,otro])await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,'Inicial · SINTÉTICO']);});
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
