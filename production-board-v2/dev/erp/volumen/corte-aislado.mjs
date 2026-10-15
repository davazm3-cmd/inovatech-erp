// Corte de Producción a concurrencia 1 (plan P7, sprint 0 día 2): cadena Resumen → POST corte → GET página
// en frío (primera petición de una API recién arrancada; tres arranques) y en caliente (tres repeticiones
// seguidas en la última API). Solo como hijo del arnés sobre una copia sintética (clonar-evidencia.mjs → este
// script). No cambia umbrales; solo escribe la sesión sintética y los cortes temporales (read_queries/read_query_items)
// propios de la operación medida. Deja las trazas de fase (P7_PHASE_TRACE=1) en el log, atribuidas a cada cadena.
import {fork,execFileSync} from 'node:child_process';
import {request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {writeFileSync,openSync,closeSync,readFileSync,statSync} from 'node:fs';
import {owner,config,sesion} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
const arg=(key,def)=>{const i=process.argv.indexOf(key);return i<0?def:process.argv[i+1];};
const output=arg('--resultado',null),repeticiones=Number(arg('--repeticiones','3')),perfil=arg('--perfil','admin');
if(!output||!Number.isInteger(repeticiones)||repeticiones<1||repeticiones>10)throw Error('Opciones inválidas');
await exigirBaseDePrueba(owner,config.db.database);
const report={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base:config.db.database,perfil,
  repeticiones,fecha:new Date().toISOString(),frio:[],caliente:[],fallos:[]};
const s=await sesion(perfil);
function call(base,path,body){return new Promise(resolve=>{const start=performance.now(),data=body===undefined?null:JSON.stringify(body);
  const req=request(base+path,{method:data===null?'GET':'POST',headers:{connection:'close',cookie:`innovatech_session=${s.token}`,
    origin:config.origin,'x-csrf-token':s.csrf,...(data===null?{}:{'content-type':'application/json','content-length':Buffer.byteLength(data),'idempotency-key':randomUUID()})}},res=>{
    const chunks=[];res.on('data',d=>chunks.push(d));res.on('error',e=>resolve({status:0,error:e.message,ms:performance.now()-start}));
    res.on('end',()=>{try{const bytes=Buffer.concat(chunks);resolve({status:res.statusCode,body:JSON.parse(bytes),bytes:bytes.length,ms:performance.now()-start});}
      catch(e){resolve({status:0,error:e.message,ms:performance.now()-start});}});
  });req.setTimeout(60000,()=>req.destroy(Error('CLIENT_TIMEOUT')));req.on('error',e=>resolve({status:0,error:e.message,ms:performance.now()-start}));req.end(data);
});}
async function cadena(base,etiqueta){
  const resumen=await call(base,'/api/v1/produccion/resumen');
  const corte=await call(base,'/api/v1/produccion/tablero/consultas',{});
  const pagina=corte.status===201?await call(base,`/api/v1/produccion/tablero?consulta_id=${corte.body.consulta_id}&limit=50`):{status:0,ms:null};
  for(const [nombre,r,esperado] of [['resumen',resumen,200],['corte',corte,201],['pagina',pagina,200]])
    if(r.status!==esperado)report.fallos.push(`${etiqueta} ${nombre}: ${r.status} ${r.error??r.body?.code??''}`);
  return {resumen_ms:resumen.ms,corte_ms:corte.ms,pagina_ms:pagina.ms,corte_bytes:corte.bytes??null,pagina_bytes:pagina.bytes??null,total_corte:corte.body?.total??null};
}
const log=openSync(output+'.api.log','wx',0o600);
function message(api,tipo,timeout=30000){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>end(Error(`Sin mensaje ${tipo}`)),timeout);
  const received=m=>{if(m.tipo==='error')end(Error(m.mensaje));else if(m.tipo===tipo)end(null,m);};
  const exited=code=>end(Error(`API terminó ${code}`));
  function end(e,m){clearTimeout(timer);api.off('message',received);api.off('exit',exited);e?reject(e):resolve(m);}
  api.on('message',received);api.once('exit',exited);
});}
let apiActual=null;
async function arrancar(){
  const api=fork(new URL('api-concurrente.mjs',import.meta.url),['--diagnostico-event-loop'],
    {stdio:['ignore',log,log,'ipc'],execArgv:['--expose-gc'],env:{...process.env,P7_PHASE_TRACE:'1'}});
  apiActual=api;api.on('error',e=>report.fallos.push('ipc: '+e.message));
  const ready=await message(api,'ready');
  return {api,base:ready.url,arranque_ms:ready.arranque_ms};
}
// Trazas de fase escritas en el log entre dos marcas: se atribuyen a la cadena que las produjo.
const tamañoLog=()=>{try{return statSync(output+'.api.log').size;}catch{return 0;}};
function trazasDesde(desde){try{return readFileSync(output+'.api.log','utf8').slice(desde).split('\n').filter(l=>l.startsWith('{"event":"p7_')).map(l=>{try{return JSON.parse(l);}catch{return null;}}).filter(Boolean);}catch{return [];}}
async function detener(api){if(api.exitCode===null){const stopped=new Promise(resolve=>api.once('exit',resolve));api.send('stop');
  const timer=setTimeout(()=>api.kill('SIGTERM'),10000);await stopped;clearTimeout(timer);}}
