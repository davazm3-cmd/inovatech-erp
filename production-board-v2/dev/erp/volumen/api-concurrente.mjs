// API separada del generador; exclusivamente hijo del arnés, sin credenciales en el informe.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {monitorEventLoopDelay,performance,PerformanceObserver} from 'node:perf_hooks';
import {AsyncLocalStorage} from 'node:async_hooks';
import v8 from 'node:v8';
import {config,owner,nuevaApp} from '../../../apps/api/test-erp/helpers.js';
import {estadisticasCache,reiniciarEstadisticasCache} from '../../../apps/api/src/dominio/salud-cache.js';
import {estadisticasVersiones,reiniciarEstadisticasVersiones} from '../../../apps/api/src/dominio/version-tablero.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {exigirSinDominioPublico,esPrivada} from './red-privada.mjs';
if(!process.send)throw Error('Se requiere IPC del verificador');
await exigirBaseDePrueba(owner,config.db.database);await owner.end();
const pools=new Set(),queries=new Map(),waits=[],versiones=[],cambios=[],proyecciones=[];
// Sólo para la sonda aislada de corte. Correlación sin cuerpo, filtros ni credenciales.
const cutDiagnostic=process.argv.includes('--p6-cut-diagnostic');
const cutStorage=cutDiagnostic?new AsyncLocalStorage():null;
const cutRequests=[];
// Tope de peticiones diagnosticadas (500 en la sonda de corte; la jornada lo sube con P7_DIAG_MAX para 1 de cada N).
const DIAG_MAX=Math.min(Number(process.env.P7_DIAG_MAX)||500,20_000);
const cutByRequest=new WeakMap();
// Diagnóstico optativo: el ensayo de SLA posterior no activa este monitor.
// Node 22: histograma en nanosegundos; ventanas reales, no segundos supuestos.
const diagnostico=process.argv.includes('--diagnostico-event-loop');
const delay=diagnostico?monitorEventLoopDelay({resolution:20}):null;
const ventanas=[],intervalosSql=[];let ventanasOmitidas=0,sqlOmitidos=0,maxDelayMs=null;
// Una ventana por segundo: 40 000 cubren la jornada de diez horas.
const MAX_VENTANAS=40_000;
let inicioVentana=performance.now(),eluAnterior=performance.eventLoopUtilization();
delay?.enable();
// Pausas de recolección (H2 de la revisión independiente), mismo reloj que las ventanas; solo con el diagnóstico.
const pausasGc=[];let gcOmitidas=0;
if(diagnostico)new PerformanceObserver(l=>{for(const e of l.getEntries()){if(pausasGc.length<40_000)pausasGc.push({inicio_ms:e.startTime,
  duracion_ms:e.duration,tipo:e.detail?.kind??null});else gcOmitidas++;}}).observe({entryTypes:['gc']});
