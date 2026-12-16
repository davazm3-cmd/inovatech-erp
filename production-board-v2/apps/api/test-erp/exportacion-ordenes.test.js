import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {createHash} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import pg from 'pg';
import {owner,sesion,nuevaApp,cliente,config,capturarOrden} from './helpers.js';

let app,http,admin,writer,base,disconnected;
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const temporales=async()=>new Set((await readdir(tmpdir())).filter(s=>s.startsWith('innovatech-csv-')));
const hasta=async(fn)=>{const start=Date.now();while(!await fn()){assert.ok(Date.now()-start<5000,'la operación no liberó sus recursos');await new Promise(r=>setTimeout(r,20));}};
before(async()=>{
 app=await nuevaApp();http=cliente(app);admin=await sesion('admin');writer=await sesion('admin');
 app.addHook('onRequest',async(req,reply)=>{if(req.url==='/api/v1/tablero/ordenes.csv'){
  const observing=disconnected;reply.raw.once('close',()=>observing?.resolve());
 }});
 base=await app.listen({port:0,host:'127.0.0.1'});
});
after(async()=>{await app.close();await owner.end();});
const descargar=()=>fetch(base+'/api/v1/tablero/ordenes.csv',{headers:{connection:"close",cookie:`innovatech_session=${admin.token}`}});

// La barrera intercepta solamente la llamada a FETCH; el SQL, transacciones y comandos siguen siendo reales.
async function conBarrera(run) {
 const entered=deferred(),release=deferred(),finished=deferred();let armed=true,fetches=0;
 const original=pg.Client.prototype.query;
 pg.Client.prototype.query=function(...args){
  if(args[0]==="FETCH FORWARD 500 FROM ordenes_csv")fetches++;
  if(armed && args[0]==='FETCH FORWARD 500 FROM ordenes_csv'){
   armed=false;entered.resolve();
   return release.promise.then(()=>original.apply(this,args)).finally(()=>finished.resolve());
  }
  return original.apply(this,args);
 };
 try{return await run({entered:entered.promise,release:release.resolve,finished:finished.promise,fetches:()=>fetches});}
 finally{release.resolve();pg.Client.prototype.query=original;}
}

test('CSV conserva una instantánea ante captura y cambio concurrentes, con hash y conteo completos',async()=>{
 const order=await capturarOrden(http,await sesion('recepcion'),{patient:'CSV concurrente · SINTÉTICO'});
 const detail=(await http.get(writer,`/api/v1/tablero/ordenes/${order.orderId}`)).body;
 const expected=Number((await owner.query('SELECT count(*) FROM orders WHERE laboratory_id=$1 AND submitted_at IS NOT NULL',[config.labId])).rows[0].count);
 await conBarrera(async({entered,release})=>{
  const download=descargar();await entered;
  try {
   const busy=await descargar();assert.equal(busy.status,429);await busy.text();
   const changed=await http.post(writer,`/api/v1/tablero/ordenes/${order.orderId}/datos`,{expected_revision:detail.revision,priority:'alta',reason:'CSV concurrente · SINTÉTICO'});
   assert.equal(changed.status,200,JSON.stringify(changed.body));
   const added=await capturarOrden(http,await sesion('recepcion'),{patient:'Alta posterior al corte CSV · SINTÉTICO'});
   const addedDetail=(await http.get(writer,`/api/v1/tablero/ordenes/${added.orderId}`)).body;
   release();const response=await download;assert.equal(response.status,200);
   const bytes=Buffer.from(await response.arrayBuffer()),text=bytes.toString();
   assert.equal(Number(response.headers.get('x-export-rows')),expected);
   assert.equal(Number(response.headers.get('content-length')),bytes.length);
   assert.equal(response.headers.get('x-content-sha256'),createHash('sha256').update(bytes).digest('hex'));
   assert.ok(!text.includes(addedDetail.folio));
   const row=text.split('\r\n').find(r=>r.startsWith(detail.folio+','));
   assert.ok(row);assert.ok(row.includes(',normal,'),'la exportación no mezcla la prioridad posterior');
  }finally{release();await download.then(r=>r.body?.cancel()).catch(()=>{});}
 });
});

test('desconectar durante la preparación interrumpe FETCH y elimina el temporal antes de otra exportación',async()=>{
 const previous=await temporales();disconnected=deferred();
 await conBarrera(async({entered,release,finished,fetches})=>{
  const req=request(base+'/api/v1/tablero/ordenes.csv',{headers:{connection:"close",cookie:`innovatech_session=${admin.token}`}});
  req.on('error',()=>{});req.end();await entered;
  req.destroy();await disconnected.promise;release();await finished;
  await hasta(async()=>!(await owner.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 AND state='idle in transaction'",[config.db.user])).rowCount);
  await hasta(async()=>[...await temporales()].every(s=>previous.has(s)));
  assert.equal(fetches(),1,"una descarga desconectada no debe solicitar otro lote");
  const next=await descargar();assert.equal(next.status,200);await next.arrayBuffer();
 });
});