try{
  let ultima=null;
  for(let i=0;i<repeticiones;i++){
    const {api,base,arranque_ms}=await arrancar();
    const desde=tamañoLog();
    report.frio.push({arranque_ms,...await cadena(base,`frío ${i+1}`),fases:trazasDesde(desde)});
    if(i<repeticiones-1)await detener(api);else ultima={api,base};
  }
  for(let i=0;i<repeticiones;i++){const desde=tamañoLog();report.caliente.push({...await cadena(ultima.base,`caliente ${i+1}`),fases:trazasDesde(desde)});}
  const pending=message(ultima.api,'stats');ultima.api.send('stats');const stats=await pending;
  report.api={sql_fijas:stats.sql_fijas,cache:stats.cache,sql:stats.sql.slice(0,15).map(({durations_ms,...x})=>x),esperas_n:stats.esperas_ms.length,gc_expuesto:stats.gc_expuesto};
  await detener(ultima.api);
}catch(e){report.fallos.push(e.message);}
finally{
  // La API hija se detiene siempre, también tras un fallo o un arranque sin 'ready'.
  if(apiActual)try{await detener(apiActual);}catch(e){report.fallos.push('detener: '+e.message);}
  closeSync(log);
  const mediana=xs=>{const v=[...xs].filter(x=>typeof x==='number').sort((a,b)=>a-b);return v.length?v[Math.floor((v.length-1)/2)]:null;};
  report.resumen={nota:'«frío» = API recién arrancada (cachés de Node vacías); PostgreSQL conserva su caché de página entre arranques, salvo en la primera cadena tras el clon',
    frio_mediana:{resumen_ms:mediana(report.frio.map(x=>x.resumen_ms)),corte_ms:mediana(report.frio.map(x=>x.corte_ms)),pagina_ms:mediana(report.frio.map(x=>x.pagina_ms))},
    caliente_mediana:{resumen_ms:mediana(report.caliente.map(x=>x.resumen_ms)),corte_ms:mediana(report.caliente.map(x=>x.corte_ms)),pagina_ms:mediana(report.caliente.map(x=>x.pagina_ms))}};
  await owner.end();report.aprobado=report.fallos.length===0;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});
  console.log(JSON.stringify({frio:report.frio.map(x=>Math.round(x.corte_ms)),caliente:report.caliente.map(x=>Math.round(x.corte_ms)),fallos:report.fallos}));
}
if(!report.aprobado)process.exitCode=1;
