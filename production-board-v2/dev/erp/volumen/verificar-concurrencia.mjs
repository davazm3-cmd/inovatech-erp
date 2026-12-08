// Veinte identidades distintas por HTTP; API en proceso independiente, arranque habitual.
// Siempre mediante entorno-prueba.mjs. Los 403 esperados se separan de los errores de carga.
import {fork,execFileSync,execFile} from 'node:child_process';
import {request} from 'node:http';
import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync,appendFileSync,openSync,closeSync,existsSync} from 'node:fs';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,relative} from 'node:path';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {owner,config,sesion,USERS,capturarOrden,ALMACEN_PRINCIPAL} from '../../../apps/api/test-erp/helpers.js';
import {digest} from '../../../apps/api/src/security.js';
import {exigirBaseDePrueba} from './comun.mjs';
import pg from 'pg';
import {ejecutarCadenciaEscrituras} from './cadencia-escrituras.mjs';
import {ejecutarCadenciaFija,esperarHasta} from './cadencia-fija.mjs';
import {guardarCheckpointAtomico,resumirHoras} from './checkpoint-jornada.mjs';
import {ordenarRecursosRonda} from './orden-rondas.mjs';
import {evaluarAceptacionCincoMinutos} from './aceptacion-cinco-minutos.mjs';
import {evaluarRecursosCadenciaFija} from './aceptacion-cadencia-fija.mjs';
import {resumirOleadas} from './oleadas.mjs';
import {evaluarSoloProduccion} from './aceptacion-solo-produccion.mjs';
import {createDispatcher} from '../../../apps/api/src/dispatcher.js';
import {HORARIO_COPIA,RUTAS_SONDEO,INTERVALO_SONDEO_MS,ROL_ESCRITURA,crearEscritorUsoReal,densidadFrontera,ejecutarPlanAbierto,leerDesfase,leerHorario,planEscrituras} from './uso-real.mjs';
import {LECTURA_TRAS_ESCRIBIR,edadFoto,listaDe,resumenFrescura} from './frescura-listas.mjs';
import {evaluarUsoReal} from './aceptacion-uso-real.mjs';
import {validarForma,evaluarContraste,toleranciaCapturas,SQL_ORDENES_A_LA_HORA,DIAS_VENTANA_ORDENES} from './contenido-uso-real.mjs';
import {poolRuntime} from '../../../apps/api/src/conexiones.js';
const arg=(key,def)=>{const i=process.argv.indexOf(key);return i<0?def:process.argv[i+1];};
// --usuarios N: actores simultáneos (20 por omisión, el protocolo P6/P7).
const USUARIOS=Number(arg('--usuarios','20'));
if(!Number.isInteger(USUARIOS)||USUARIOS<1||USUARIOS>200)throw Error('--usuarios: entero de 1 a 200');
const output=arg('--resultado',null),mode=arg('--modo','finanzas'),rounds=Number(arg('--rondas','3'));
const duration=Number(arg('--segundos','0')),think=Number(arg('--pausa-ms','1000'));
const writeThink=Number(arg('--intervalo-escritura-ms','10000'));
const jornada=process.argv.includes('--jornada-10h');
const cadenciaFija=process.argv.includes('--cadencia-fija')||jornada;
// Protocolo «solo Producción» (plan P7 §1): los 20 actores ejecutan por turno la
// cadena Resumen → POST corte → GET página con cadencia fija de --pausa-ms.
const soloRutas=arg('--solo-rutas',null);
const escrituraEnMs=Number(arg('--escritura-en-ms','0'));
const escrituraUp=process.argv.includes('--escritura-up');
if(soloRutas!==null&&soloRutas!=='produccion')throw Error('--solo-rutas admite solo «produccion»');
if(soloRutas&&(mode!=='mixto'||cadenciaFija))throw Error('--solo-rutas produccion requiere --modo mixto sin --cadencia-fija ni jornada');
if(soloRutas&&think<5000)throw Error('--solo-rutas produccion requiere --pausa-ms >= 5000 (el protocolo usa 60 000)');
if(escrituraUp&&!soloRutas&&duration===300)throw Error('--escritura-up no es la escritura de la puerta mixta de 300 s; úsala con --solo-rutas produccion u otra duración');
if(!Number.isInteger(escrituraEnMs)||escrituraEnMs<0||escrituraEnMs>36000000)throw Error('--escritura-en-ms inválido');
if((escrituraEnMs||escrituraUp)&&(cadenciaFija||!process.argv.includes('--escrituras')))throw Error('--escritura-en-ms y --escritura-up requieren --escrituras sin cadencia fija ni jornada');
if(escrituraEnMs&&escrituraEnMs>=duration*1000)throw Error('--escritura-en-ms debe caer dentro de la fase sostenida');
// gc() forzado en los valles: solo con cadencia (oleadas sincronizadas) o si se pide expresamente en mixto libre.
const vallesGc=process.argv.includes('--valles-gc');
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
// Prueba de uso real (docs/ERP-P7-USO-REAL-PLAN.md): escritor al ritmo de los datos de ejemplo y lectores como el navegador,
// sin rondas previas (la API arranca fría, como en la mañana) y con la autorización de las capacidades de cada sesión.
const usoReal=process.argv.includes('--uso-real');
// Sin gc() forzado en uso real (David, 2026-11-19): --valles-gc se rechaza; la puerta en caliente tampoco lo pide.
if(usoReal&&vallesGc)throw Error('--uso-real no admite --valles-gc: sin gc() forzado durante el calentamiento ni la hora');
if(usoReal&&(mode!=='mixto'||cadenciaFija||soloRutas||process.argv.includes('--escrituras')||!process.argv.includes('--primera-fria')
  ||think!==INTERVALO_SONDEO_MS||duration<600||duration>36000))
  throw Error('--uso-real requiere --modo mixto, --primera-fria, --pausa-ms 60000 y 600–36 000 s, sin --escrituras, cadencia fija, jornada ni --solo-rutas');
// Horario de la copia: 8-16 tal como se generó, u 8-20 si reanclar.mjs --horario 8-20 la estiró antes (plan §2).
const horarioArg=process.argv.includes('--horario')?process.argv[process.argv.indexOf('--horario')+1]:null;
if(horarioArg!==null&&!usoReal)throw Error('--horario solo con --uso-real');
if(process.argv.includes('--autor-lee')&&!usoReal)throw Error('--autor-lee solo con --uso-real');
const horario=horarioArg===null?HORARIO_COPIA:leerHorario(horarioArg);
if(usoReal&&(existsSync(output)||existsSync(output+'.parcial.jsonl')))throw Error('Uso real requiere --resultado nuevo; no se sobrescribe evidencia anterior');
await exigirBaseDePrueba(owner,config.db.database);
// Consultas del cierre del arnés (no medidas): su propio tiempo límite, sin cambiar el del pool del owner.
const consultaCierre=async(sql,params)=>{const c=await owner.connect();
  try{await c.query('BEGIN');await c.query("SET LOCAL statement_timeout='120s'");const r=await c.query(sql,params);await c.query('COMMIT');return r;}
  catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}};
const estadoProyecciones=async()=> (await owner.query(`SELECT health_material_valid($1) AS material,
  health_custody_valid($1) AS custodia,health_production_valid($1) AS produccion,
  (SELECT fingerprint FROM health_material_state WHERE laboratory_id=$1) AS firma_material,
  health_material_fingerprint() AS firma_material_actual`,[config.labId])).rows[0];
