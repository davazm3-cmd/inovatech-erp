// Relevo del modo remoto (punto 2 de David, 2026-11-19), en el servicio donde corre la API medida (carga).
// Arranca api-concurrente.mjs como hijo con el mismo IPC de siempre y publica un canal de control HTTP solo en la red
// privada: el generador (otro servicio, api-remota.mjs) le reenvía ahí los mensajes del verificador (stats-compact,
// reset-sql, gc-heap, …) y recibe la respuesta del mismo tipo. Ni el canal ni los contadores están en el código del ERP.
//   POST /arrancar  {flags:[…], env:{…}}  arranca la API (una sola vez) y espera su «ready»
//   POST /mensaje   {m:"stats-compact"}   reenvía y devuelve la respuesta del mismo tipo (o {tipo:'error'})
//   GET  /estado                           {api:'arrancando'|'lista'|'terminada', codigo, senal}
// Uso (dentro de carga, como hijo de un entorno con la base ya preparada):
//   RELEVO_CLAVE=… node dev/erp/volumen/relevo-remoto.mjs [--puerto 3199]
import {createServer} from 'node:http';
import {fork} from 'node:child_process';
import {exigirSinDominioPublico,esPrivada,claveRelevo,claveValida} from './red-privada.mjs';

exigirSinDominioPublico();
const clave=claveRelevo();
const i=process.argv.indexOf('--puerto'),puerto=i<0?3199:Number(process.argv[i+1]);
if(!Number.isInteger(puerto)||puerto<1024||puerto>65535)throw Error('--puerto inválido');
// Solo flags conocidos del envoltorio y variables del arnés: el generador no elige qué se ejecuta.
const FLAGS=new Set(['--sin-paralelismo','--diagnostico-event-loop','--sql-detalle','--p6-cut-diagnostic']);
const VARIABLE=k=>/^(ERP_|P7_|OIDC_|MALLOC_)/.test(k)||['APP_ENV','LAB_TIMEZONE'].includes(k);
let api=null,listo=null,estado={api:'sin_arrancar'};
const esperas=new Map();
function arrancar(flags,env){
  const extra=Object.fromEntries(Object.entries(env??{}).filter(([k,v])=>VARIABLE(k)&&typeof v==='string'));
  api=fork(new URL('api-concurrente.mjs',import.meta.url),[...flags.filter(f=>FLAGS.has(f)),'--escuchar','::'],
    {env:{...process.env,...extra},stdio:['ignore','inherit','inherit','ipc'],execArgv:['--expose-gc']});
  estado={api:'arrancando'};
  listo=new Promise((resolve,reject)=>{
    api.on('message',m=>{
      if(m?.tipo==='ready'){estado={api:'lista'};resolve(m);return;}
      if(m?.tipo==='error'){for(const [t,c] of esperas){for(const r of c)r(m);esperas.delete(t);}return;}
      const r=esperas.get(m?.tipo)?.shift();if(r)r(m);});
    api.once('exit',(codigo,senal)=>{estado={api:'terminada',codigo,senal};reject(Error(`API terminó ${codigo??senal}`));
      for(const [t,c] of esperas){for(const r of c)r({tipo:'error',mensaje:`API terminó ${codigo??senal}`});esperas.delete(t);}});
  });
  listo.catch(()=>{});
}
const pedir=(m,ms)=>new Promise(resolve=>{
  if(!api||estado.api!=='lista'||!api.connected){resolve({tipo:'error',mensaje:`API ${estado.api}`});return;}
  const t=setTimeout(()=>{const c=esperas.get(m);const k=c?.indexOf(fin);if(k>=0)c.splice(k,1);resolve({tipo:'error',mensaje:`Sin mensaje ${m}`});},ms);
  const fin=r=>{clearTimeout(t);resolve(r);};
  if(!esperas.has(m))esperas.set(m,[]);esperas.get(m).push(fin);api.send(m);
});
const cuerpo=req=>new Promise((resolve,reject)=>{let n=0;const partes=[];
  req.on('data',d=>{n+=d.length;if(n>65536){reject(Error('cuerpo grande'));req.destroy();}else partes.push(d);});
  req.on('end',()=>{try{resolve(partes.length?JSON.parse(Buffer.concat(partes)):{});}catch(e){reject(e);}});});
const responder=(res,codigo,obj)=>{res.writeHead(codigo,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
const servidor=createServer(async(req,res)=>{
  try{
    if(!esPrivada(req.socket.remoteAddress)){responder(res,403,{error:'solo red privada'});return;}
    if(!claveValida(req.headers['x-relevo-clave'],clave)){responder(res,401,{error:'clave'});return;}
    if(req.method==='GET'&&req.url==='/estado'){responder(res,200,estado);return;}
    if(req.method==='POST'&&req.url==='/arrancar'){const b=await cuerpo(req);
      if(!api)arrancar(Array.isArray(b.flags)?b.flags:[],b.env);
      try{responder(res,200,await listo);}catch(e){responder(res,503,{tipo:'error',mensaje:e.message});}return;}
    if(req.method==='POST'&&req.url==='/mensaje'){const {m}=await cuerpo(req);
      if(!/^[a-z-]{2,30}$/.test(m??'')){responder(res,400,{error:'mensaje'});return;}
      if(m==='stop'){if(api&&estado.api==='lista'){const fin=new Promise(r=>api.once('exit',r));api.send('stop');
          const t=setTimeout(()=>api.kill('SIGTERM'),10000);await fin;clearTimeout(t);}
        responder(res,200,{tipo:'stop',...estado});setTimeout(()=>process.exit(0),200);return;}
      responder(res,200,await pedir(m,m==='stats'||m==='cut-diagnostic'?60000:15000));return;}
    responder(res,404,{error:'ruta'});
  }catch(e){responder(res,400,{error:String(e.message).slice(0,200)});}
});
servidor.listen({host:'::',port:puerto},()=>console.log(JSON.stringify({relevo:'listo',puerto})));
for(const s of ['SIGTERM','SIGINT'])process.once(s,()=>{try{api?.kill('SIGTERM');}catch{}setTimeout(()=>process.exit(0),2000);});
