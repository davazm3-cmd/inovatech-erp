// HTTP real, base sintética marcada y desechable: instantánea CSV, desconexiones y recursos.
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {createHash} from 'node:crypto';
import {readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import pg from 'pg';
import {owner,sesion,nuevaApp,cliente,config,capturarOrden} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
await exigirBaseDePrueba(owner,config.db.database);
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const until=async(fn)=>{const start=Date.now();while(!await fn()){assert.ok(Date.now()-start<5000,'recursos no liberados en cinco segundos');await new Promise(r=>setTimeout(r,20));}};
const files=async()=>new Set((await readdir(tmpdir())).filter(n=>n.startsWith('innovatech-csv-')));
// Lector independiente: comillas dobles, CRLF y saltos dentro de una celda; no cuenta líneas de texto como filas.
function parseCsv(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=text.charCodeAt(0)===0xfeff?1:0;i<text.length;i++){
  const ch=text[i];
  if(ch==='"'){if(quoted && text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(!quoted && ch===','){row.push(cell);cell='';}
  else if(!quoted && ch==='\r' && text[i+1]==='\n'){row.push(cell);rows.push(row);row=[];cell='';i++;}
  else cell+=ch;
 }
 assert.equal(quoted,false);assert.equal(cell,'');assert.equal(row.length,0);return rows;
}
let gate=null,closed=null,fetches=0;
const original=pg.Client.prototype.query;
pg.Client.prototype.query=function(...args){
 if(args[0]==='FETCH FORWARD 500 FROM ordenes_csv'){
  fetches++;
  if(gate){const g=gate;gate=null;g.entered.resolve();return g.release.promise.then(()=>original.apply(this,args));}
 }
 return original.apply(this,args);
};
const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),writer=await sesion('admin');
app.addHook('onRequest',async(req,reply)=>{if(req.url==='/api/v1/tablero/ordenes.csv'){
 const observing=closed;reply.raw.once('close',()=>observing?.resolve());
}});
const base=await app.listen({port:0,host:'127.0.0.1'});
const headers=s=>({connection:'close',cookie:`innovatech_session=${s.token}`});
const url=base+'/api/v1/tablero/ordenes.csv';
const report={database:config.db.database,scope:'HTTP local; base sintética del arnés; veinte sesiones de una identidad; CPU/RSS incluyen el conductor de prueba',rentabilidad:[],rentabilidadIndividual:[],memory:[],errors:0};
const sample=label=>{const {rss,heapUsed,external}=process.memoryUsage();report.memory.push({label,rss,heapUsed,external});};
try{
 const previous=await files();
 const oracle=(await owner.query('SELECT a.order_id,a.folio,a.priority FROM order_admin a JOIN orders o ON (o.laboratory_id,o.id)=(a.laboratory_id,a.order_id) WHERE a.laboratory_id=$1 ORDER BY o.submitted_at DESC,o.id',[config.labId])).rows;
 assert.ok(oracle.length>20000,'requiere más de veinte mil órdenes');
 const target=(await owner.query(`SELECT a.order_id,a.folio,a.priority,a.revision::text AS revision FROM order_admin a JOIN orders o
  ON (o.laboratory_id,o.id)=(a.laboratory_id,a.order_id) WHERE a.laboratory_id=$1 AND a.delivered_at IS NULL AND a.cancelled_at IS NULL
  ORDER BY o.submitted_at,a.order_id DESC LIMIT 1`,[config.labId])).rows[0];assert.ok(target);
 const barrier={entered:deferred(),release:deferred()};gate=barrier;sample('antes');
 const start=performance.now(),download=fetch(url,{headers:headers(admin)});
 await barrier.entered.promise;
 try{
  const busy=await fetch(url,{headers:headers(writer)});assert.equal(busy.status,429);await busy.text();
  const changed=await http.post(writer,`/api/v1/tablero/ordenes/${target.order_id}/datos`,{expected_revision:target.revision,
   priority:target.priority==='urgente'?'normal':'urgente',reason:'Corte CSV anual · SINTÉTICO'});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  await capturarOrden(http,await sesion('recepcion'),{patient:'CSV posterior a instantánea · SINTÉTICO'});
 }finally{barrier.release.resolve();}
 const response=await download;assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer());
 const rows=parseCsv(bytes.toString()),head=rows.shift(),folio=head.indexOf('Folio'),priority=head.indexOf('Prioridad');
 assert.equal(rows.length,oracle.length);assert.equal(new Set(rows.map(r=>r[folio])).size,oracle.length);
 assert.deepEqual(rows.map(r=>r[folio]),oracle.map(r=>r.folio));
 assert.equal(rows.find(r=>r[folio]===target.folio)[priority],target.priority);
 assert.equal(Number(response.headers.get('x-export-rows')),oracle.length);assert.equal(Number(response.headers.get('content-length')),bytes.length);
 assert.equal(response.headers.get('x-content-sha256'),createHash('sha256').update(bytes).digest('hex'));
 report.csv={rows:rows.length,bytes:bytes.length,ms:Math.round(performance.now()-start),snapshot:'captura y prioridad concurrentes, orden y hash completos'};sample('csv-completo');
 await until(async()=>[...await files()].every(n=>previous.has(n)));
 let reference;
 for(let i=0;i<5;i++){
  const start=performance.now(),r=await fetch(base+'/api/v1/finanzas/rentabilidad/ordenes',{headers:headers(admin)});
  assert.equal(r.status,200);const body=await r.json();
  report.rentabilidadIndividual.push(Math.round(performance.now()-start));
  if(reference)assert.deepEqual(body,reference);else reference=body;
 }

 // Pausar al recibir las cabeceras deja al cliente lento; la API ya no debe retener su transacción.
 const sessions=[];for(let i=0;i<20;i++)sessions.push(await sesion('admin'));
 const incoming=deferred();const req=request(url,{headers:headers(admin)},res=>{res.pause();incoming.resolve(res);});req.on('error',()=>{});req.end();
 const res=await incoming.promise;assert.equal(res.statusCode,200);sample('descarga-pausada');
 report.transfer=(await owner.query(`SELECT count(*) FILTER(WHERE state='idle in transaction')::int AS idle_transactions,
  count(*) FILTER(WHERE state='active')::int AS active,count(*)::int AS connections FROM pg_stat_activity
  WHERE datname=current_database() AND usename=$1`,[config.db.user])).rows[0];
 assert.equal(report.transfer.idle_transactions,0);assert.equal(report.transfer.active,0);
 const cpu=process.cpuUsage(),t0=performance.now();
 report.resources=[];report.resourceErrors=[];let probe=Promise.resolve(),sampling=false;
 const timer=setInterval(()=>{
  if(sampling)return;sampling=true;
  probe=owner.query(`SELECT count(*)::int AS connections,count(*) FILTER(WHERE state='active')::int AS active,
    count(*) FILTER(WHERE state='idle in transaction')::int AS idle_transactions,
    count(*) FILTER(WHERE wait_event_type='Lock')::int AS waiting_locks FROM pg_stat_activity
    WHERE datname=current_database() AND usename=$1`,[config.db.user])
   .then(r=>report.resources.push(r.rows[0])).catch(e=>report.resourceErrors.push(e.code ?? e.message)).finally(()=>{sampling=false;});
 },50);
 try{await Promise.all(sessions.map(async s=>{
  const t=performance.now(),r=await fetch(base+'/api/v1/finanzas/rentabilidad/ordenes',{headers:headers(s)});
  const body=await r.json();report.rentabilidad.push({status:r.status,ms:Math.round(performance.now()-t),bytes:Buffer.byteLength(JSON.stringify(body))});
  if(r.status===200)assert.deepEqual(body,reference,'la descarga lenta no altera resultados financieros');
  if(r.status!==200)report.errors++;
 }));}finally{clearInterval(timer);await probe;}
 report.concurrentMs=Math.round(performance.now()-t0);report.cpu=process.cpuUsage(cpu);sample('veinte-lecturas');
 assert.deepEqual(report.resourceErrors,[],'la toma de recursos también debe terminar sin errores');
 assert.equal(report.errors,0,'Rentabilidad bajo descarga lenta');
 const times=report.rentabilidad.map(r=>r.ms).sort((a,b)=>a-b);report.rentabilidadP95=times[Math.ceil(times.length*.95)-1];
 const chunks=[];await new Promise((ok,no)=>{res.on('data',b=>chunks.push(b));res.on('end',ok);res.on('error',no);res.resume();});
 const slow=Buffer.concat(chunks);assert.equal(slow.length,Number(res.headers['content-length']));
 assert.equal(createHash('sha256').update(slow).digest('hex'),res.headers['x-content-sha256']);
 await until(async()=>[...await files()].every(n=>previous.has(n)));

 // Abortar antes de terminar la preparación del archivo anual: no seguir pidiendo lotes.
 const abortGate={entered:deferred(),release:deferred()};gate=abortGate;closed=deferred();fetches=0;
 const abortReq=request(url,{headers:headers(admin)});abortReq.on('error',()=>{});abortReq.end();await abortGate.entered.promise;
 const abortStart=performance.now();abortReq.destroy();await closed.promise;abortGate.release.resolve();
 await until(async()=>!(await owner.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 AND (state='idle in transaction' OR state='active')",[config.db.user])).rowCount);
 await until(async()=>[...await files()].every(n=>previous.has(n)));assert.equal(fetches,1);
 report.abortPreparationMs=Math.round(performance.now()-abortStart);

 // Abortar también en transferencia, después de recibir las cabeceras.
 const transfer=deferred();closed=deferred();
 const transferReq=request(url,{headers:headers(admin)},r=>{r.pause();transfer.resolve(r);});transferReq.on('error',()=>{});transferReq.end();
 const abortedRes=await transfer.promise;assert.equal(abortedRes.statusCode,200);
 const abortTransferStart=performance.now();abortedRes.destroy();transferReq.destroy();await closed.promise;
 await until(async()=>[...await files()].every(n=>previous.has(n)));
 report.abortTransferMs=Math.round(performance.now()-abortTransferStart);sample('terminado');
 report.acceptance={csv_30s:report.csv.ms<=30000,
  rentabilidad_individual_1500ms:report.rentabilidadIndividual.every(ms=>ms<=1500),
  rentabilidad_concurrente_1500ms:report.rentabilidadP95<=1500};
 console.log(JSON.stringify(report));
 const path=process.argv.includes('--resultado') ? process.argv[process.argv.indexOf('--resultado')+1] : process.env.ERP_RESULTADO_EXPORTACION;
 if(path)await writeFile(path,JSON.stringify(report,null,2)+'\n');
 assert.ok(report.csv.ms<=30000,'CSV anual supera treinta segundos');
 assert.ok(report.acceptance.rentabilidad_individual_1500ms,'Rentabilidad individual supera 1500 ms');
 assert.ok(report.acceptance.rentabilidad_concurrente_1500ms,'Rentabilidad concurrente supera 1500 ms; no certifica capacidad');
}finally{
 gate?.release.resolve();pg.Client.prototype.query=original;app.server.closeAllConnections();await app.close();await owner.end();
}
