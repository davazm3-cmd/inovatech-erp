// Relevo dentro del contenedor Linux de medición (D-A3: VmRSS de la API en Linux). Lo arranca api-contenedor.mjs.
// · Lanza api-concurrente.mjs como hijo con IPC y traduce: cada línea JSON de stdin es un mensaje para la API y cada mensaje
//   de la API sale como una línea JSON por stdout. La salida propia de la API va a stderr (el registro del arnés).
// · La configuración de desarrollo apunta a 127.0.0.1 (base y OIDC): aquí se reenvían esos puertos a los contenedores reales
//   y la API, que escucha en 127.0.0.1, se publica en RELEVO_PUERTO_PUBLICO. El reenvío corre en este proceso, no en la API.
// · Lee VmRSS y VmHWM de /proc/<pid>/status de la API cada segundo y los añade a «ready», «stats» y «stats-compact».
import {fork} from 'node:child_process';
import {createServer,connect} from 'node:net';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {release} from 'node:os';

const env=process.env;
const destino=v=>{const [host,port]=String(v??'').split(':');if(!host||!/^\d+$/.test(port??''))throw Error('Destino de reenvío inválido');return {host,port:Number(port)};};
const reenvios=[[Number(env.ERP_DB_PORT),destino(env.RELEVO_DB_DESTINO),'127.0.0.1'],[Number(env.ERP_OIDC_PORT),destino(env.RELEVO_OIDC_DESTINO),'127.0.0.1']];
const publico=Number(env.RELEVO_PUERTO_PUBLICO);
if(!Number.isInteger(publico))throw Error('RELEVO_PUERTO_PUBLICO requerido');
const salir=(m)=>{process.stdout.write(JSON.stringify(m)+'\n');};
function reenviar(puerto,haciaHost,haciaPuerto,host){return new Promise((resolve,reject)=>{
  const s=createServer(c=>{const d=connect(haciaPuerto,haciaHost);c.pipe(d);d.pipe(c);
    const cerrar=()=>{c.destroy();d.destroy();};c.on('error',cerrar);d.on('error',cerrar);});
  s.once('error',reject);s.listen(puerto,host,()=>resolve(s));});}
for(const [puerto,d,host] of reenvios)await reenviar(puerto,d.host,d.port,host);

const memoria=pid=>{try{const s=readFileSync(`/proc/${pid}/status`,'utf8');
  const kb=k=>{const m=s.match(new RegExp(`^${k}:\\s+(\\d+) kB`,'m'));return m?Number(m[1])*1024:null;};
  return {vmrss_bytes:kb('VmRSS'),vmhwm_bytes:kb('VmHWM')};}catch{return {vmrss_bytes:null,vmhwm_bytes:null};}};
const api=fork(new URL('api-concurrente.mjs',import.meta.url),process.argv.slice(2),{stdio:['ignore',2,2,'ipc'],execArgv:['--expose-gc']});
let vmrssMax=0,muestras=0;
const muestreo=setInterval(()=>{const m=memoria(api.pid);if(m.vmrss_bytes!==null){muestras++;vmrssMax=Math.max(vmrssMax,m.vmrss_bytes);}},1000);
const linux=()=>({...memoria(api.pid),vmrss_max_muestreo_bytes:vmrssMax,muestras_vmrss:muestras,kernel:release()});
api.on('message',m=>{
  if(m?.tipo==='ready'){const local=new URL(m.url);
    reenviar(publico,local.hostname,Number(local.port),'0.0.0.0').then(()=>salir({...m,url_contenedor:m.url,url:`http://127.0.0.1:${publico}`,linux:linux()}))
      .catch(e=>salir({tipo:'error',mensaje:'reenvío de la API: '+e.message}));return;}
  salir(m?.tipo==='stats'||m?.tipo==='stats-compact'?{...m,linux:linux()}:m);
});
createInterface({input:process.stdin}).on('line',l=>{if(!l.trim()||!api.connected)return;try{api.send(JSON.parse(l));}catch(e){process.stderr.write('relevo: '+e.message+'\n');}})
  .on('close',()=>{if(api.connected)api.disconnect();});
api.on('exit',(code,signal)=>{clearInterval(muestreo);process.exit(code??(signal?1:0));});
for(const s of ['SIGTERM','SIGINT'])process.once(s,()=>api.kill('SIGTERM'));