function ventana(reset=false){
  const fin=performance.now(),elu=performance.eventLoopUtilization();
  const utilizacion=performance.eventLoopUtilization(elu,eluAnterior);
  const muestra=delay.count?{n:delay.count,p95_ms:delay.percentile(95)/1e6,
    p99_ms:delay.percentile(99)/1e6,max_ms:delay.max/1e6}: {n:0,p95_ms:null,p99_ms:null,max_ms:null};
  const value={inicio_ms:inicioVentana,fin_ms:fin,...muestra,elu:utilizacion};
  if(reset){
    if(muestra.max_ms!==null)maxDelayMs=Math.max(maxDelayMs??0,muestra.max_ms);
    if(ventanas.length<MAX_VENTANAS)ventanas.push(value);else ventanasOmitidas++;
    // stats no reinicia: la ventana parcial se incorpora una sola vez al tick.
    delay.reset();inicioVentana=fin;eluAnterior=elu;
  }
  return value;
}
const ventanasTimer=delay?setInterval(()=>ventana(true),1000):null;
const connect=pg.Pool.prototype.connect,query=pg.Client.prototype.query;
// Detalle por sentencia (duraciones y filas) solo bajo petición: el informe habitual conserva el top 40 agregado.
const sqlDetalle=process.argv.includes('--sql-detalle');
// Sentencias que el informe reporta siempre, estén o no en el top 40 (plan P7 §1).
// Se identifican por texto o por nombre de sentencia preparada; nunca por parámetros.
const SQL_FIJAS=[
  ['huella_unidades',(sql)=>sql.startsWith('WITH tablas AS')&&sql.includes('public.unit_changes')],
  ['huella_historial',(sql)=>sql.startsWith('WITH tablas AS')&&sql.includes('public.history_changes')],
  ['huella_catalogo',(sql)=>sql.startsWith('WITH tablas AS')],
  ['lista_unidades',(sql,name)=>typeof name==='string'&&name.startsWith('produccion-lista-unidades')],
  ['pendientes_sin_up',(sql)=>sql.includes('AS order_id,oa.folio,oa.review_status,oa.priority,h.patient_reference')],
  ['procesadas_hoy',(sql)=>sql.includes('AS n FROM production_unit_events e JOIN stations s ON')],
  ['limites_vigencia_tablero',(sql)=>sql.includes("date_trunc('hour',transaction_timestamp()")],
  ['reloj_tablero',(sql)=>sql.includes('AS instante,')&&sql.includes('AS hoy')],
  ['comprobacion_commit_tardio',(sql)=>sql.includes(' AS cambio')],
  ['insert_paginas',(sql)=>sql.startsWith('INSERT INTO read_query_items')],
  ['insert_version',(sql)=>sql.startsWith('INSERT INTO production_board_versions')],
  ['leer_version',(sql)=>sql.startsWith('SELECT payload FROM production_board_versions')],
  ['limpiar_versiones',(sql)=>sql.startsWith('DELETE FROM production_board_versions')],
  ['candado_version',(sql)=>sql.includes('pg_try_advisory_xact_lock')],
  ['insert_version_lectura',(sql)=>sql.startsWith('INSERT INTO read_version')],
  ['bloques_version_lectura',(sql)=>sql.includes('FROM read_version_items')],
  ['insert_consulta',(sql)=>sql.startsWith('INSERT INTO read_queries')],
  ['auditoria_conteo',(sql)=>sql.startsWith('SELECT count(*)::int AS total FROM (')],
  ['consumo_unidades',(sql)=>sql.includes('SELECT pu.id,pu.code,pu.order_id,oa.folio,pu.work_id,cv.display_name AS work_name')],
  ['ordenes_corte',(sql,name)=>typeof name==='string'&&name.startsWith('ordenes-corte')],
  ['proyeccion_privilegio',(sql)=>sql.includes('has_table_privilege')&&!sql.startsWith('WITH tablas AS')],
  ['proyeccion_valida',(sql)=>sql.includes('health_material_valid(')&&!sql.includes('has_table_privilege')&&!sql.startsWith('WITH tablas AS')],
];
const fijas=new Map(SQL_FIJAS.map(([etiqueta])=>[etiqueta,{etiqueta,n:0,total_ms:0,max_ms:0,errores:0,duraciones_ms:[],por_ruta:{}}]));
function etiquetaFija(sql,name){for(const [etiqueta,coincide] of SQL_FIJAS)if(coincide(sql,name))return etiqueta;return null;}
// Ruta de la petición en curso (solo el patrón de ruta de Fastify): atribuye cada sentencia fija al recurso que la ejecutó.
const rutaStorage=new AsyncLocalStorage();
pg.Pool.prototype.connect=function(...args){
  pools.add(this);const start=performance.now(),p=connect.apply(this,args),cut=cutStorage?.getStore();
  if(p?.then)p.then(()=>{if(waits.length<100000)waits.push(performance.now()-start);},()=>{});
  if(cut&&p?.then)p.then(()=>cut.intervals.push({kind:'pool',start,end:performance.now()}),
    ()=>cut.intervals.push({kind:'pool_error',start,end:performance.now()}));
  return p;
};
pg.Client.prototype.query=function(...args){
  const sql=typeof args[0]==='string'?args[0]:args[0]?.text,name=typeof args[0]==='string'?undefined:args[0]?.name;
  const start=performance.now(),p=query.apply(this,args),cut=cutStorage?.getStore();
  if(cut&&sql&&p?.then){
    const label=sql.replace(/\s+/g,' ').trim().slice(0,145);
    p.then(result=>cut.intervals.push({kind:'sql',start,end:performance.now(),label,
      rows:result?.rowCount??result?.rows?.length??null}),
    ()=>cut.intervals.push({kind:'sql_error',start,end:performance.now(),label}));
  }
  if(sql&&p?.then){const key=createHash('sha256').update(sql).digest('hex'),fija=etiquetaFija(sql,name);
    const save=(e,result)=>{const s=queries.get(key)??{sha256:key,sql,n:0,total_ms:0,max_ms:0,errores:0,
      ...(sqlDetalle?{durations_ms:[],total_rows:0,max_rows:0}:{})};
      const end=performance.now(),ms=end-start;
      s.n++;s.total_ms+=ms;s.max_ms=Math.max(s.max_ms,ms);s.errores+=e?1:0;queries.set(key,s);
      if(sqlDetalle){if(s.durations_ms.length<200)s.durations_ms.push(ms);
        const rows=result?.rowCount??result?.rows?.length??0;
        s.total_rows+=rows;s.max_rows=Math.max(s.max_rows,rows);}
      if(fija){const f=fijas.get(fija),ruta=rutaStorage.getStore()??'(fuera de petición)';f.n++;f.total_ms+=ms;f.max_ms=Math.max(f.max_ms,ms);f.errores+=e?1:0;
        f.por_ruta[ruta]=(f.por_ruta[ruta]??0)+1;
        // Reservorio (algoritmo R): el p95 representa toda la corrida, no solo su primer tramo.
        if(f.duraciones_ms.length<5000)f.duraciones_ms.push(ms);else{const j=Math.floor(Math.random()*f.n);if(j<5000)f.duraciones_ms[j]=ms;}}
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
let peakRss=0,peakRssWindow=0,peakHeap=0,peakHeapWindow=0,peakOld=0,peakOldWindow=0,maxQueue=0,maxConnections=0,maxTotalConnections=0,app;
// Heap «viejo» = old + large object + code: excluye la generación joven (hasta 32 MB de ruido entre scavenges).
const heapViejo=()=>v8.getHeapSpaceStatistics().filter(s=>['old_space','large_object_space','code_space','code_large_object_space'].includes(s.space_name))
  .reduce((n,s)=>n+s.space_used_size,0);
const samples=setInterval(()=>{const {rss,heapUsed}=process.memoryUsage(),viejo=heapViejo();peakRss=Math.max(peakRss,rss);peakRssWindow=Math.max(peakRssWindow,rss);
  peakHeap=Math.max(peakHeap,heapUsed);peakHeapWindow=Math.max(peakHeapWindow,heapUsed);peakOld=Math.max(peakOld,viejo);peakOldWindow=Math.max(peakOldWindow,viejo);
  for(const p of pools){maxQueue=Math.max(maxQueue,p.waitingCount);maxConnections=Math.max(maxConnections,p.totalCount);}
  maxTotalConnections=Math.max(maxTotalConnections,[...pools].reduce((n,p)=>n+p.totalCount,0));},50);
const p95=xs=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1];
const sqlFijas=()=>[...fijas.values()].map(({duraciones_ms,...f})=>({...f,
  p95_ms:duraciones_ms.length?p95(duraciones_ms):null,muestras_p95:duraciones_ms.length}));
const compact=()=>{const windowPeak=peakRssWindow,heapWindowPeak=peakHeapWindow,oldWindowPeak=peakOldWindow;const m=process.memoryUsage(),viejo=heapViejo();
  peakRssWindow=m.rss;peakHeapWindow=m.heapUsed;peakOldWindow=viejo;
  return {rss_max_bytes:peakRss,rss_ventana_max_bytes:windowPeak,heap_max_bytes:peakHeap,heap_ventana_max_bytes:heapWindowPeak,
    heap_viejo_max_bytes:peakOld,heap_viejo_ventana_max_bytes:oldWindowPeak,
    // Instantánea al pedirlo: heap, memoria fuera del heap (Buffer, pg) y CPU acumulada del proceso de la API.
    memoria_ahora:{rss:m.rss,heap_total:m.heapTotal,heap_used:m.heapUsed,external:m.external,array_buffers:m.arrayBuffers},cpu_us:process.cpuUsage(),
    cola_max:maxQueue,conexiones_max_total:maxTotalConnections,versiones_tablero:estadisticasVersiones(),cache:estadisticasCache(),refrescador:app?.refrescador?.contadores??null,refrescador_lecturas:app?.refrescadorLecturas?.contadores??null};};
const stats=()=>({...compact(),recursos:process.resourceUsage(),memoria:process.memoryUsage(),cpu:process.cpuUsage(),
  diagnostico_event_loop:delay?{resolucion_ms:20,reloj:'performance.now; origen performance.timeOrigin',origen_epoch_ms:performance.timeOrigin,
    max_ms:Math.max(maxDelayMs??0,delay.count?delay.max/1e6:0),ventanas,actual:ventana(),ventanas_omitidas:ventanasOmitidas,
    sql_intervalos:intervalosSql,sql_omitidos:sqlOmitidos,pausas_gc:pausasGc,gc_omitidas:gcOmitidas}:null,
  cola_max:maxQueue,conexiones_max_por_pool:maxConnections,conexiones_max_total:maxTotalConnections,esperas_ms:waits,
  versiones,cambios,proyecciones,sql:[...queries.values()].sort((a,b)=>b.total_ms-a.total_ms).slice(0,40),sql_fijas:sqlFijas(),
  gc_expuesto:typeof globalThis.gc==='function'});
// Heap tras una recolección forzada (requiere --expose-gc en el hijo). Se pide en
// los valles entre oleadas; fuera de ellos distorsionaría la medición.
function heapTrasGc(){
  const expuesto=typeof globalThis.gc==='function',inicioGc=performance.now();
  if(expuesto)globalThis.gc();
  const m=process.memoryUsage(),viejo=heapViejo();
  // El suelo de la ventana siguiente es el heap ya recolectado: así el pico de la
  // próxima oleada mide su transitorio y no la basura pendiente de este valle.
  peakHeapWindow=m.heapUsed;peakRssWindow=m.rss;peakOldWindow=viejo;
  return {gc:expuesto,heap_used:m.heapUsed,heap_viejo:viejo,heap_total:m.heapTotal,rss:m.rss,external:m.external,array_buffers:m.arrayBuffers,
    instante_ms:performance.now(),duracion_ms:performance.now()-inicioGc};
}
function detenerMonitores(){clearInterval(samples);clearInterval(ventanasTimer);delay?.disable();}
async function close(){detenerMonitores();await app?.close();process.exit(0);}
// Cada petición del padre se responde con un mensaje del mismo tipo.
process.on('message',async m=>{if(m==='reset-sql'){queries.clear();waits.length=0;cutRequests.length=0;for(const f of fijas.values()){f.n=0;f.total_ms=0;f.max_ms=0;f.errores=0;f.duraciones_ms.length=0;f.por_ruta={};}process.send({tipo:'reset-sql'});}
  else if(m==='reset-cache'){reiniciarEstadisticasCache();reiniciarEstadisticasVersiones();process.send({tipo:'reset-cache'});}
  else if(m==='gc-heap')process.send({tipo:'gc-heap',...heapTrasGc()});
  else if(m==='stats')process.send({tipo:'stats',...stats()});
  else if(m==='cut-diagnostic')process.send({tipo:'cut-diagnostic',requests:cutRequests});
  else if(m==='stats-compact')process.send({tipo:'stats-compact',...compact()});else if(m==='stop')await close();});
process.once('disconnect',()=>void close());process.once('SIGTERM',()=>void close());
try{const start=performance.now();
  app=await nuevaApp({calentarConexiones:true,dispatcher:true,planificador:true,refrescador:true,registro:true});
  app.addHook('onRequest',(req,_reply,done)=>{rutaStorage.run(req.routeOptions?.url??req.url.split('?')[0],done);});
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
      if(cut&&cutRequests.length<DIAG_MAX){cut.end=performance.now();cut.status=reply.statusCode;cut.ruta=req.routeOptions?.url??null;cutRequests.push(cut);}
      done();
    });
  }
  // Modo remoto (relevo-remoto.mjs): escucha en la red privada del servicio. Este filtro es del envoltorio, no del ERP:
  // fuera del bucle local y de las direcciones privadas responde 403 antes de llegar a las rutas.
  const k=process.argv.indexOf('--escuchar'),host=k<0?'127.0.0.1':process.argv[k+1];
  if(!['127.0.0.1','::'].includes(host))throw Error('--escuchar admite 127.0.0.1 o ::');
  if(host==='::'){exigirSinDominioPublico();
    app.addHook('onRequest',(req,reply,done)=>{if(esPrivada(req.socket.remoteAddress))done();else reply.code(403).send({error:'solo red privada'});});}
  const url=await app.listen({host,port:0});
  process.send({tipo:'ready',url,arranque_ms:performance.now()-start,pid:process.pid,node:process.version,pool_max:config.db.max,
    gc_expuesto:typeof globalThis.gc==='function',phase_trace:process.env.P7_PHASE_TRACE==='1',
    // Límite de memoria de Node del proceso medido (sin --max-old-space-size: el que V8 deriva de la memoria del contenedor).
    heap_size_limit:v8.getHeapStatistics().heap_size_limit,exec_argv:process.execArgv,node_options:process.env.NODE_OPTIONS??null});
}catch(e){detenerMonitores();process.send({tipo:'error',mensaje:e.message});await app?.close();process.exit(1);}