const report={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base:config.db.database,
  protocolo:`API separada; HTTP nativo; ${USUARIOS} identidades y sesiones sintéticas distintas; no prueba logins OIDC`,usuarios:USUARIOS,modo:mode,
  primera_ronda:{primero_corte_produccion:process.argv.includes('--primero-corte-produccion'),negocio_precalentado:!process.argv.includes('--primera-fria'),
    autorizacion:process.argv.includes('--primera-fria')?'capacidades de sesión, sin lecturas previas de negocio':'sondeos previos de recursos'},
  perfil_cpu:process.argv.includes('--perfil-cpu'),diagnostico_event_loop:process.argv.includes('--diagnostico-event-loop'),
  jornada_10h:jornada,cadencia_fija:cadenciaFija,
  protocolo_p7:{solo_rutas:soloRutas,escritura_en_ms:escrituraEnMs,escritura_up:escrituraUp,cadencia_ms:soloRutas?think:null,valles_gc:vallesGc,
    phase_trace:process.env.P7_PHASE_TRACE==='1',
    escrituras_previstas:process.argv.includes('--escrituras')?Math.max(1,Math.ceil((duration*1000-escrituraEnMs)/writeThink)):0,
    // Protocolo fijo del plan P7 §1: misma pausa, intervalo de escritura, primera ronda fría, corte primero, cola preparada, contenedor y puerto.
    canonico:think===60_000&&writeThink===360_000&&duration===300&&['--primera-fria','--primero-corte-produccion','--preparar-cola','--escrituras'].every(f=>process.argv.includes(f))
      &&process.env.ERP_COMPOSE_PROJECT==='inovatech-escala-20261009'&&config.db.port===55465},
  rondas:[],fallos:[],permisos:[],fecha:new Date().toISOString()};
report.inicio_db=(await owner.query('SELECT clock_timestamp() AS t')).rows[0].t.toISOString();
// Entorno medido: configuración de PostgreSQL y cuota del contenedor (distingue las corridas (a) y (b) del sprint 0).
report.entorno={pg_settings:Object.fromEntries((await owner.query(`SELECT name,current_setting(name) AS valor,source FROM pg_settings
  WHERE name IN ('shared_buffers','work_mem','effective_cache_size','jit','max_connections','maintenance_work_mem','max_parallel_workers_per_gather','server_version')`)).rows.map(r=>[r.name,{valor:r.valor,origen:r.source}]))};
if(process.env.ERP_COMPOSE_PROJECT==='inovatech-escala-20261009'&&config.db.port===55465)try{
  const inspect=JSON.parse(execFileSync('docker',['inspect','inovatech-escala-20261009-postgres-1','--format','{{json .HostConfig}}'],{encoding:'utf8'}));
  report.entorno.contenedor={nano_cpus:inspect.NanoCpus,memoria_bytes:inspect.Memory,shm_bytes:inspect.ShmSize};
}catch(e){report.errores_medicion.push('docker inspect: '+e.message);}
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
  const runtime=poolRuntime(config),errores=[],dispatcher=createDispatcher(runtime,config,{onError:e=>errores.push(e.code??e.message)});runtime.on('error',e=>errores.push(e.code??e.message));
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
for(let i=0;i<USUARIOS;i++){const id=randomUUID(),profile=profiles[i%profiles.length];
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`Concurrente ${i+1} · SINTÉTICO`]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$2,role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$3',[config.labId,id,USERS[profile]]);
  people.push({profile,s:await sesion(id)});
}
report.horizonte_inicial=(await owner.query('SELECT max(transaction_id)::text AS xid FROM health_changes WHERE laboratory_id=$1',[config.labId])).rows[0].xid;
const log=openSync(output+'.api.log','wx',0o600);
report.paralelismo_sql=process.argv.includes('--sin-paralelismo')?'desactivado solo para diagnóstico':'producto';
// --expose-gc solo habilita la sonda de heap en los valles; no cambia la carga.
// D-A3: con --api-contenedor <imagen> la API corre en un contenedor Linux (imagen de Dockerfile.api) tras un puente con el
// mismo IPC (api-contenedor.mjs); el informe añade VmRSS y VmHWM de /proc. Sin perfil de CPU en ese modo.
const imagenContenedor=arg('--api-contenedor',null);
if(imagenContenedor&&process.argv.includes('--perfil-cpu'))throw Error('--perfil-cpu no se admite con --api-contenedor');
// Modo remoto (David, 2026-11-19): con --api-remota <url del relevo> la API corre en otro servicio de Railway
// (relevo-remoto.mjs) y este proceso solo genera la carga; mismo IPC por api-remota.mjs, solo por la red privada.
const apiRemota=arg('--api-remota',null);
if(apiRemota&&(imagenContenedor||process.argv.includes('--perfil-cpu')))throw Error('--api-remota no se combina con --api-contenedor ni --perfil-cpu');
report.api_remota=apiRemota;
const api=fork(new URL(apiRemota?'api-remota.mjs':imagenContenedor?'api-contenedor.mjs':'api-concurrente.mjs',import.meta.url),
  [...(imagenContenedor?['--imagen',imagenContenedor]:[]),...(apiRemota?['--url',apiRemota]:[]),
    ...['--sin-paralelismo','--diagnostico-event-loop','--sql-detalle','--p6-cut-diagnostic'].filter(flag=>process.argv.includes(flag))],{
  stdio:['ignore',log,log,'ipc'],execArgv:['--expose-gc',...(process.argv.includes('--perfil-cpu')?['--cpu-prof','--cpu-prof-dir=/private/tmp','--cpu-prof-name='+output.split('/').at(-1)+'.cpuprofile']:[])]});closeSync(log);
