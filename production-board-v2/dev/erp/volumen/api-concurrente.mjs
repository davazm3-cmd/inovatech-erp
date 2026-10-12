// API separada del generador; exclusivamente hijo del arnés, sin credenciales en el informe.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {config,owner,nuevaApp} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
if(!process.send)throw Error('Se requiere IPC del verificador');
await exigirBaseDePrueba(owner,config.db.database);await owner.end();
const pools=new Set(),queries=new Map(),waits=[],versiones=[],cambios=[],proyecciones=[];
const connect=pg.Pool.prototype.connect,query=pg.Client.prototype.query;
pg.Pool.prototype.connect=function(...args){
  pools.add(this);const start=performance.now(),p=connect.apply(this,args);
  if(p?.then)p.then(()=>{if(waits.length<100000)waits.push(performance.now()-start);},()=>{});
  return p;
};
pg.Client.prototype.query=function(...args){
  const sql=typeof args[0]==='string'?args[0]:args[0]?.text;
  const start=performance.now(),p=query.apply(this,args);
  if(sql&&p?.then){const key=createHash('sha256').update(sql).digest('hex');
    const save=e=>{const s=queries.get(key)??{sha256:key,sql,n:0,total_ms:0,max_ms:0,errores:0};
      s.n++;s.total_ms+=performance.now()-start;s.max_ms=Math.max(s.max_ms,performance.now()-start);s.errores+=e?1:0;queries.set(key,s);};
    p.then(()=>save(null),save);
    if(sql.startsWith('WITH tablas AS'))p.then(r=>{if(versiones.length<500)versiones.push(r.rows[0]);},()=>{});
    if(sql.includes(' AS cambio'))p.then(r=>{if(cambios.length<500)cambios.push({snapshot:args[1]?.[1],resultado:r.rows[0]});},()=>{});
    if(sql.includes('health_material_valid')&&!sql.startsWith('WITH tablas AS'))p.then(r=>{if(proyecciones.length<500)proyecciones.push({sql,resultado:r.rows[0]});},()=>{});
  }
  if(process.argv.includes('--sin-paralelismo')&&/^BEGIN\b/i.test(sql??'')&&p?.then)
    return p.then(async result=>{await query.call(this,'SET LOCAL max_parallel_workers_per_gather=0');return result;});
  return p;
};
let peakRss=0,maxQueue=0,maxConnections=0,maxTotalConnections=0,app;
const samples=setInterval(()=>{peakRss=Math.max(peakRss,process.memoryUsage().rss);
  for(const p of pools){maxQueue=Math.max(maxQueue,p.waitingCount);maxConnections=Math.max(maxConnections,p.totalCount);}
  maxTotalConnections=Math.max(maxTotalConnections,[...pools].reduce((n,p)=>n+p.totalCount,0));},50);
const stats=()=>({rss_max_bytes:peakRss,recursos:process.resourceUsage(),memoria:process.memoryUsage(),cpu:process.cpuUsage(),
  cola_max:maxQueue,conexiones_max_por_pool:maxConnections,conexiones_max_total:maxTotalConnections,esperas_ms:waits,
  versiones,cambios,proyecciones,sql:[...queries.values()].sort((a,b)=>b.total_ms-a.total_ms).slice(0,40)});
async function close(){clearInterval(samples);await app?.close();process.exit(0);}
process.on('message',async m=>{if(m==='stats')process.send({tipo:'stats',...stats()});else if(m==='stop')await close();});
process.once('disconnect',()=>void close());process.once('SIGTERM',()=>void close());
try{const start=performance.now();app=await nuevaApp({calentarConexiones:true,dispatcher:true,planificador:true,registro:true});
  const url=await app.listen({host:'127.0.0.1',port:0});
  process.send({tipo:'ready',url,arranque_ms:performance.now()-start,pid:process.pid,node:process.version,pool_max:config.db.max});
}catch(e){clearInterval(samples);process.send({tipo:'error',mensaje:e.message});await app?.close();process.exit(1);}
