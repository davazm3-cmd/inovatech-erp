// Veinte identidades distintas por HTTP; API en proceso independiente, arranque habitual.
// Siempre mediante entorno-prueba.mjs. Los 403 esperados se separan de los errores de carga.
import {fork,execFileSync,execFile} from 'node:child_process';
import {request} from 'node:http';
import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync,openSync,closeSync,existsSync} from 'node:fs';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,relative} from 'node:path';
import {owner,config,sesion,USERS,capturarOrden} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
import pg from 'pg';
import {ejecutarCadenciaEscrituras} from './cadencia-escrituras.mjs';
import {ejecutarCadenciaFija,esperarHasta} from './cadencia-fija.mjs';
import {guardarCheckpointAtomico,resumirHoras} from './checkpoint-jornada.mjs';
import {ordenarRecursosRonda} from './orden-rondas.mjs';
import {evaluarAceptacionCincoMinutos} from './aceptacion-cinco-minutos.mjs';
import {evaluarRecursosCadenciaFija} from './aceptacion-cadencia-fija.mjs';
import {createDispatcher} from '../../../apps/api/src/dispatcher.js';
const arg=(key,def)=>{const i=process.argv.indexOf(key);return i<0?def:process.argv[i+1];};
const output=arg('--resultado',null),mode=arg('--modo','finanzas'),rounds=Number(arg('--rondas','3'));
const duration=Number(arg('--segundos','0')),think=Number(arg('--pausa-ms','1000'));
const writeThink=Number(arg('--intervalo-escritura-ms','10000'));
const jornada=process.argv.includes('--jornada-10h');
const cadenciaFija=process.argv.includes('--cadencia-fija')||jornada;
if(!output||!['finanzas','mixto'].includes(mode)||!Number.isInteger(rounds)||rounds<1||rounds>20)throw Error('Opciones inválidas');
// La jornada operativa confirmada dura diez horas; el arnés debe poder medirla completa.
if(!Number.isInteger(duration)||duration<0||duration>36000||!Number.isInteger(think)||think<100||think>60000
  ||!Number.isInteger(writeThink)||writeThink<1000||writeThink>600000)throw Error('Duración o pausa inválidas');
if(jornada&&(mode!=='mixto'||duration!==36000||think!==60000||writeThink!==360000
  ||!process.argv.includes('--escrituras')))throw Error('Jornada requiere modo mixto, 36 000 s, lectura 60 s y escritura 360 s');
if(cadenciaFija&&!jornada&&(mode!=='mixto'||duration<6000||duration>7200||think!==60000||writeThink!==360000
  ||!process.argv.includes('--escrituras')))throw Error('Cadencia fija requiere modo mixto, 6 000–7 200 s, lectura 60 s y escritura 360 s');
if(cadenciaFija&&(existsSync(output)||existsSync(output+'.checkpoint.json')||existsSync(output+'.api.log')))
  throw Error('Cadencia fija requiere --resultado nuevo; no se sobrescribe evidencia anterior');
if(process.argv.includes('--primero-corte-produccion')&&!process.argv.includes('--primera-fria'))throw Error('Primer corte requiere primera ronda fría');
await exigirBaseDePrueba(owner,config.db.database);
const estadoProyecciones=async()=> (await owner.query(`SELECT health_material_valid($1) AS material,
  health_custody_valid($1) AS custodia,health_production_valid($1) AS produccion,
  (SELECT fingerprint FROM health_material_state WHERE laboratory_id=$1) AS firma_material,
  health_material_fingerprint() AS firma_material_actual`,[config.labId])).rows[0];
const report={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base:config.db.database,
  protocolo:'API separada; HTTP nativo; 20 identidades y sesiones sintéticas distintas; no prueba 20 logins OIDC',modo:mode,
  primera_ronda:{primero_corte_produccion:process.argv.includes('--primero-corte-produccion'),negocio_precalentado:!process.argv.includes('--primera-fria'),
    autorizacion:process.argv.includes('--primera-fria')?'capacidades de sesión, sin lecturas previas de negocio':'sondeos previos de recursos'},
  perfil_cpu:process.argv.includes('--perfil-cpu'),diagnostico_event_loop:process.argv.includes('--diagnostico-event-loop'),
  jornada_10h:jornada,cadencia_fija:cadenciaFija,
  rondas:[],fallos:[],permisos:[],fecha:new Date().toISOString()};
