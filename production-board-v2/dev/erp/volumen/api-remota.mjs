// Puente del modo remoto (punto 2 de David, 2026-11-19), en el servicio generador. verificar-concurrencia lo lanza en lugar
// de api-concurrente.mjs con --api-remota <url del relevo>; habla el mismo IPC, así que la carga, las rondas y los
// contadores son los de siempre, pero la API medida corre en otro servicio (relevo-remoto.mjs) y se le habla solo por la
// red privada de Railway, con la clave compartida RELEVO_CLAVE. Pasa al relevo las mismas variables que api-contenedor.mjs.
import {exigirSinDominioPublico,claveRelevo} from './red-privada.mjs';

if(!process.send)throw Error('Se requiere IPC del verificador');
exigirSinDominioPublico();
const clave=claveRelevo();
const i=process.argv.indexOf('--url'),relevo=i<0?null:process.argv[i+1];
if(!relevo||!/^http:\/\/[a-z0-9.-]+\.railway\.internal:\d{4,5}$|^http:\/\/(127\.0\.0\.1|\[::1\]):\d{4,5}$/.test(relevo))
  throw Error('--url del relevo: http://<servicio>.railway.internal:<puerto> (o bucle local para la prueba)');
const flags=process.argv.slice(2).filter((_,k,a)=>a[k]!=='--url'&&a[k-1]!=='--url');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(ERP_|P7_|OIDC_|MALLOC_)/.test(k)||['APP_ENV','LAB_TIMEZONE'].includes(k)));
const llamar=async(metodo,ruta,cuerpo,ms=120000)=>{const r=await fetch(relevo+ruta,{method:metodo,
  headers:{'x-relevo-clave':clave,'content-type':'application/json'},body:cuerpo===undefined?undefined:JSON.stringify(cuerpo),
  signal:AbortSignal.timeout(ms)});return r.json();};
let cerrado=false;
const salir=codigo=>{cerrado=true;clearInterval(vigia);process.exit(codigo);};
const listo=await llamar('POST','/arrancar',{flags,env});
if(listo?.tipo!=='ready'){process.send({tipo:'error',mensaje:`relevo: ${listo?.mensaje??JSON.stringify(listo)}`});process.exit(1);}
// La API escucha en «::» del otro servicio: el generador la alcanza por el mismo nombre privado que el relevo.
const puertoApi=new URL(listo.url).port,host=new URL(relevo).hostname;
process.send({...listo,url:`http://${host}:${puertoApi}`,remota:{relevo,url_local:listo.url}});
const vigia=setInterval(async()=>{if(cerrado)return;try{const e=await llamar('GET','/estado',undefined,10000);
  if(e.api==='terminada')salir(e.codigo??1);}catch{}},5000);
process.on('message',async m=>{if(cerrado)return;
  try{const r=await llamar('POST','/mensaje',{m},m==='stop'?30000:70000);
    if(m==='stop'){salir(0);return;}if(process.connected)process.send(r);}
  catch(e){if(process.connected)process.send({tipo:'error',mensaje:`relevo ${m}: ${e.message}`});}});
process.once('disconnect',async()=>{try{await llamar('POST','/mensaje',{m:'stop'},30000);}catch{}salir(0);});
