// Ajusta SOLO el PostgreSQL del proyecto sintético de escala durante la jornada.
// Se invoca como hijo de clonar-evidencia.mjs, después de copiar y analizar la base.
import {spawn,execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {guardarCheckpointAtomico} from './checkpoint-jornada.mjs';

const PROYECTO='inovatech-escala-20261009',MEMORIA=3*1024**3;
const NOMBRE=`${PROYECTO}-postgres-1`;

export function cuotaEfectiva(c){
  const h=c.HostConfig??{},nano=Number(h.NanoCpus??0),quota=Number(h.CpuQuota??0),period=Number(h.CpuPeriod??0);
  const porNano=nano>0?nano/1e9:null,porPeriodo=quota>0&&period>0?quota/period:null;
  if(porNano!==null&&porPeriodo!==null&&Math.abs(porNano-porPeriodo)>0.001)throw Error('Límites CPU contradictorios');
  return porNano??porPeriodo;
}

export function validarInspeccion(c,cpus,id=null){
  const labels=c.Config?.Labels??{},binding=c.NetworkSettings?.Ports?.['5432/tcp']??[];
  if(c.Name!==`/${NOMBRE}`||labels['com.docker.compose.project']!==PROYECTO
    ||labels['com.docker.compose.service']!=='postgres'||!c.State?.Running
    ||!c.Id||id&&c.Id!==id)throw Error('Contenedor PostgreSQL ajeno, detenido o reemplazado');
  if(!binding.some(p=>p.HostIp==='127.0.0.1'&&p.HostPort==='55465'))
    throw Error('Puerto PostgreSQL distinto del proyecto exclusivo');
  if(c.HostConfig?.Memory!==MEMORIA||cuotaEfectiva(c)!==cpus)
    throw Error(`Cuota esperada ${cpus} CPU/3 GiB no coincide con Docker inspect`);
  return {id:c.Id,nombre:NOMBRE,cpus,memoria_bytes:c.HostConfig.Memory,
    nano_cpus:c.HostConfig.NanoCpus,cpu_quota:c.HostConfig.CpuQuota,cpu_period:c.HostConfig.CpuPeriod,
    comprobado:new Date().toISOString()};
}

export async function ejecutarConCuota({inspeccionar,actualizar,ejecutar,guardar,senales=process,
  muestreoMs=60_000}){
  const evidencia={proyecto:PROYECTO,antes:null,durante:[],despues:null,restaurada:false,
    error:null,error_restauracion:null,resultado_hijo:null};
  let id=null,antes,intentoCambio=false,interrumpida=null,hijoActivo=false,muestraPendiente=Promise.resolve(),errorMuestra=null;
  const abortar=new AbortController();
  const handlers=Object.fromEntries(['SIGINT','SIGTERM'].map(tipo=>[tipo,()=>{
    interrumpida??=tipo;abortar.abort(tipo);
  }]));
  for(const [tipo,handler] of Object.entries(handlers))senales.on(tipo,handler);
  let timer;
  try{
    antes=inspeccionar(NOMBRE);evidencia.antes=validarInspeccion(antes,2);id=antes.Id;
    guardar(evidencia);
    if(interrumpida)throw Error(`Interrumpido antes del cambio: ${interrumpida}`);
    intentoCambio=true;actualizar(id,8,antes);
    evidencia.durante.push(validarInspeccion(inspeccionar(id),8,id));guardar(evidencia);
    if(interrumpida)throw Error(`Interrumpido tras el cambio: ${interrumpida}`);
    const muestrear=async()=>{
      try{evidencia.durante.push(validarInspeccion(inspeccionar(id),8,id));guardar(evidencia);}
      catch(e){errorMuestra=e;abortar.abort('fallo_muestreo');}
    };
    timer=setInterval(()=>{muestraPendiente=muestraPendiente.then(muestrear);},muestreoMs);
    hijoActivo=true;
    evidencia.resultado_hijo=await ejecutar({signal:abortar.signal,muestrear});
    hijoActivo=false;
    if(errorMuestra)throw errorMuestra;
    if(interrumpida)throw Error(`Interrumpido: ${interrumpida}`);
    if(evidencia.resultado_hijo!==0)throw Error(`Verificador terminó ${evidencia.resultado_hijo}`);
  }catch(e){evidencia.error=e.message;}
  finally{
    clearInterval(timer);await muestraPendiente;
    if(errorMuestra)evidencia.error??=errorMuestra.message;
    if(interrumpida)evidencia.error??=`Interrumpido: ${interrumpida}`;
    if(hijoActivo)abortar.abort('limpieza');
    if(intentoCambio)try{
      actualizar(id,2,antes);evidencia.despues=validarInspeccion(inspeccionar(id),2,id);
      evidencia.restaurada=true;
    }catch(e){evidencia.error_restauracion=e.message;}
    try{guardar(evidencia);}catch(e){evidencia.error??=`Evidencia de cuota: ${e.message}`;}
    finally{for(const [tipo,handler] of Object.entries(handlers))senales.off(tipo,handler);}
  }
  return {codigo:evidencia.error||evidencia.error_restauracion?1:0,evidencia};
}

function docker(args){return execFileSync('docker',args,{encoding:'utf8',timeout:15_000,maxBuffer:4*1024*1024}).trim();}
function inspeccionar(target){
  const rows=JSON.parse(docker(['inspect','--type','container',target]));
  if(rows.length!==1)throw Error('Docker inspect no devolvió un contenedor');
  return rows[0];
}
export function argumentosActualizacion(id,cpus,original){
  const h=original.HostConfig;
  if(Number(h.NanoCpus)>0)return ['update','--cpus',String(cpus),id];
  return ['update','--cpu-period',String(h.CpuPeriod),'--cpu-quota',String(cpus*h.CpuPeriod),id];
}
function actualizar(id,cpus,original){docker(argumentosActualizacion(id,cpus,original));}
export function ejecutarHijo(args,{signal,spawnHijo=spawn,matarGrupo=process.kill,graciaMs=15_000}){
  return new Promise((ok,fail)=>{
    const child=spawnHijo(process.execPath,args,{stdio:'inherit',env:process.env,detached:true});
    let timer;
    const enviar=senal=>{
      if(child.pid)try{matarGrupo(-child.pid,senal);return;}catch{}
      child.kill(senal);
    };
    const cancelar=()=>{
      enviar('SIGTERM');
      timer=setTimeout(()=>enviar('SIGKILL'),graciaMs);
    };
    const limpiar=()=>{clearTimeout(timer);signal.removeEventListener('abort',cancelar);};
    signal.addEventListener('abort',cancelar,{once:true});
    if(signal.aborted)cancelar();
    child.once('error',e=>{limpiar();fail(e);});
    child.once('close',(code,senal)=>{limpiar();ok(code??(senal?130:1));});
  });
}

export async function principal(args=process.argv.slice(2)){
  const script='dev/erp/volumen/verificar-concurrencia.mjs';
  if(args[0]!=='--'||args[1]!==script||!args.includes('--jornada-10h'))
    throw Error(`Uso: cuota-postgres-jornada.mjs -- ${script} ... --jornada-10h --resultado /private/tmp/...`);
  const i=args.indexOf('--resultado'),resultado=i>=0?args[i+1]:null;
  if(!resultado||!resolve(resultado).startsWith('/private/tmp/'))throw Error('--resultado debe estar en /private/tmp');
  const evidencia=resultado+'.cuota.json';
  if(existsSync(evidencia)||existsSync(resultado)||existsSync(resultado+'.checkpoint.json')
    ||existsSync(resultado+'.api.log'))
    throw Error('La ruta de evidencia de jornada ya existe');
  if(process.env.ERP_COMPOSE_PROJECT!==PROYECTO||process.env.ERP_DB_PORT!=='55465'
    ||process.env.APP_ENV!=='desarrollo'||process.env.ERP_DB_NAME!=='innovatech_erp_local_test_jornada_10h')
    throw Error('Sólo se admite la copia aislada jornada_10h del proyecto de escala');
  const {codigo,evidencia:datos}=await ejecutarConCuota({inspeccionar,actualizar,
    ejecutar:({signal})=>ejecutarHijo(args.slice(1),{signal}),
    guardar:x=>guardarCheckpointAtomico(evidencia,x)});
  console.log(JSON.stringify({cuota:datos}));return codigo;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.exitCode=await principal();}catch(e){console.error(e.message);process.exitCode=1;}
}