report.proyecciones_iniciales=await estadoProyecciones();
const root=fileURLToPath(new URL('../../../apps/api/',import.meta.url));
const files=p=>readdirSync(p,{withFileTypes:true}).flatMap(x=>x.isDirectory()?files(join(p,x.name)):[join(p,x.name)]);
report.fuentes=Object.fromEntries([...files(join(root,'src')),...files(join(root,'migrations'))].map(p=>
  [relative(root,p),createHash('sha256').update(readFileSync(p)).digest('hex')]));
const shared=fileURLToPath(new URL('../../../shared/',import.meta.url));
Object.assign(report.fuentes,Object.fromEntries(files(shared).map(p=>['shared/'+relative(shared,p),createHash('sha256').update(readFileSync(p)).digest('hex')])));
const web=fileURLToPath(new URL('../../../apps/web/src/',import.meta.url));
Object.assign(report.fuentes,Object.fromEntries(files(web).map(p=>['web/'+relative(web,p),createHash('sha256').update(readFileSync(p)).digest('hex')])));
if(process.argv.includes('--preparar-cola')){
  const runtime=new pg.Pool(config.db),errores=[],dispatcher=createDispatcher(runtime,config,{onError:e=>errores.push(e.code??e.message)});
  const start=performance.now(),totales={events:0,published:0,failed:0,quarantined:0};
  try{for(let i=0;i<1000;i++){const s=await dispatcher.tick();for(const k of Object.keys(totales))totales[k]+=s[k];
    if(s.failed||s.quarantined||errores.length)throw Error('La preparación del outbox produjo errores');
    if(s.events===0)break;if(i===999)throw Error('Preparación del outbox incompleta');}
  }finally{await dispatcher.stop();await runtime.end();report.preparacion_cola={...totales,ms:performance.now()-start,errores,
    alcance:'Solo preparación de la copia: ticks reales seguidos, no acredita duración del vaciado con intervalo habitual de 5 s'};}
  report.proyecciones_tras_cola=await estadoProyecciones();
}
const profiles=mode==='finanzas'?['finanzas']:['admin','coordinador','direccion','calidad','tecnico'];
const people=[];
for(let i=0;i<20;i++){const id=randomUUID(),profile=profiles[i%profiles.length];
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`Concurrente ${i+1} · SINTÉTICO`]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$2,role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$3',[config.labId,id,USERS[profile]]);
  people.push({profile,s:await sesion(id)});
}
report.horizonte_inicial=(await owner.query('SELECT max(transaction_id)::text AS xid FROM health_changes WHERE laboratory_id=$1',[config.labId])).rows[0].xid;
const log=openSync(output+'.api.log','wx',0o600);
report.paralelismo_sql=process.argv.includes('--sin-paralelismo')?'desactivado solo para diagnóstico':'producto';
const api=fork(new URL('api-concurrente.mjs',import.meta.url),
  ['--sin-paralelismo','--diagnostico-event-loop'].filter(flag=>process.argv.includes(flag)),{
  stdio:['ignore',log,log,'ipc'],...(process.argv.includes('--perfil-cpu')?{execArgv:['--cpu-prof','--cpu-prof-dir=/private/tmp','--cpu-prof-name='+output.split('/').at(-1)+'.cpuprofile']}: {})});closeSync(log);
