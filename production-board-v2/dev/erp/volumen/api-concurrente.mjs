// API separada del generador; exclusivamente hijo del arnés, sin credenciales en el informe.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {monitorEventLoopDelay,performance} from 'node:perf_hooks';
import {AsyncLocalStorage} from 'node:async_hooks';
import {config,owner,nuevaApp} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
if(!process.send)throw Error('Se requiere IPC del verificador');
await exigirBaseDePrueba(owner,config.db.database);await owner.end();
const pools=new Set(),queries=new Map(),waits=[],versiones=[],cambios=[],proyecciones=[];
// Sólo para la sonda aislada de corte. Correlación sin cuerpo, filtros ni credenciales.
const cutDiagnostic=process.argv.includes('--p6-cut-diagnostic');
const cutStorage=cutDiagnostic?new AsyncLocalStorage():null;
const cutRequests=[];
const cutByRequest=new WeakMap();
// Diagnóstico optativo: el ensayo de SLA posterior no activa este monitor.
// Node 22: histograma en nanosegundos; ventanas reales, no segundos supuestos.
const diagnostico=process.argv.includes('--diagnostico-event-loop');
const delay=diagnostico?monitorEventLoopDelay({resolution:20}):null;
const ventanas=[],intervalosSql=[];let ventanasOmitidas=0,sqlOmitidos=0,maxDelayMs=null;
let inicioVentana=performance.now(),eluAnterior=performance.eventLoopUtilization();
delay?.enable();
function ventana(reset=false){
  const fin=performance.now(),elu=performance.eventLoopUtilization();
  const utilizacion=performance.eventLoopUtilization(elu,eluAnterior);
  const muestra=delay.count?{n:delay.count,p95_ms:delay.percentile(95)/1e6,
    p99_ms:delay.percentile(99)/1e6,max_ms:delay.max/1e6}: {n:0,p95_ms:null,p99_ms:null,max_ms:null};
  const value={inicio_ms:inicioVentana,fin_ms:fin,...muestra,elu:utilizacion};
  if(reset){
    if(muestra.max_ms!==null)maxDelayMs=Math.max(maxDelayMs??0,muestra.max_ms);
    if(ventanas.length<3600)ventanas.push(value);else ventanasOmitidas++;
    // stats no reinicia: la ventana parcial se incorpora una sola vez al tick.
    delay.reset();inicioVentana=fin;eluAnterior=elu;
  }
  return value;
}
const ventanasTimer=delay?setInterval(()=>ventana(true),1000):null;
const connect=pg.Pool.prototype.connect,query=pg.Client.prototype.query;
// Detalle por sentencia (duraciones y filas) solo bajo petición: el informe habitual conserva el top 40 agregado.
const p6Sql=process.argv.includes('--sql-detalle');
pg.Pool.prototype.connect=function(...args){
  pools.add(this);const start=performance.now(),p=connect.apply(this,args),cut=cutStorage?.getStore();
  if(p?.then)p.then(()=>{if(waits.length<100000)waits.push(performance.now()-start);},()=>{});
  if(cut&&p?.then)p.then(()=>cut.intervals.push({kind:'pool',start,end:performance.now()}),
    ()=>cut.intervals.push({kind:'pool_error',start,end:performance.now()}));
  return p;
};
pg.Client.prototype.query=function(...args){
  const sql=typeof args[0]==='string'?args[0]:args[0]?.text;
  const start=performance.now(),p=query.apply(this,args),cut=cutStorage?.getStore();
  if(cut&&sql&&p?.then){
    const label=sql.replace(/\s+/g,' ').trim().slice(0,145);
    p.then(result=>cut.intervals.push({kind:'sql',start,end:performance.now(),label,
      rows:result?.rowCount??result?.rows?.length??null}),
    ()=>cut.intervals.push({kind:'sql_error',start,end:performance.now(),label}));
  }
  if(sql&&p?.then){const key=createHash('sha256').update(sql).digest('hex');
    const save=(e,result)=>{const s=queries.get(key)??{sha256:key,sql,n:0,total_ms:0,max_ms:0,errores:0,
      ...(p6Sql?{durations_ms:[],total_rows:0,max_rows:0}:{})};
      const end=performance.now();
      s.n++;s.total_ms+=end-start;s.max_ms=Math.max(s.max_ms,end-start);s.errores+=e?1:0;queries.set(key,s);
      if(p6Sql){if(s.durations_ms.length<200)s.durations_ms.push(end-start);
        const rows=result?.rowCount??result?.rows?.length??0;
        s.total_rows+=rows;s.max_rows=Math.max(s.max_rows,rows);}
      if(diagnostico){if(intervalosSql.length<20000)intervalosSql.push({sha256:key,inicio_ms:start,fin_ms:end,error:Boolean(e)});else sqlOmitidos++;}};
    p.then(result=>save(null,result),save);
    if(sql.startsWith('WITH tablas AS'))p.then(r=>{if(versiones.length<500)versiones.push(r.rows[0]);},()=>{});
    if(sql.includes(' AS cambio'))p.then(r=>{if(cambios.length<500)cambios.push({snapshot:args[1]?.[1],resultado:r.rows[0]});},()=>{});
    if(sql.includes('health_material_valid')&&!sql.startsWith('WITH tablas AS'))p.then(r=>{if(proyecciones.length<500)proyecciones.push({sql,resultado:r.rows[0]});},()=>{});
  }
  if(process.argv.includes('--sin-paralelismo')&&/^BEGIN\b/i.test(sql??'')&&p?.then)
    return p.then(async result=>{await query.call(this,'SET LOCAL max_parallel_workers_per_gather=0');return result;});
  return p;
};
let peakRss=0,peakRssWindow=0,maxQueue=0,maxConnections=0,maxTotalConnections=0,app;
const samples=setInterval(()=>{const rss=process.memoryUsage().rss;peakRss=Math.max(peakRss,rss);peakRssWindow=Math.max(peakRssWindow,rss);
  for(const p of pools){maxQueue=Math.max(maxQueue,p.waitingCount);maxConnections=Math.max(maxConnections,p.totalCount);}
  maxTotalConnections=Math.max(maxTotalConnections,[...pools].reduce((n,p)=>n+p.totalCount,0));},50);