let deteniendo=false;
api.once('exit',(code,signal)=>{if(!deteniendo)report.fallos.push(`API terminó durante la corrida: código ${code}, señal ${signal}`);});
function message(tipo,timeout=15000){if(api.exitCode!==null||api.signalCode!==null)return Promise.reject(Error(`API terminada antes de ${tipo}`));
  return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>end(Error(`Sin mensaje ${tipo}`)),timeout);
  const received=m=>{if(m.tipo==='error')end(Error(m.mensaje));else if(m.tipo===tipo)end(null,m);};
  const exited=code=>end(Error(`API terminó ${code}`));
  function end(e,m){clearTimeout(timer);api.off('message',received);api.off('exit',exited);e?reject(e):resolve(m);}
  api.on('message',received);api.once('exit',exited);
});}
api.on('error',e=>report.errores_medicion.push('ipc: '+e.message));
const pedir=tipo=>{if(!api.connected||api.exitCode!==null)return Promise.reject(Error(`API no disponible para ${tipo}`));const pending=message(tipo);try{api.send(tipo);}catch(e){return Promise.reject(e);}return pending;};
let base;
let timerDb,timerDocker,timerCheckpoint,probeDb=Promise.resolve(),probeDocker=Promise.resolve(),busyDb=false,busyDocker=false;
let jornadaEstado=null,cadenciaEstado=null,checkpointPendiente=Promise.resolve(),inicioSostenida=null;
report.recursos_db=[];report.recursos_docker=[];report.errores_medicion=[];
// Un cliente inactivo cortado por Postgres (p. ej. reinicio tras OOM) emite 'error' en el pool: sin oyente tumbaba el arnés
// y se perdía la hora completa (ur_pesado_1016_mac). Se registra; las consultas siguientes fallan y quedan en el informe.
owner.on('error',e=>report.errores_medicion.push('pool owner: '+e.message));
// Diez horas a 100 ms producirían 360 000 consultas de observación y distorsionarían la carga.
report.intervalos_recursos_ms={db:duration>300?5000:100,docker:duration>300?10000:1000};
let enVuelo=0;
function call(s,path,body,{key=randomUUID(),extraHeaders={}}={}){return new Promise(resolve=>{const start=performance.now(),data=body===undefined?null:JSON.stringify(body);enVuelo++;
  const req=request(base+path,{method:data===null?'GET':'POST',headers:{connection:'close',cookie:`innovatech_session=${s.token}`,
    origin:config.origin,'x-csrf-token':s.csrf,...(data===null?{}:{'content-type':'application/json','content-length':Buffer.byteLength(data),'idempotency-key':key}),...extraHeaders}},res=>{
    const chunks=[];res.on('data',d=>chunks.push(d));res.on('error',e=>done(0,null,e.message));
    res.on('end',()=>{try{const bytes=Buffer.concat(chunks);done(res.statusCode,JSON.parse(bytes),null,bytes.length);}catch(e){done(0,null,e.message);}});
  });req.setTimeout(30000,()=>req.destroy(Error('CLIENT_TIMEOUT')));req.on('error',e=>done(0,null,e.message));req.end(data);
  let resuelto=false;
  function done(status,body,error,bytes=0){if(resuelto)return;resuelto=true;enVuelo--;const end=performance.now();resolve({status,body,error,bytes,key,ms:end-start,startedAt:start,endedAt:end});}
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
// Solo Producción: las dos rutas y su página; los demás módulos no se leen.
const soloProduccion=soloRutas==='produccion';
if(soloProduccion){const produccion=resources.filter(r=>r.path.startsWith('/api/v1/produccion/'));resources.length=0;resources.push(...produccion);
  recursosHorarios.length=0;recursosHorarios.push(...resources.flatMap(resource=>resource.page?[resource,{path:resource.page,budget:2000}]:[resource]));}
const presupuestos=Object.fromEntries(recursosHorarios.map(r=>[r.path,r.budget]));
const p95=xs=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1];
// Fase de uso real (plan §3, sprint 0): las 20 personas tienen el ERP abierto y visible; cada una sondea el Dashboard y
// los avisos cada 60 s sin esperar al sondeo anterior (como setInterval del navegador) y, medio minuto después, lee una ruta
// de navegación con la rotación de la prueba mixta. Las escrituras siguen el plan abierto por tipo (uso-real.mjs).
// Puertas 2 y 3 (David, 2026-11-19, punto 11), con la API ya calentada por el sondeo de permisos: Unidades, Historial y el
// resumen de producción, 6 veces seguidas cada una con una sesión de administración. Las cachés unidades e historial deben
// acertar (hit) y no reconstruir por «coverage»; la mediana de las llamadas 2–6 del resumen no debe ser claramente peor que
// la de los escalones del 2026-11-18 (regla en el archivo de referencia). Si falla, la hora no se corre.
const referenciaCaliente=arg('--puerta-caliente',null);
async function puertaCaliente(){
  const ref=JSON.parse(readFileSync(referenciaCaliente,'utf8')),p=people.find(x=>x.profile==='admin')??people[0];
  const antes=(await pedir('stats-compact')).cache,rutas={};
  for(const ruta of ['/api/v1/produccion/unidades?dias_entregadas=30','/api/v1/produccion/historial?dias=30','/api/v1/produccion/resumen']){
    const xs=[];for(let k=0;k<6;k++){const r=await call(p.s,ruta);xs.push({status:r.status,ms:r.ms});}
    const caliente=xs.slice(1).map(x=>x.ms).sort((a,b)=>a-b);
    rutas[ruta]={llamadas:xs,mediana_caliente_ms:caliente[2],errores:xs.filter(x=>x.status!==200).length};}
  const despues=(await pedir('stats-compact')).cache;
  const delta=k=>({hit:(despues[k]?.hit??0)-(antes[k]?.hit??0),coverage:(despues[k]?.fallback?.coverage??0)-(antes[k]?.fallback?.coverage??0),
    calculos_propios:(despues[k]?.calculos_propios??0)-(antes[k]?.calculos_propios??0)});
  const cache={unidades:delta('unidades'),historial:delta('historial')};
  const resumen=rutas['/api/v1/produccion/resumen'].mediana_caliente_ms,umbral=Math.max(2*ref.referencia_p50_ms,ref.referencia_p50_ms+100);
  const motivos=[...Object.entries(rutas).filter(([,v])=>v.errores).map(([k])=>`${k} con errores`),
    ...Object.entries(cache).flatMap(([k,v])=>[v.hit<1&&`${k} sin acierto de caché`,v.coverage>0&&`${k} reconstruyó por coverage ${v.coverage} veces`]).filter(Boolean),
    resumen>umbral&&`resumen en caliente ${resumen.toFixed(1)} ms > ${umbral.toFixed(1)} ms (escalones del 18: ${ref.referencia_p50_ms} ms)`].filter(Boolean);
  const r={ok:!motivos.length,motivo:motivos.join('; ')||null,rutas,cache,umbral_resumen_ms:umbral,referencia:ref.escalones};
  console.log(JSON.stringify({puerta_caliente:r}));return r;
}
// Punto 12 (David, 2026-11-19), plan B de la traza: si P7_PHASE_TRACE sube el p50 más de 5 %, el reparto por petición se
// toma con el diagnóstico del envoltorio (--p6-cut-diagnostic en la API) en 1 de cada N lecturas (--diag-cada N), marcadas
// con la cabecera x-p6-diag-id. Por petición: pared, espera del pool y SQL (unión de intervalos), serialización y el resto
// («armado»), en la API; la red privada queda en la diferencia con la pared que mide el generador.
const diagCada=Number(arg('--diag-cada','0'));
if(diagCada&&(!Number.isInteger(diagCada)||diagCada<1||!process.argv.includes('--p6-cut-diagnostic')))throw Error('--diag-cada N exige N ≥ 1 y --p6-cut-diagnostic');
const union=xs=>{let total=0,fin=-Infinity;for(const x of [...xs].sort((a,b)=>a.start-b.start)){if(x.end<=fin)continue;total+=x.end-Math.max(x.start,fin);fin=x.end;}return total;};
function repartoPeticion(cut){const pared=cut.end-cut.start,pool=union(cut.intervals.filter(i=>i.kind.startsWith('pool'))),
  sql=union(cut.intervals.filter(i=>i.kind.startsWith('sql'))),bd=union(cut.intervals),
  serializacion=cut.stages?.after_serialization&&cut.stages?.before_serialization?cut.stages.after_serialization-cut.stages.before_serialization:0;
  return {id:cut.id,ruta:cut.ruta,status:cut.status,pared_ms:pared,pool_ms:pool,sql_ms:sql,serializacion_ms:serializacion,
    armado_ms:Math.max(0,pared-bd-serializacion),bytes:cut.response_bytes};}
async function faseUsoReal(allowed,capacidades){
  const zona=config.laboratoryTimezone,duracionMs=duration*1000;
  // Las sesiones sintéticas vencen a la hora: se extienden a la fase completa (la inactividad no pasa de 30 min).
  const extender=tokens=>owner.query('UPDATE sessions SET expires_at=now()+make_interval(secs=>$3) WHERE laboratory_id=$1 AND token_hash=ANY($2::text[])',
    [config.labId,tokens.map(digest),duration+3600]);
  await extender(people.map(p=>p.s.token));
  // LIS-30, paso 0: con --autor-lee cada escritor abre su lista tras escribir (origen «autor», informado aparte).
  const autorLee=process.argv.includes('--autor-lee');
  const escritor=crearEscritorUsoReal({db:owner,labId:config.labId,zona,almacenPrincipal:ALMACEN_PRINCIPAL,call,capturar:capturarOrden,
    crearSesion:async rol=>{const s=await sesion(rol);await extender([s.token]);return s;},
    trasEscribir:autorLee?(clase,conSesion)=>{const res=LECTURA_TRAS_ESCRIBIR[clase];if(!res)return;
      // Fin de la escritura confirmada (se llama al resolverse): la foto del autor debe ser posterior.
      const cambioEpoch=performance.timeOrigin+performance.now();
      return conSesion(async s=>{const p={profile:ROL_ESCRITURA[clase]},r=await llamar(s,res.path,res.body);registrar(p,-1,'autor',res.path,r,{cambioEpoch});
        if(res.page&&r.status===201)registrar(p,-1,'autor',res.page,await llamar(s,`${res.page}?consulta_id=${r.body.consulta_id}&limit=50`),
          {calculado_en:r.body?.calculado_en??null,cambioEpoch});});}:null});
  const ur=report.uso_real={plan:'docs/ERP-P7-USO-REAL-PLAN.md',supuesto:'PRO-29 sin contestar: ritmo y mezcla de los datos de ejemplo (plan §2)',
    zona,horario,desfase_s:await leerDesfase(owner),roles_escritura:ROL_ESCRITURA,rutas_sondeo:RUTAS_SONDEO,autor_lee:autorLee,
    presupuestos:{...presupuestos,...Object.fromEntries(RUTAS_SONDEO.map(r=>[r.ruta,r.budget]))}};
  ur.preparacion=await escritor.preparar();
  ur.guarda=await densidadFrontera(owner,{labId:config.labId,zona,horas:duration/3600,horario,desfaseS:ur.desfase_s});
  report.horizonte_unidades=(await owner.query('SELECT coalesce(max(transaction_id)::text,\'0\') AS xid FROM unit_changes WHERE laboratory_id=$1',[config.labId])).rows[0].xid;
  if(referenciaCaliente){ur.puerta_caliente=await puertaCaliente();if(!ur.puerta_caliente.ok){report.fallos.push(`Puerta en caliente: ${ur.puerta_caliente.motivo}`);
    report.puerta_cerrada=true;return;}}
  await pedir('reset-cache');await pedir('reset-sql');
  const f={muestras:[],navegacion:[],sondeos:[],resultados:[],eventos_escritura:[],minutos_api:[],lag_arnes:[]};
  const snapshot=async minuto=>{try{const s=await pedir('stats-compact');f.minutos_api.push({minuto,offset_ms:performance.now()-start,cache:s.cache,
      refrescador:s.refrescador,refrescador_lecturas:s.refrescador_lecturas,versiones_tablero:s.versiones_tablero,
      rss_ventana_max_bytes:s.rss_ventana_max_bytes,heap_ventana_max_bytes:s.heap_ventana_max_bytes,memoria_api:s.memoria_ahora,cpu_api_us:s.cpu_us,
      cola_max:s.cola_max,memoria_generador:process.memoryUsage(),cpu_generador_us:process.cpuUsage()});}
    catch(e){report.errores_medicion.push(`contadores minuto ${minuto}: ${e.message}`);f.minutos_api.push({minuto,error:e.message});}};
  const lag=monitorEventLoopDelay({resolution:10});
  // Punto 8 (David, 2026-11-19): cada minuto se añade a <resultado>.parcial.jsonl lo nuevo de la fase, para que una corrida
  // cortada (o un Mac apagado que deja de bajar resultados) conserve lo medido hasta ese minuto en el volumen donde corre.
  const marcas={muestras:0,resultados:0,navegacion:0,eventos_escritura:0,minutos_api:0};
  const parcial=minuto=>{try{const linea={minuto,escrito:new Date().toISOString()};
    for(const k of ['muestras','resultados','navegacion','eventos_escritura','minutos_api']){linea[k]=f[k].slice(marcas[k]);marcas[k]=f[k].length;}
    linea.contrastes=f.contenido.contrastes.slice(marcas.contrastes??0);marcas.contrastes=f.contenido.contrastes.length;linea.forma=f.contenido.forma;
    linea.lag_arnes=f.lag_arnes.at(-1)??null;appendFileSync(`${output}.parcial.jsonl`,JSON.stringify(linea)+'\n',{mode:0o600});}
    catch(e){report.errores_medicion.push(`parcial minuto ${minuto}: ${e.message}`);}};
  let start=performance.now();await snapshot(0);
  start=performance.now();const deadline=start+duracionMs;inicioSostenida=start;lag.enable();
  ur.inicio_epoch=new Date(performance.timeOrigin+start).toISOString();
  f.plan=planEscrituras({epochInicio:performance.timeOrigin+start,duracionMs,zona,horario,desfaseMs:ur.desfase_s*1000});
  ur.fase=f;
  // Punto 6: forma de cada respuesta 2xx (en el generador, sin base) y, para las dos marcas de órdenes, la última vista
  // para el contraste por minuto contra la base.
  f.contenido={forma:{},ejemplos:[],contrastes:[]};const ultimaMarca={};
  // `lis30` (opcional): {calculado_en} del corte para su página; {cambioEpoch} para la lectura del autor.
  const registrar=(p,index,origen,ruta,r,lis30={})=>{const problemas=validarForma(ruta,r.status,r.body);
    if(problemas.length){f.contenido.forma[ruta]=(f.contenido.forma[ruta]??0)+1;
      if(f.contenido.ejemplos.length<20)f.contenido.ejemplos.push({ruta,inicio_ms:r.startedAt-start,problemas});}
    if(r.status===200&&ruta==='/api/v1/tablero/ordenes'&&Number.isFinite(r.body?.counts?.all))ultimaMarca.pagina={ruta,api:r.body.counts.all,asof:r.body.corte};
    if(r.status===200&&ruta==='/api/v1/tablero/ordenes/resumen'&&Number.isFinite(r.body?.counts?.all))ultimaMarca.resumen={ruta,api:r.body.counts.all,asof:r.body.calculado_en};
    // LIS-30: las cuatro listas llevan la hora de su foto; la edad se mide contra el inicio y el fin de la petición.
    // La página lleva la hora de su corte: su fin es cuando el dato llega a la pantalla. Diferencias llega con su propio GET.
    const ok2xx=r.status>=200&&r.status<300,epoch=x=>performance.timeOrigin+x,esPagina=lis30.calculado_en!==undefined;
    const foto=ok2xx&&(listaDe(ruta)||esPagina)?edadFoto({calculado_en:esPagina?lis30.calculado_en:r.body?.calculado_en,
      inicioEpoch:epoch(r.startedAt),finEpoch:epoch(r.endedAt),cambioEpoch:lis30.cambioEpoch,
      ...(esPagina||listaDe(ruta)==='diferencias'?{pantallaEpoch:epoch(r.endedAt)}:{})}):null;
    f.muestras.push({ruta,origen,perfil:p.profile,actor:index,status:r.status,ms:r.ms,bytes:r.bytes,error:r.error,inicio_ms:r.startedAt-start,fin_ms:r.endedAt-start,
      ...(foto?{foto}:{}),...(problemas.length?{contenido:problemas.length}:{})});};
  const contrastar=async minuto=>{const m=ultimaMarca[minuto%2?'pagina':'resumen']??ultimaMarca.pagina??ultimaMarca.resumen;if(!m)return;
    const t=performance.now(),c=await owner.connect();
    try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const base=(await c.query(SQL_ORDENES_A_LA_HORA,[config.labId,m.asof,DIAS_VENTANA_ORDENES])).rows[0].n;await c.query('COMMIT');
      const inicioEpoch=performance.timeOrigin+start,ahora=performance.now()-start;
      const tolerancia=toleranciaCapturas({asofEpoch:Date.parse(m.asof),inicioEpoch,resultados:f.resultados,lanzadas:f.plan.filter(x=>x.offset_ms<=ahora)});
      f.contenido.contrastes.push({minuto,...m,...evaluarContraste({api:m.api,base,tolerancia}),ms:performance.now()-t});}
    catch(e){try{await c.query('ROLLBACK');}catch{}report.errores_medicion.push(`contraste minuto ${minuto}: ${e.message}`);}finally{c.release();}};
  let nDiag=0;const llamar=(s,path,body)=>{const n=++nDiag;return call(s,path,body,diagCada&&n%diagCada===0?{extraHeaders:{'x-p6-diag-id':`ur-${n}`}}:{});};
  const navegar=async(p,index,slot)=>{const rs=allowed.get(p.profile),resource=rs[(index+slot)%rs.length];
    const r=await llamar(p.s,resource.path,resource.body);registrar(p,index,'navegacion',resource.path,r);
    if(resource.page&&r.status===201){const page=await llamar(p.s,`${resource.page}?consulta_id=${r.body.consulta_id}&limit=50`);
      registrar(p,index,'navegacion',resource.page,page,listaDe(resource.path)?{calculado_en:r.body?.calculado_en??null}:{});}};
  const sondear=async(p,index)=>{const grants=capacidades.get(p.profile)??[];
    await Promise.all(RUTAS_SONDEO.filter(x=>!x.permisos||x.permisos.some(g=>grants.includes(g)))
      .map(async x=>registrar(p,index,'sondeo',x.ruta,await llamar(p.s,x.path))));};
  const tareas=people.flatMap((p,index)=>{const fase=index*3000;
    if(!allowed.get(p.profile)?.length){report.fallos.push(`Uso real sin rutas autorizadas: ${p.profile}`);return [];}
    return [(async()=>{const pendientes=[];
      for(let turno=0;start+fase+turno*INTERVALO_SONDEO_MS<deadline;turno++){const programado=start+fase+turno*INTERVALO_SONDEO_MS;
        await esperarHasta(programado);f.sondeos.push({actor:index,turno,atraso_ms:Math.max(0,performance.now()-programado)});
        pendientes.push(sondear(p,index));}
      await Promise.all(pendientes);})(),
    ejecutarCadenciaFija({inicio:start+fase+INTERVALO_SONDEO_MS/2,deadline,intervaloMs:INTERVALO_SONDEO_MS,atrasoMaxMs:5_000,
      ejecutar:slot=>navegar(p,index,slot),evento:e=>f.navegacion.push({actor:index,...e})})];});
  tareas.push(ejecutarPlanAbierto({inicio:start,turnos:f.plan,evento:e=>f.eventos_escritura.push(e),lanzar:async turno=>{const t=performance.now();let r;
    // call() no lanza (la API fallida vuelve con estado 0): una excepción aquí es del arnés y se registra como tal.
    try{r=await escritor.ejecutar(turno.clase);}catch(e){r={estado:'excepcion',http:null,codigo:String(e?.message??e).slice(0,160),paso:turno.clase,conflictos:0};}
    f.resultados.push({...turno,...r,inicio_ms:t-start,fin_ms:performance.now()-start,ms:performance.now()-t});}})
    .then(x=>{ur.escritor=x;}));
  tareas.push((async()=>{for(let minuto=1;start+minuto*60_000<=deadline;minuto++){await esperarHasta(start+minuto*60_000);
    f.lag_arnes.push({minuto,p99_ms:lag.percentile(99)/1e6,max_ms:lag.max/1e6});lag.reset();await snapshot(minuto);await contrastar(minuto);parcial(minuto);}})());
  await Promise.all(tareas);ur.lecturas_autor=await escritor.esperarLecturas();lag.disable();
  ur.ms=performance.now()-start;ur.sesiones_escritura=escritor.sesionesCreadas();
  ur.frescura_listas=resumenFrescura(f.muestras);
  if(diagCada)try{const pending=message('cut-diagnostic',120000);api.send('cut-diagnostic');const d=await pending;
    const reparto=d.requests.filter(x=>x.id?.startsWith('ur-')).map(repartoPeticion);
    ur.fases_peticion={cada:diagCada,peticiones:reparto.length,por_ruta:Object.fromEntries(Object.entries(Object.groupBy(reparto,x=>x.ruta??'?')).map(([ruta,xs])=>{
      const q=(k,pc)=>{const v=xs.map(x=>x[k]).sort((a,b)=>a-b);return v[Math.max(0,Math.ceil(v.length*pc)-1)];};
      return [ruta,Object.fromEntries(['pared_ms','pool_ms','sql_ms','serializacion_ms','armado_ms'].map(k=>[k,{p50:q(k,.5),p95:q(k,.95)}]).concat([['n',xs.length]]))];})),
      detalle:reparto};}
  catch(e){report.errores_medicion.push(`reparto por petición: ${e.message}`);}
  console.log(JSON.stringify({uso_real:{escrituras:f.resultados.filter(r=>r.estado==='ok').length,previstas:f.plan.length,muestras:f.muestras.length}}));
}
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
  // Regla de arranque: 10 s (David, 2026-10-15; antes 8 s).
  if(report.arranque.arranque_ms>10000)report.fallos.push('Arranque >10 s');
  const allowed=new Map(),hashes=new Map(),capacidades=new Map();
  for(const profile of profiles){const s=people.find(p=>p.profile===profile).s,items=[];
    if(process.argv.includes('--primera-fria')){
      const identity=await call(s,'/api/v1/session');if(identity.status!==200)throw Error('No se pudo leer la autorización del perfil');
      const grants=identity.body.lab_capabilities;capacidades.set(profile,grants);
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
  for(let round=0;round<(usoReal?0:rounds);round++){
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
  if(duration&&usoReal)await faseUsoReal(allowed,capacidades);
  if(duration&&!usoReal){
    const writer=await sesion('recepcion'),admin=await sesion('admin'),tecnico=await sesion('tecnico'),http={post:(s,path,body,opts)=>call(s,path,body,opts)};
    // Escritura con UP: avances sobre UP elegibles (en flujo, fuera de Calidad, con nodo siguiente), una por ciclo.
    const unidadesParaAvanzar=escrituraUp?(await owner.query(`SELECT pu.id FROM production_units pu
      JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND s.kind<>'calidad'
        AND EXISTS (SELECT 1 FROM route_nodes n WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id AND n.version=pu.route_version AND n.ordinal>pu.node_ordinal)
      ORDER BY pu.entered_at,pu.id LIMIT 500`,[config.labId])).rows.map(r=>r.id):[];
    if(escrituraUp&&!unidadesParaAvanzar.length)throw Error('Escritura con UP: la copia no tiene UP elegibles para avanzar');
    report.escritura_up_elegibles=escrituraUp?(await owner.query(`SELECT count(*)::int AS n FROM production_units pu
      JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND s.kind<>'calidad'
        AND EXISTS (SELECT 1 FROM route_nodes n WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id AND n.version=pu.route_version AND n.ordinal>pu.node_ordinal)`,[config.labId])).rows[0].n:null;
    report.horizonte_unidades=(await owner.query('SELECT coalesce(max(transaction_id)::text,\'0\') AS xid FROM unit_changes WHERE laboratory_id=$1',[config.labId])).rows[0].xid;
    // Contadores de caché de las rondas aparte de los de la fase sostenida.
    if(!jornada){report.cache_rondas=(await pedir('stats-compact')).cache;await pedir('reset-cache');
      const previas=await pedir('stats');const esperasPrevias=previas.esperas_ms;
      report.sql_rondas={sql:previas.sql.map(({durations_ms,...x})=>x),sql_fijas:previas.sql_fijas,esperas:{n:esperasPrevias.length,p95_ms:esperasPrevias.length?p95(esperasPrevias):null,max_ms:esperasPrevias.length?Math.max(...esperasPrevias):null}};
      await pedir('reset-sql');}
    if(jornada){const pending=message('stats-compact');api.send('stats-compact');await pending;}
    if(jornada)guardarCheckpointAtomico(output+'.checkpoint.json',
      {version:1,estado:'preparado',final:false,commit:report.commit,base:report.base,
        guardado_epoch:new Date().toISOString()});
    const start=performance.now(),deadline=start+duration*1000,samples=[],writes=[],lecturasCadencia=[],escritoresCadencia=[],resultadosEscrituraCadencia=[];
    inicioSostenida=start;report.inicio_sostenida_epoch=new Date(performance.timeOrigin+start).toISOString();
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
    const leerRecurso=async(p,index,slot,resource)=>{
        const r=await call(p.s,resource.path,resource.body);
        samples.push({ruta:resource.path,perfil:p.profile,actor:index,status:r.status,ms:r.ms,
          bytes:r.bytes,error:r.error,inicio_ms:r.startedAt-start,fin_ms:r.endedAt-start,
          ...(cadenciaFija||soloProduccion?{programado_ms:slot*think}: {})});
        if(r.status!==(resource.body?201:200))report.fallos.push(`Sostenida ${resource.path}: ${r.status}`);
        if(resource.page&&r.status===201){const page=await call(p.s,`${resource.page}?consulta_id=${r.body.consulta_id}&limit=50`);
          if(cadenciaFija||soloProduccion||(mode==='mixto'&&duration===300))samples.push({ruta:resource.page,perfil:p.profile,actor:index,status:page.status,ms:page.ms,
            bytes:page.bytes,error:page.error,inicio_ms:page.startedAt-start,fin_ms:page.endedAt-start,programado_ms:slot*think});
          if(page.status!==200||!Array.isArray(page.body?.items)||page.body.items.length>50)report.fallos.push('Página sostenida inválida');}
    };
    const read=async(p,index,slot)=>{
        const rs=allowed.get(p.profile);
        // Solo Producción: cada actor recorre toda la cadena en su turno, en orden fijo (Resumen, corte, página).
        if(soloProduccion){for(const resource of rs)await leerRecurso(p,index,slot,resource);return;}
        await leerRecurso(p,index,slot,rs[(index+slot)%rs.length]);
    };
    const load=people.map(async(p,index)=>{
      const rs=allowed.get(p.profile);
      if(!rs?.length){report.fallos.push(`Jornada sin rutas autorizadas: ${p.profile}`);return;}
      if(cadenciaFija||soloProduccion){await ejecutarCadenciaFija({inicio:start,deadline,intervaloMs:think,atrasoMaxMs:5_000,
        ejecutar:slot=>read(p,index,slot),evento:e=>{
          const item={actor:index,...e};
          if(jornada)jornadaEstado.lecturas.push(item);else lecturasCadencia.push(item);
        }});return;}
      let slot=0;while(performance.now()<deadline){await read(p,index,slot++);
        await new Promise(resolve=>setTimeout(resolve,Math.min(think,Math.max(0,deadline-performance.now()))));}
    });
    if(process.argv.includes('--escrituras')){
      let siguienteUp=0;
      const writeCycle=async(slot=0)=>{const inicioEscritura=performance.now();
        try{
          if(escrituraUp){
            // Un avance de UP por ciclo: marca production_units y production_unit_events (unit_changes).
            // Elegibilidad comprobada en cada ciclo: la UP sigue en flujo, fuera de Calidad y con nodo siguiente.
            let unitId,revision;
            for(let intentos=0;intentos<unidadesParaAvanzar.length&&revision===undefined;intentos++){
              const candidata=unidadesParaAvanzar[siguienteUp++%unidadesParaAvanzar.length];
              const fila=(await owner.query(`SELECT pu.revision::text AS r FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
                WHERE pu.laboratory_id=$1 AND pu.id=$2 AND pu.status='en_flujo' AND s.kind<>'calidad'
                  AND EXISTS (SELECT 1 FROM route_nodes n WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id AND n.version=pu.route_version AND n.ordinal>pu.node_ordinal)`,[config.labId,candidata])).rows[0];
              if(fila){unitId=candidata;revision=fila.r;}
            }
            if(revision===undefined)throw Error('Sin UP elegible para avanzar en este ciclo');
            const advanced=await call(tecnico,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:revision});
            if(advanced.status!==200)throw Error(`No se avanzó la UP: ${advanced.status} ${advanced.body?.code??''}`);
            const commit=performance.now();
            // Visible: la revisión confirmada creció y la UP dejó marca por alcance en unit_changes.
            const despues=(await owner.query(`SELECT pu.revision::text AS r,EXISTS(SELECT 1 FROM unit_changes u WHERE u.laboratory_id=pu.laboratory_id
              AND u.transaction_id>$3::xid8 AND u.scope_kind='unit' AND u.scope_id=pu.id) AS marcada
              FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.id=$2`,[config.labId,unitId,report.horizonte_unidades])).rows[0];
            const visible=despues!==undefined&&despues.r!==revision;
            if(!visible)throw Error('Avance de UP no visible tras el 200');
            writes.push({unit_id:unitId,avance:200,visible,marca_unidad:despues.marcada,inicio_ms:inicioEscritura-start,fin_ms:performance.now()-start,commits_ms:[commit-start],tipo:'up'});
            return;
          }
          const created=await capturarOrden(http,writer,{patient:'Concurrencia sostenida · SINTÉTICO'});
          const commits=[performance.now()-start];
          const path=`/api/v1/tablero/ordenes/${created.orderId}`,detail=await call(admin,path);
          if(detail.status!==200)throw Error('No se leyó la orden capturada');
          const changed=await call(admin,path+'/datos',{expected_revision:detail.body.revision,priority:'alta',reason:'Corrección de prioridad · SINTÉTICO'});
          if(changed.status!==200)throw Error('No se corrigió la prioridad');
          commits.push(performance.now()-start);
          const cancelled=await call(admin,path+'/cancelacion',{expected_revision:changed.body.revision,reason:'Cancelación de prueba · SINTÉTICO'});
          if(cancelled.status!==200)throw Error('No se canceló la orden');
          commits.push(performance.now()-start);
          const verified=await call(admin,path);
          if(verified.status!==200||verified.body.estado_general!=='cancelada')throw Error('Cancelación no visible');
          writes.push({order_id:created.orderId,captura:201,correccion:200,cancelacion:200,visible:true,
            inicio_ms:inicioEscritura-start,fin_ms:performance.now()-start,commits_ms:commits,tipo:'orden',
            ...(cadenciaFija?{programado_ms:slot*writeThink,ms:performance.now()-inicioEscritura}: {})});
          if(cadenciaFija){const result={programado_ms:slot*writeThink,estado:'ok',ms:performance.now()-inicioEscritura};
            if(jornada)jornadaEstado.resultados_escritura.push(result);else resultadosEscrituraCadencia.push(result);}
        }catch(e){report.fallos.push('Escritura sostenida: '+e.message);
          if(cadenciaFija){const result={programado_ms:slot*writeThink,estado:'error',ms:performance.now()-inicioEscritura,error:e.message};
            if(jornada)jornadaEstado.resultados_escritura.push(result);else resultadosEscrituraCadencia.push(result);}}
      };
      load.push((cadenciaFija?ejecutarCadenciaFija({inicio:start,deadline,intervaloMs:writeThink,atrasoMaxMs:5_000,
        ejecutar:writeCycle,evento:e=>{if(jornada)jornadaEstado.escritores.push(e);else escritoresCadencia.push(e);}})
        :esperarHasta(start+escrituraEnMs).then(()=>ejecutarCadenciaEscrituras({deadline,intervaloMs:writeThink,escribir:writeCycle})))
        .then(result=>{ciclosEscritura=cadenciaFija?result.iniciados:result;}));
    }
    // Valles entre oleadas: pico de heap de la ventana (compact) y heap tras gc().
    const valles=[],intervaloValle=cadenciaFija||soloProduccion?think:60_000;
    if(!jornada&&report.arranque.gc_expuesto&&(cadenciaFija||soloProduccion||vallesGc))load.push((async()=>{
      for(let k=0;k*intervaloValle+intervaloValle*0.75<duration*1000;k++){
        const programado=start+k*intervaloValle+intervaloValle*0.75;
        await esperarHasta(programado);if(performance.now()>=deadline)break;
        // gc() detiene el hilo del hijo ~0,1 s: se espera a que no haya peticiones en vuelo (máximo 20 s).
        const limiteEspera=performance.now()+20_000;
        while(enVuelo>0&&performance.now()<limiteEspera)await new Promise(resolve=>setTimeout(resolve,100));
        if(enVuelo>0){valles.push({oleada:k+1,programado_ms:programado-start,offset_ms:performance.now()-start,omitido:'peticiones_en_vuelo',en_vuelo:enVuelo});
          report.errores_medicion.push(`valle ${k+1} omitido: ${enVuelo} peticiones en vuelo`);continue;}
        try{const compacto=await pedir('stats-compact');const gc=await pedir('gc-heap');
          valles.push({oleada:k+1,programado_ms:programado-start,offset_ms:performance.now()-start,en_vuelo:enVuelo,
            heap_pico_ventana_bytes:compacto.heap_ventana_max_bytes,heap_viejo_pico_ventana_bytes:compacto.heap_viejo_ventana_max_bytes,rss_pico_ventana_bytes:compacto.rss_ventana_max_bytes,
            heap_tras_gc_bytes:gc.heap_used,heap_viejo_tras_gc_bytes:gc.heap_viejo,rss_tras_gc_bytes:gc.rss,external_tras_gc_bytes:gc.external,
            gc_duracion_ms:gc.duracion_ms,gc_instante_hijo_ms:gc.instante_ms,cache:compacto.cache});
        }catch(e){report.errores_medicion.push('valle: '+e.message);}
      }})());
    await Promise.all(load);
    if(valles.length){
      const vacio={productores:0,calculos_propios:0,hit:0,wait:0,miss:{},fallback:{}};
      const resta=(a,b)=>Object.fromEntries(Object.entries(a).map(([k,v])=>[k,typeof v==='number'?v-(b?.[k]??0):typeof v==='object'&&v!==null&&!Array.isArray(v)?resta(v,b?.[k]):v]));
      report.valles=valles.map((v,i)=>{const previo=valles[i-1];
        if(v.omitido||!previo||previo.omitido)return {...v,transitorio_heap_bytes:null,transitorio_heap_viejo_bytes:null};
        return {...v,transitorio_heap_bytes:previo?v.heap_pico_ventana_bytes-previo.heap_tras_gc_bytes:null,
          transitorio_heap_viejo_bytes:previo?v.heap_viejo_pico_ventana_bytes-previo.heap_viejo_tras_gc_bytes:null,
          cache_delta:Object.fromEntries(Object.entries(v.cache??{}).map(([nombre,c])=>[nombre,resta(c,previo?.cache?.[nombre]??vacio)]))};});
    }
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
        report.fallos.push(`Hora ${hora.hora}: recursos incompletos`);}
      if(report.errores_medicion.length)report.fallos.push(`Jornada: ${report.errores_medicion.length} errores de medición`);
    }
    report.sostenida={segundos:duration,ms:performance.now()-start,pausa_ms:think,intervalo_escritura_ms:writeThink,ciclos_escritura:ciclosEscritura,escrituras:writes,muestras:samples,
      recursos:Object.fromEntries((mode==='mixto'&&(duration===300||cadenciaFija||soloProduccion)?recursosHorarios:resources).map(resource=>{const xs=samples.filter(x=>x.ruta===resource.path);
        const metrics={n:xs.length,p95_ms:xs.length?p95(xs.map(x=>x.ms)):null,presupuesto_ms:resource.budget};
        if(xs.length&&metrics.p95_ms>resource.budget)report.fallos.push(`Sostenida ${resource.path} p95 >${resource.budget}`);return [resource.path,metrics];}))};
    if(cadenciaFija&&!jornada){
      for(const [path,metrics] of Object.entries(report.sostenida.recursos))
        if(metrics.n<100)report.fallos.push(`Cadencia fija ${path}: ${metrics.n}/100 muestras`);
      if(!writes.length)report.fallos.push('Cadencia fija sin escritura confirmada');
    }
    if(soloProduccion){
      const omitidas=lecturasCadencia.filter(e=>e.tipo==='omitido').length;
      report.cadencia_produccion={lecturas:lecturasCadencia,turnos_programados:lecturasCadencia.length,turnos_omitidos:omitidas};
      if(omitidas)report.fallos.push(`Solo Producción: ${omitidas} turnos omitidos`);
      if(process.argv.includes('--escrituras')&&!writes.length)report.fallos.push('Solo Producción sin escritura confirmada');
    }
    console.log(JSON.stringify({sostenida:report.sostenida.recursos,escrituras:writes.length}));
  }
  const pending=message('stats');api.send('stats');report.api=await pending;
  if(report.sostenida&&!jornada){
    // Ventanas del event loop del hijo, llevadas al reloj de la fase sostenida del padre.
    const loop=report.api.diagnostico_event_loop,origenPadre=performance.timeOrigin+inicioSostenida;
    const ventanasLoop=loop?loop.ventanas.map(v=>({...v,inicio_ms:loop.origen_epoch_ms+v.inicio_ms-origenPadre,fin_ms:loop.origen_epoch_ms+v.fin_ms-origenPadre})):[];
    report.sostenida.oleadas=resumirOleadas({muestras:report.sostenida.muestras,intervaloMs:cadenciaFija||soloProduccion?think:60_000,
      duracionMs:duration*1000,modo:cadenciaFija||soloProduccion?'cadencia':'libre',escrituras:report.sostenida.escrituras,ventanasLoop,presupuestos});
    // Una meta «con N simultáneas» se evalúa solo con las oleadas cuya simultaneas_max de esa ruta es >= N (plan §1).
    report.sostenida.simultaneidad=Object.fromEntries(recursosHorarios.map(({path})=>{const xs=report.sostenida.oleadas.oleadas.map(o=>o.rutas[path]?.simultaneas_max).filter(x=>x!=null);
      return [path,{oleadas:xs.length,min:xs.length?Math.min(...xs):null,max:xs.length?Math.max(...xs):null,oleadas_con_20:xs.filter(x=>x>=20).length}];}));
  }
  const ws=report.api.esperas_ms;report.api.esperas={n:ws.length,p95_ms:p95(ws),max_ms:Math.max(...ws)};delete report.api.esperas_ms;
  // Una transacción abierta de forma persistente es una fuga; un refresco del tablero en vuelo (P7) no lo es: se repite
  // la lectura hasta 3 s antes de darla por fuga.
  for(let intento=0;;intento++){
    report.db_final=(await owner.query(`SELECT state,wait_event_type,count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 GROUP BY state,wait_event_type`,[config.db.user])).rows;
    if(!report.db_final.some(x=>x.state==='idle in transaction')||intento>=6)break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  report.marcadores_orden_sin_consumir=(await owner.query('SELECT count(*)::int AS n FROM history_new_orders')).rows[0].n;
  if(report.marcadores_orden_sin_consumir!==0)report.fallos.push('Marcadores de orden nueva sin consumir al finalizar');
  const marks=(await owner.query('SELECT transaction_id::text AS xid FROM health_changes WHERE laboratory_id=$1 AND transaction_id>$2::xid8',[config.labId,report.horizonte_inicial])).rows.map(x=>x.xid);
  report.marcas_durante=marks.length;report.causas_marcas=[];
  report.marcas_unidades_durante=(await owner.query('SELECT count(*)::int AS n FROM unit_changes WHERE laboratory_id=$1 AND transaction_id>$2::xid8',[config.labId,report.horizonte_unidades??'0'])).rows[0].n;
  report.proyecciones_finales=await estadoProyecciones();
  // Las filas escritas dentro del SAVEPOINT de un comando llevan el xid de la subtransacción y no casan con la marca
  // (xid superior): los comandos se cuentan aparte por las filas de operations creadas desde el inicio del arnés.
  // Consulta de contabilidad del arnés, fuera de la medición: con 26k órdenes `operations` no tiene índice por created_at y el
  // tiempo límite de 10 s del owner (config.js) la cancelaba (repetición 26k, 2026-11-20). Se le dan 120 s en su propia transacción.
  report.operaciones_en_ventana=(await consultaCierre(`SELECT o.command,o.status,(u.system_kind IS NOT NULL) AS sistema,count(*)::int AS n FROM operations o
    JOIN users u ON (u.laboratory_id,u.id)=(o.laboratory_id,o.actor_id)
    WHERE o.laboratory_id=$1 AND o.created_at>=$2::timestamptz GROUP BY o.command,o.status,(u.system_kind IS NOT NULL) ORDER BY n DESC`,[config.labId,report.inicio_db])).rows;
  // Cada comando no exento por la migración 096 deja exactamente una marca (confirmado o rechazado).
  const exentos=new Set(['consultarOrdenes','consultarProduccion','consultarTrazabilidad','consultarNoConformidades','consultarRetrabajos','consultarConsumoUP']);
  const noExentas=report.operaciones_en_ventana.filter(o=>!exentos.has(o.command));
  const atribuibles=noExentas.reduce((n,o)=>n+o.n,0),planificador=noExentas.filter(o=>o.sistema).reduce((n,o)=>n+o.n,0);
  report.marcas_atribucion={comandos_no_exentos:atribuibles-planificador,planificador,comandos_rechazados:noExentas.filter(o=>o.status==='rejected').reduce((n,o)=>n+o.n,0),
    sin_comando:Math.max(0,report.marcas_durante-atribuibles),nota:'sin_comando = marcas de outbox, notificaciones u otras transacciones sin fila en operations; planificador = tareas con actor del sistema'};
  // En uso real hay miles de marcas: la causa sale de las reconstrucciones por motivo (report.uso_real).
  if(!usoReal)for(const table of ['business_events','event_deliveries','notifications','operations','scheduler_runs','read_queries','read_query_items','production_board_versions','read_versions','read_version_items','users','stock_reservations','health_material_facts']){
    const rows=(await owner.query(`SELECT xmin::text AS xid,count(*)::int AS filas FROM ${table} WHERE laboratory_id=$1 AND xmin::text=ANY($2::text[]) GROUP BY xmin::text`,[config.labId,marks])).rows;
    if(rows.length)report.causas_marcas.push({tabla:table,transacciones:rows});
  }
  if(report.db_final.some(x=>x.state==='idle in transaction'))report.fallos.push('Conexión idle in transaction al finalizar');
}catch(e){report.fallos.push(e.message);}
finally{
  clearInterval(timerDb);clearInterval(timerDocker);clearInterval(timerCheckpoint);
  await probeDb;await probeDocker;await checkpointPendiente;
  if(mode==='mixto'&&duration===300&&!jornada&&!soloProduccion)report.fallos.push(...evaluarAceptacionCincoMinutos({
    sostenida:report.sostenida,recursosEsperados:recursosHorarios.map(r=>r.path),api:report.api,
    protocolo:{primeraFria:process.argv.includes('--primera-fria'),escrituras:process.argv.includes('--escrituras'),
      pausaMs:think,intervaloEscrituraMs:writeThink,proyecto:process.env.ERP_COMPOSE_PROJECT,puerto:config.db.port},
    recursosDb:report.recursos_db,recursosDocker:report.recursos_docker,erroresMedicion:report.errores_medicion}));
  if(soloProduccion)report.fallos.push(...evaluarSoloProduccion({duracionSegundos:duration,cadenciaMs:think,sostenida:report.sostenida,
    oleadas:report.sostenida?.oleadas,valles:report.valles,api:report.api,recursosDb:report.recursos_db,recursosDocker:report.recursos_docker,
    erroresMedicion:report.errores_medicion,cadencia:report.cadencia_produccion}));
  if(usoReal&&report.uso_real?.fase){const f=report.uso_real.fase;
    const v=evaluarUsoReal({duracionMs:duration*1000,epochInicio:Date.parse(report.uso_real.inicio_epoch),zona:report.uso_real.zona,
      muestras:f.muestras,presupuestos:report.uso_real.presupuestos,plan:f.plan,resultados:f.resultados,eventosEscritura:f.eventos_escritura,
      navegacion:f.navegacion,minutosApi:f.minutos_api,lagArnes:f.lag_arnes,guarda:report.uso_real.guarda,api:report.api,linux:Boolean(imagenContenedor),horario:report.uso_real.horario,
      contenido:f.contenido,desfaseMs:(report.uso_real.desfase_s??0)*1000});
    Object.assign(report.uso_real,{validez:v.validez,meta:v.meta,valida:v.validez.length===0,cumple_meta:v.validez.length===0&&v.meta.length===0,resumen:v.resumen});
    report.fallos.push(...v.validez,...v.meta);}
  if(usoReal&&!report.uso_real?.fase){report.uso_real={...report.uso_real,valida:false,cumple_meta:false,validez:['Uso real: la fase sostenida no llegó a correr']};
    report.fallos.push(...report.uso_real.validez);}
  if(cadenciaFija&&!jornada)report.fallos.push(...evaluarRecursosCadenciaFija({
    duracionSegundos:duration,api:report.api,recursosDb:report.recursos_db,
    recursosDocker:report.recursos_docker,erroresMedicion:report.errores_medicion}));
  if(jornadaEstado)try{await jornadaEstado.checkpoint(true);}catch(e){report.fallos.push(`Checkpoint final: ${e.message}`);}
  if(cadenciaEstado)try{await cadenciaEstado.checkpoint(true);}catch(e){report.fallos.push(`Checkpoint final de cadencia: ${e.message}`);}
  if(api.exitCode===null&&api.signalCode===null&&api.connected){deteniendo=true;const stopped=new Promise(resolve=>api.once('exit',resolve));api.send('stop');
    const timer=setTimeout(()=>api.kill('SIGTERM'),10000),ultimo=setTimeout(()=>api.kill('SIGKILL'),20000);await stopped;clearTimeout(timer);clearTimeout(ultimo);}
  await owner.end();report.aprobado=report.fallos.length===0;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});
}
if(!report.aprobado)process.exitCode=1;