function message(tipo,timeout=15000){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>end(Error(`Sin mensaje ${tipo}`)),timeout);
  const received=m=>{if(m.tipo==='error')end(Error(m.mensaje));else if(m.tipo===tipo)end(null,m);};
  const exited=code=>end(Error(`API terminó ${code}`));
  function end(e,m){clearTimeout(timer);api.off('message',received);api.off('exit',exited);e?reject(e):resolve(m);}
  api.on('message',received);api.once('exit',exited);
});}
let base;
let timerDb,timerDocker,timerCheckpoint,probeDb=Promise.resolve(),probeDocker=Promise.resolve(),busyDb=false,busyDocker=false;
let jornadaEstado=null,cadenciaEstado=null,checkpointPendiente=Promise.resolve(),inicioSostenida=null;
report.recursos_db=[];report.recursos_docker=[];report.errores_medicion=[];
// Diez horas a 100 ms producirían 360 000 consultas de observación y distorsionarían la carga.
report.intervalos_recursos_ms={db:duration>300?5000:100,docker:duration>300?10000:1000};
function call(s,path,body,{key=randomUUID(),extraHeaders={}}={}){return new Promise(resolve=>{const start=performance.now(),data=body===undefined?null:JSON.stringify(body);
  const req=request(base+path,{method:data===null?'GET':'POST',headers:{connection:'close',cookie:`innovatech_session=${s.token}`,
    origin:config.origin,'x-csrf-token':s.csrf,...(data===null?{}:{'content-type':'application/json','content-length':Buffer.byteLength(data),'idempotency-key':key}),...extraHeaders}},res=>{
    const chunks=[];res.on('data',d=>chunks.push(d));res.on('error',e=>done(0,null,e.message));
    res.on('end',()=>{try{const bytes=Buffer.concat(chunks);done(res.statusCode,JSON.parse(bytes),null,bytes.length);}catch(e){done(0,null,e.message);}});
  });req.setTimeout(30000,()=>req.destroy(Error('CLIENT_TIMEOUT')));req.on('error',e=>done(0,null,e.message));req.end(data);
  function done(status,body,error,bytes=0){const end=performance.now();resolve({status,body,error,bytes,key,ms:end-start,startedAt:start,endedAt:end});}
});}
const resources=mode==='finanzas'?[
  {path:'/api/v1/finanzas/rentabilidad/ordenes',budget:1500},
]:[
  {path:'/api/v1/produccion/resumen',budget:2000},
  {path:'/api/v1/produccion/tablero/consultas',budget:2000,body:{},page:'/api/v1/produccion/tablero'},
  {path:'/api/v1/tablero/ordenes/consultas',budget:600,body:{},page:'/api/v1/tablero/ordenes'},
  {path:'/api/v1/inteligencia/salud',budget:2000},
  {path:'/api/v1/inventario/diferencias',budget:4000},
  {path:'/api/v1/finanzas/rentabilidad/ordenes',budget:1500},
  {path:'/api/v1/inventario/consumo-up/lista/consultas',budget:1000,body:{},page:'/api/v1/inventario/consumo-up/lista'},
];
const recursosHorarios=resources.flatMap(resource=>resource.page?
  [resource,{path:resource.page,budget:2000}]:[resource]);