const compact=()=>{const windowPeak=peakRssWindow;peakRssWindow=process.memoryUsage().rss;
  return {rss_max_bytes:peakRss,rss_ventana_max_bytes:windowPeak,cola_max:maxQueue,
    conexiones_max_total:maxTotalConnections};};
const stats=()=>({...compact(),recursos:process.resourceUsage(),memoria:process.memoryUsage(),cpu:process.cpuUsage(),
  diagnostico_event_loop:delay?{resolucion_ms:20,reloj:'performance.now; origen performance.timeOrigin',origen_epoch_ms:performance.timeOrigin,
    max_ms:Math.max(maxDelayMs??0,delay.count?delay.max/1e6:0),ventanas,actual:ventana(),ventanas_omitidas:ventanasOmitidas,
    sql_intervalos:intervalosSql,sql_omitidos:sqlOmitidos}:null,
  cola_max:maxQueue,conexiones_max_por_pool:maxConnections,conexiones_max_total:maxTotalConnections,esperas_ms:waits,
  versiones,cambios,proyecciones,sql:[...queries.values()].sort((a,b)=>b.total_ms-a.total_ms).slice(0,40)});
function detenerMonitores(){clearInterval(samples);clearInterval(ventanasTimer);delay?.disable();}
async function close(){detenerMonitores();await app?.close();process.exit(0);}
process.on('message',async m=>{if(m==='reset-sql'){queries.clear();waits.length=0;cutRequests.length=0;process.send({tipo:'sql-reset'});}
  else if(m==='stats')process.send({tipo:'stats',...stats()});
  else if(m==='cut-diagnostic')process.send({tipo:'cut-diagnostic',requests:cutRequests});
  else if(m==='stats-compact')process.send({tipo:'stats-compact',...compact()});else if(m==='stop')await close();});
process.once('disconnect',()=>void close());process.once('SIGTERM',()=>void close());
try{const start=performance.now();
  app=await nuevaApp({calentarConexiones:true,dispatcher:true,planificador:true,registro:true});
  if(cutDiagnostic){
    app.addHook('onRequest',(req,_reply,done)=>{
      const id=req.headers['x-p6-diag-id'];
      if(typeof id!=='string'||!/^[a-z0-9-]{1,80}$/.test(id)){done();return;}
      const cut={id,start:performance.now(),intervals:[],stages:{}};
      cutByRequest.set(req,cut);
      cutStorage.run(cut,done);
    });
    app.addHook('preSerialization',(req,_reply,payload,done)=>{
      const cut=cutByRequest.get(req);if(cut)cut.stages.before_serialization=performance.now();
      done(null,payload);
    });
    app.addHook('onSend',(req,_reply,payload,done)=>{
      const cut=cutByRequest.get(req);
      if(cut){cut.stages.after_serialization=performance.now();
        cut.response_bytes=Buffer.isBuffer(payload)?payload.length:typeof payload==='string'?Buffer.byteLength(payload):null;}
      done(null,payload);
    });
    app.addHook('onResponse',(req,reply,done)=>{
      const cut=cutByRequest.get(req);
      if(cut&&cutRequests.length<500){cut.end=performance.now();cut.status=reply.statusCode;cutRequests.push(cut);}
      done();
    });
  }
  const url=await app.listen({host:'127.0.0.1',port:0});
  process.send({tipo:'ready',url,arranque_ms:performance.now()-start,pid:process.pid,node:process.version,pool_max:config.db.max});
}catch(e){detenerMonitores();process.send({tipo:'error',mensaje:e.message});await app?.close();process.exit(1);}