const p95=xs=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1];
try{
  report.arranque=await message('ready');base=report.arranque.url;
  timerDb=setInterval(()=>{if(busyDb)return;busyDb=true;
    probeDb=owner.query(`SELECT count(*)::int AS conexiones,count(*) FILTER(WHERE state='active')::int AS activas,
      count(*) FILTER(WHERE state='idle in transaction')::int AS idle_en_transaccion,count(*) FILTER(WHERE wait_event_type='Lock')::int AS esperando_bloqueo
      FROM pg_stat_activity WHERE datname=current_database() AND usename=$1`,[config.db.user])
      .then(r=>report.recursos_db.push({...r.rows[0],offset_ms:inicioSostenida===null?null:performance.now()-inicioSostenida}))
      .catch(e=>report.errores_medicion.push(e.code??e.message)).finally(()=>{busyDb=false;});
  },report.intervalos_recursos_ms.db);
  if(process.env.ERP_COMPOSE_PROJECT==='inovatech-escala-20261009'&&config.db.port===55465)timerDocker=setInterval(()=>{
    if(busyDocker)return;busyDocker=true;probeDocker=new Promise(resolve=>execFile('docker',['stats','--no-stream','--format','{{json .}}','inovatech-escala-20261009-postgres-1'],{timeout:5000},(e,out)=>{
      if(e)report.errores_medicion.push('docker stats: '+e.message);
      else try{const s=JSON.parse(out);report.recursos_docker.push({cpu_pct_una_cpu:parseFloat(s.CPUPerc),memoria:s.MemUsage,pids:s.PIDs,
        offset_ms:inicioSostenida===null?null:performance.now()-inicioSostenida});}catch(e){report.errores_medicion.push(e.message);}
      busyDocker=false;resolve();}));
  },report.intervalos_recursos_ms.docker);
  if(report.arranque.arranque_ms>8000)report.fallos.push('Arranque >8 s');
  const allowed=new Map(),hashes=new Map();
  for(const profile of profiles){const s=people.find(p=>p.profile===profile).s,items=[];
    if(process.argv.includes('--primera-fria')){
      const identity=await call(s,'/api/v1/session');if(identity.status!==200)throw Error('No se pudo leer la autorización del perfil');
      const grants=identity.body.lab_capabilities;
      for(const resource of resources){const permission=resource.path.includes('/inteligencia/')?['inteligencia.leer']:
        resource.path.includes('/finanzas/')?['finanzas.leer']:resource.path.includes('/inventario/')?['inventario.leer']:
        resource.path.includes('/produccion/')?['produccion.leer','ordenes.leer']:['ordenes.leer'];
        if(permission.some(p=>grants.includes(p)))items.push(resource);
      }
      allowed.set(profile,items);continue;
    }
    for(const resource of resources){const r=await call(s,resource.path,resource.body);
      report.permisos.push({perfil:profile,ruta:resource.path,estado:r.status});
      if(r.status===(resource.body?201:200)){items.push(resource);
        if(mode==='finanzas')hashes.set(resource.path,createHash('sha256').update(JSON.stringify(r.body)).digest('hex'));
      }else if(r.status!==403)report.fallos.push(`Sondeo ${profile} ${resource.path}: ${r.status}`);
    }allowed.set(profile,items);
  }
  for(let round=0;round<rounds;round++){
    const samples=[];
    await Promise.all(people.map(async p=>{for(const resource of ordenarRecursosRonda(allowed.get(p.profile),round,process.argv.includes('--primero-corte-produccion'))){
      const r=await call(p.s,resource.path,resource.body);samples.push({ruta:resource.path,perfil:p.profile,status:r.status,ms:r.ms,bytes:r.bytes,error:r.error});
      if(r.status!==(resource.body?201:200))report.fallos.push(`Ronda ${round+1} ${resource.path}: ${r.status}`);
      if(mode==='finanzas'&&r.status===200){const hash=createHash('sha256').update(JSON.stringify(r.body)).digest('hex');
        if(!hashes.has(resource.path))hashes.set(resource.path,hash);else if(hash!==hashes.get(resource.path))report.fallos.push('Respuesta financiera distinta sin escrituras');}
      if(resource.page&&r.status===201){const page=await call(p.s,`${resource.page}?consulta_id=${r.body.consulta_id}&limit=50`);
        samples.push({ruta:resource.page,perfil:p.profile,status:page.status,ms:page.ms,bytes:page.bytes,error:page.error});
        if(page.status!==200||page.body.items.length>50)report.fallos.push('Página inválida');}
    }}));
    const grouped=Object.fromEntries([...new Set(samples.map(s=>s.ruta))].map(path=>{const xs=samples.filter(s=>s.ruta===path),budget=resources.find(r=>r.path===path)?.budget??2000;
      const metrics={n:xs.length,p95_ms:p95(xs.map(s=>s.ms)),max_ms:Math.max(...xs.map(s=>s.ms)),errores:xs.filter(s=>s.status!==200&&s.status!==201).length,presupuesto_ms:budget};
      if(metrics.p95_ms>budget)report.fallos.push(`Ronda ${round+1}: ${path} p95 >${budget}`);return [path,metrics];}));
    report.rondas.push({numero:round+1,recursos:grouped,muestras:samples});console.log(JSON.stringify({ronda:round+1,recursos:grouped}));
  }
  if(duration){
    const writer=await sesion('recepcion'),admin=await sesion('admin'),http={post:(s,path,body,opts)=>call(s,path,body,opts)};
    if(jornada){const pending=message('stats-compact');api.send('stats-compact');await pending;}
    if(jornada)guardarCheckpointAtomico(output+'.checkpoint.json',
      {version:1,estado:'preparado',final:false,commit:report.commit,base:report.base,
        guardado_epoch:new Date().toISOString()});
    const start=performance.now(),deadline=start+duration*1000,samples=[],writes=[],lecturasCadencia=[],escritoresCadencia=[],resultadosEscrituraCadencia=[];
    inicioSostenida=start;
    let ciclosEscritura=0;
    if(cadenciaFija&&!jornada){
      cadenciaEstado={lecturas:lecturasCadencia,escritores:escritoresCadencia,
        resultados_escritura:resultadosEscrituraCadencia,muestras:samples,escrituras:writes};
      const checkpoint=async(final=false)=>guardarCheckpointAtomico(output+'.checkpoint.json',{
        version:1,final,commit:report.commit,base:report.base,
        inicio_epoch:new Date(performance.timeOrigin+start).toISOString(),guardado_epoch:new Date().toISOString(),
        elapsed_ms:Math.min(duration*1000,Math.max(0,performance.now()-start)),
        plan:{lectores:20,intervalo_lectura_ms:think,intervalo_escritura_ms:writeThink,
          lecturas_previstas:20*Math.ceil(duration*1000/think),escrituras_previstas:Math.ceil(duration*1000/writeThink)},
        ...cadenciaEstado,recursos_db:report.recursos_db,recursos_docker:report.recursos_docker,
        fallos:report.fallos,errores_medicion:report.errores_medicion});
      cadenciaEstado.checkpoint=checkpoint;
      await checkpoint();
      timerCheckpoint=setInterval(()=>{checkpointPendiente=checkpointPendiente.then(()=>checkpoint())
        .catch(e=>report.fallos.push(`Checkpoint de cadencia: ${e.message}`));},60_000);
    }
    if(jornada){
      jornadaEstado={inicio:start,muestras:samples,escrituras:writes,lecturas:[],escritores:[],
        resultados_escritura:[],api_horarias:[]};
      const checkpoint=async(final=false)=>{
        const elapsed=Math.min(duration*1000,Math.max(0,performance.now()-start));
        const complete=Math.floor(elapsed/3_600_000);
        while(jornadaEstado.api_horarias.length<complete){
          const hour=jornadaEstado.api_horarias.length+1;
          try{const pending=message('stats-compact');api.send('stats-compact');const s=await pending;
            jornadaEstado.api_horarias.push({hora:hour,rss_ventana_max_bytes:s.rss_ventana_max_bytes,
              rss_max_acumulado_bytes:s.rss_max_bytes,cola_max:s.cola_max,conexiones_max:s.conexiones_max_total,
              captura_offset_ms:performance.now()-start});
          }catch(e){report.fallos.push(`Estadísticas API hora ${hour}: ${e.message}`);
            jornadaEstado.api_horarias.push({hora:hour,error:e.message});}
        }
        const ventanas=resumirHoras({duracionMs:duration*1000,muestras:samples,lecturas:jornadaEstado.lecturas,
          escritores:jornadaEstado.escritores,escrituras:writes,resultadosEscritura:jornadaEstado.resultados_escritura,
          recursosDb:report.recursos_db,
          recursosDocker:report.recursos_docker,apiHorarias:jornadaEstado.api_horarias,recursos:recursosHorarios});
        guardarCheckpointAtomico(output+'.checkpoint.json',{version:1,final,commit:report.commit,base:report.base,
          inicio_epoch:new Date(performance.timeOrigin+start).toISOString(),guardado_epoch:new Date().toISOString(),
          elapsed_ms:elapsed,plan:{lectores:20,intervalo_lectura_ms:think,intervalo_escritura_ms:writeThink,
            lecturas_previstas:20*Math.ceil(duration*1000/think),escrituras_previstas:Math.ceil(duration*1000/writeThink)},
          lecturas:jornadaEstado.lecturas,escritores:jornadaEstado.escritores,escrituras:writes,
          resultados_escritura:jornadaEstado.resultados_escritura,muestras:samples,
          ventanas,api_horarias:jornadaEstado.api_horarias,recursos_db:report.recursos_db,
          recursos_docker:report.recursos_docker,fallos:report.fallos,errores_medicion:report.errores_medicion});
      };
      jornadaEstado.checkpoint=checkpoint;
      const programarCheckpoint=()=>{checkpointPendiente=checkpointPendiente.then(()=>checkpoint())
        .catch(e=>report.fallos.push(`Checkpoint de jornada: ${e.message}`));};
      timerCheckpoint=setInterval(programarCheckpoint,60_000);
    }
    const read=async(p,index,slot)=>{
        const rs=allowed.get(p.profile),resource=rs[(index+slot)%rs.length];
        const r=await call(p.s,resource.path,resource.body);
        samples.push({ruta:resource.path,perfil:p.profile,actor:index,status:r.status,ms:r.ms,
          bytes:r.bytes,error:r.error,inicio_ms:r.startedAt-start,fin_ms:r.endedAt-start,
          ...(cadenciaFija?{programado_ms:slot*think}: {})});
        if(r.status!==(resource.body?201:200))report.fallos.push(`Sostenida ${resource.path}: ${r.status}`);
        if(resource.page&&r.status===201){const page=await call(p.s,`${resource.page}?consulta_id=${r.body.consulta_id}&limit=50`);
          if(cadenciaFija||(mode==='mixto'&&duration===300))samples.push({ruta:resource.page,perfil:p.profile,actor:index,status:page.status,ms:page.ms,
            bytes:page.bytes,error:page.error,inicio_ms:page.startedAt-start,fin_ms:page.endedAt-start,programado_ms:slot*think});
          if(page.status!==200||!Array.isArray(page.body?.items)||page.body.items.length>50)report.fallos.push('Página sostenida inválida');}
    };
    const load=people.map(async(p,index)=>{
      const rs=allowed.get(p.profile);
      if(!rs?.length){report.fallos.push(`Jornada sin rutas autorizadas: ${p.profile}`);return;}
      if(cadenciaFija){await ejecutarCadenciaFija({inicio:start,deadline,intervaloMs:think,atrasoMaxMs:5_000,
        ejecutar:slot=>read(p,index,slot),evento:e=>{
          const item={actor:index,...e};
          if(jornada)jornadaEstado.lecturas.push(item);else lecturasCadencia.push(item);
        }});return;}
      let slot=0;while(performance.now()<deadline){await read(p,index,slot++);
        await new Promise(resolve=>setTimeout(resolve,Math.min(think,Math.max(0,deadline-performance.now()))));}
    });
    if(process.argv.includes('--escrituras')){
      const writeCycle=async(slot=0)=>{const inicioEscritura=performance.now();
        try{const created=await capturarOrden(http,writer,{patient:'Concurrencia sostenida · SINTÉTICO'});
          const path=`/api/v1/tablero/ordenes/${created.orderId}`,detail=await call(admin,path);
          if(detail.status!==200)throw Error('No se leyó la orden capturada');
          const changed=await call(admin,path+'/datos',{expected_revision:detail.body.revision,priority:'urgente',reason:'Corrección de prioridad · SINTÉTICO'});
          if(changed.status!==200)throw Error('No se corrigió la prioridad');
          const cancelled=await call(admin,path+'/cancelacion',{expected_revision:changed.body.revision,reason:'Cancelación de prueba · SINTÉTICO'});
          if(cancelled.status!==200)throw Error('No se canceló la orden');
          const verified=await call(admin,path);
          if(verified.status!==200||verified.body.estado_general!=='cancelada')throw Error('Cancelación no visible');
          writes.push({order_id:created.orderId,captura:201,correccion:200,cancelacion:200,visible:true,
            inicio_ms:inicioEscritura-start,fin_ms:performance.now()-start,
            ...(cadenciaFija?{programado_ms:slot*writeThink,ms:performance.now()-inicioEscritura}: {})});
          if(cadenciaFija){const result={programado_ms:slot*writeThink,estado:'ok',ms:performance.now()-inicioEscritura};
            if(jornada)jornadaEstado.resultados_escritura.push(result);else resultadosEscrituraCadencia.push(result);}
        }catch(e){report.fallos.push('Escritura sostenida: '+e.message);
          if(cadenciaFija){const result={programado_ms:slot*writeThink,estado:'error',ms:performance.now()-inicioEscritura,error:e.message};
            if(jornada)jornadaEstado.resultados_escritura.push(result);else resultadosEscrituraCadencia.push(result);}}
      };
      load.push((cadenciaFija?ejecutarCadenciaFija({inicio:start,deadline,intervaloMs:writeThink,atrasoMaxMs:5_000,
        ejecutar:writeCycle,evento:e=>{if(jornada)jornadaEstado.escritores.push(e);else escritoresCadencia.push(e);}})
        :ejecutarCadenciaEscrituras({deadline,intervaloMs:writeThink,escribir:writeCycle}))
        .then(result=>{ciclosEscritura=cadenciaFija?result.iniciados:result;}));
    }
    await Promise.all(load);
    if(cadenciaFija&&!jornada)await esperarHasta(deadline);
    if(cadenciaFija&&!jornada){
      const lecturasOmitidas=lecturasCadencia.filter(e=>e.tipo==='omitido').length;
      const escriturasOmitidas=escritoresCadencia.filter(e=>e.tipo==='omitido').length;
      report.cadencia={lecturas:lecturasCadencia,escritores:escritoresCadencia,
        lecturas_programadas:lecturasCadencia.length,lecturas_omitidas:lecturasOmitidas,
        escrituras_programadas:escritoresCadencia.length,escrituras_omitidas:escriturasOmitidas,
        resultados_escritura:resultadosEscrituraCadencia,checkpoint:output+'.checkpoint.json'};
      if(lecturasOmitidas||escriturasOmitidas)report.fallos.push(`Cadencia fija: ${lecturasOmitidas} lecturas y ${escriturasOmitidas} escrituras omitidas`);
    }
    if(jornada){await esperarHasta(deadline);
      clearInterval(timerCheckpoint);await checkpointPendiente;
      await jornadaEstado.checkpoint(true);
      const lecturas=jornadaEstado.lecturas,escritores=jornadaEstado.escritores;
      if(lecturas.length!==12_000||lecturas.some(e=>e.tipo==='omitido'))
        report.fallos.push(`Jornada lecturas: ${lecturas.filter(e=>e.tipo==='inicio').length}/12000; ${lecturas.filter(e=>e.tipo==='omitido').length} omitidas`);
      if(escritores.length!==100||escritores.some(e=>e.tipo==='omitido')||writes.length!==100)
        report.fallos.push(`Jornada escrituras: ${writes.length}/100; ${escritores.filter(e=>e.tipo==='omitido').length} omitidas`);
      report.jornada={lecturas_programadas:lecturas.length,lecturas_iniciadas:lecturas.filter(e=>e.tipo==='inicio').length,
        lecturas_omitidas:lecturas.filter(e=>e.tipo==='omitido').length,escrituras_programadas:escritores.length,
        escrituras_iniciadas:escritores.filter(e=>e.tipo==='inicio').length,escrituras_omitidas:escritores.filter(e=>e.tipo==='omitido').length,
        checkpoint:output+'.checkpoint.json',ventanas:resumirHoras({duracionMs:duration*1000,muestras:samples,
          lecturas,escritores,escrituras:writes,resultadosEscritura:jornadaEstado.resultados_escritura,
          recursosDb:report.recursos_db,recursosDocker:report.recursos_docker,
          apiHorarias:jornadaEstado.api_horarias,recursos:recursosHorarios})};
      for(const hora of report.jornada.ventanas){for(const [path,metric] of Object.entries(hora.rutas)){
        if(metric.n===0||metric.errores||metric.p95_ms>metric.presupuesto_ms)
          report.fallos.push(`Hora ${hora.hora} ${path}: n=${metric.n}, errores=${metric.errores}, p95=${metric.p95_ms}`);
      }if(hora.lecturas.programadas!==1200||hora.lecturas.iniciadas!==1200)
        report.fallos.push(`Hora ${hora.hora}: lecturas ${hora.lecturas.iniciadas}/1200`);
      if(hora.escritor.programados!==10||hora.escritor.confirmados!==10||hora.escritor.fallidos||hora.escritor.omitidos)
        report.fallos.push(`Hora ${hora.hora}: escritor ${hora.escritor.confirmados}/10, fallidos=${hora.escritor.fallidos}, omitidos=${hora.escritor.omitidos}`);
      if(hora.recursos.api_rss_max_bytes===null||!hora.recursos.muestras_db||!hora.recursos.muestras_docker)
        report.fallos.push(`Hora ${hora.hora}: recursos incompletos`);
      if(hora.recursos.api_rss_max_bytes>512*1024*1024)
        report.fallos.push(`Hora ${hora.hora}: RSS API >512 MiB`);}
      if(report.errores_medicion.length)report.fallos.push(`Jornada: ${report.errores_medicion.length} errores de medición`);
    }
    report.sostenida={segundos:duration,ms:performance.now()-start,pausa_ms:think,intervalo_escritura_ms:writeThink,ciclos_escritura:ciclosEscritura,escrituras:writes,muestras:samples,
      recursos:Object.fromEntries((mode==='mixto'&&(duration===300||cadenciaFija)?recursosHorarios:resources).map(resource=>{const xs=samples.filter(x=>x.ruta===resource.path);
        const metrics={n:xs.length,p95_ms:xs.length?p95(xs.map(x=>x.ms)):null,presupuesto_ms:resource.budget};
        if(xs.length&&metrics.p95_ms>resource.budget)report.fallos.push(`Sostenida ${resource.path} p95 >${resource.budget}`);return [resource.path,metrics];}))};
    if(cadenciaFija&&!jornada){
      for(const [path,metrics] of Object.entries(report.sostenida.recursos))
        if(metrics.n<100)report.fallos.push(`Cadencia fija ${path}: ${metrics.n}/100 muestras`);
      if(!writes.length)report.fallos.push('Cadencia fija sin escritura confirmada');
    }
    console.log(JSON.stringify({sostenida:report.sostenida.recursos,escrituras:writes.length}));
  }
  const pending=message('stats');api.send('stats');report.api=await pending;
  const ws=report.api.esperas_ms;report.api.esperas={n:ws.length,p95_ms:p95(ws),max_ms:Math.max(...ws)};delete report.api.esperas_ms;
  report.db_final=(await owner.query(`SELECT state,wait_event_type,count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 GROUP BY state,wait_event_type`,[config.db.user])).rows;
  report.marcadores_orden_sin_consumir=(await owner.query('SELECT count(*)::int AS n FROM history_new_orders')).rows[0].n;
  if(report.marcadores_orden_sin_consumir!==0)report.fallos.push('Marcadores de orden nueva sin consumir al finalizar');
  const marks=(await owner.query('SELECT transaction_id::text AS xid FROM health_changes WHERE laboratory_id=$1 AND transaction_id>$2::xid8',[config.labId,report.horizonte_inicial])).rows.map(x=>x.xid);
  report.marcas_durante=marks.length;report.causas_marcas=[];
  report.proyecciones_finales=await estadoProyecciones();
  for(const table of ['business_events','event_deliveries','notifications','operations','read_queries','read_query_items','users','stock_reservations','health_material_facts']){
    const rows=(await owner.query(`SELECT xmin::text AS xid,count(*)::int AS filas FROM ${table} WHERE laboratory_id=$1 AND xmin::text=ANY($2::text[]) GROUP BY xmin::text`,[config.labId,marks])).rows;
    if(rows.length)report.causas_marcas.push({tabla:table,transacciones:rows});
  }
  if(report.db_final.some(x=>x.state==='idle in transaction'))report.fallos.push('Conexión idle in transaction al finalizar');
}catch(e){report.fallos.push(e.message);}
finally{
  clearInterval(timerDb);clearInterval(timerDocker);clearInterval(timerCheckpoint);
  await probeDb;await probeDocker;await checkpointPendiente;
  if(mode==='mixto'&&duration===300&&!jornada)report.fallos.push(...evaluarAceptacionCincoMinutos({
    sostenida:report.sostenida,recursosEsperados:recursosHorarios.map(r=>r.path),api:report.api,
    protocolo:{primeraFria:process.argv.includes('--primera-fria'),escrituras:process.argv.includes('--escrituras'),
      pausaMs:think,intervaloEscrituraMs:writeThink,proyecto:process.env.ERP_COMPOSE_PROJECT,puerto:config.db.port},
    recursosDb:report.recursos_db,recursosDocker:report.recursos_docker,erroresMedicion:report.errores_medicion}));
  if(cadenciaFija&&!jornada)report.fallos.push(...evaluarRecursosCadenciaFija({
    duracionSegundos:duration,api:report.api,recursosDb:report.recursos_db,
    recursosDocker:report.recursos_docker,erroresMedicion:report.errores_medicion}));
  if(jornadaEstado)try{await jornadaEstado.checkpoint(true);}catch(e){report.fallos.push(`Checkpoint final: ${e.message}`);}
  if(cadenciaEstado)try{await cadenciaEstado.checkpoint(true);}catch(e){report.fallos.push(`Checkpoint final de cadencia: ${e.message}`);}
  if(api.exitCode===null){const stopped=new Promise(resolve=>api.once('exit',resolve));api.send('stop');
    const timer=setTimeout(()=>api.kill('SIGTERM'),10000);await stopped;clearTimeout(timer);}
  await owner.end();report.aprobado=report.fallos.length===0;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});
}
if(!report.aprobado)process.exitCode=1;
