// Puente del arnés hacia la API en un contenedor Linux (VmRSS en Linux: se mide e informa, sin tope; D-A3, David
// 2026-11-18). verificar-concurrencia lo lanza en lugar de api-concurrente.mjs con --api-contenedor <imagen>; habla el mismo
// IPC, así que la carga, las rondas y los contadores son los de siempre.
// · La imagen es la de Dockerfile.api construida desde el mismo checkout (fuentes, dependencias de producción, Node y
//   usuario de la imagen); se montan solo, de lectura, dev/ y apps/api/test-erp/ para el envoltorio de medición.
// · El contenedor se une a la red de PostgreSQL y a la de OIDC del proyecto Compose del arnés; relevo-contenedor.mjs
//   reenvía dentro los puertos de 127.0.0.1 que espera la configuración de desarrollo y publica la API en un puerto libre.
// · Sin límites de CPU ni memoria: se mide el proceso, no la cuota. Pasa las variables MALLOC_* (ensayos del asignador de glibc).
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';

if(!process.send)throw Error('Se requiere IPC del verificador');
const i=process.argv.indexOf('--imagen'),imagen=i<0?null:process.argv[i+1];
if(!imagen||!/^[a-z0-9][a-z0-9._/:-]{0,127}$/.test(imagen))throw Error('--imagen requerida');
const flags=process.argv.slice(2).filter((_,k,a)=>a[k]!=='--imagen'&&a[k-1]!=='--imagen');
const proyecto=process.env.ERP_COMPOSE_PROJECT;
if(!proyecto||!/^[a-z0-9_-]+$/.test(proyecto))throw Error('ERP_COMPOSE_PROJECT requerido');
const raiz=fileURLToPath(new URL('../../..',import.meta.url)).replace(/\/$/,'');
const docker=(...a)=>execFileSync('docker',a,{encoding:'utf8'}).trim();
// IP y red de un contenedor del proyecto (la primera red a la que está unido).
function red(servicio){const [nombre,ip]=docker('inspect',`${proyecto}-${servicio}-1`,'--format',
  '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{$v.IPAddress}}{{"\\n"}}{{end}}').split('\n')[0].split(' ');
  if(!nombre||!ip)throw Error(`Sin red para ${servicio}`);return {nombre,ip};}
const puertoLibre=()=>new Promise((resolve,reject)=>{const s=createServer();s.once('error',reject);
  s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port));});});

const pg=red('postgres'),oidc=red('keycloak'),publico=await puertoLibre();
const nombre=`inovatech-medicion-api-${randomBytes(4).toString('hex')}`;
const variables=Object.keys(process.env).filter(k=>/^(ERP_|P7_|OIDC_|MALLOC_)/.test(k)||['APP_ENV','LAB_TIMEZONE'].includes(k));
docker('create','-i','--name',nombre,'--network',pg.nombre,'-p',`127.0.0.1:${publico}:${publico}`,
  ...variables.flatMap(k=>['-e',k]),'-e',`RELEVO_DB_DESTINO=${pg.ip}:5432`,'-e',`RELEVO_OIDC_DESTINO=${oidc.ip}:8080`,
  '-e',`RELEVO_PUERTO_PUBLICO=${publico}`,
  '-v',`${raiz}/dev:/app/dev:ro`,'-v',`${raiz}/apps/api/test-erp:/app/apps/api/test-erp:ro`,
  imagen,'node','dev/erp/volumen/relevo-contenedor.mjs',...flags);
if(oidc.nombre!==pg.nombre)docker('network','connect',oidc.nombre,nombre);
const imagenId=docker('image','inspect',imagen,'--format','{{.Id}}');
const ctr=spawn('docker',['start','-a','-i',nombre],{stdio:['pipe','pipe','inherit']});
let cerrado=false;
const limpiar=()=>{try{execFileSync('docker',['rm','-f',nombre],{stdio:'ignore'});}catch{}};
createInterface({input:ctr.stdout}).on('line',l=>{let m;try{m=JSON.parse(l);}catch{process.stderr.write(l+'\n');return;}
  if(m?.tipo==='ready')m={...m,contenedor:{imagen,imagen_id:imagenId,nombre}};
  if(process.connected)process.send(m);});
process.on('message',m=>{if(!cerrado)ctr.stdin.write(JSON.stringify(m)+'\n');});
process.once('disconnect',()=>{cerrado=true;ctr.stdin.end();setTimeout(limpiar,15000).unref();});
ctr.on('exit',code=>{limpiar();process.exit(code??1);});
for(const s of ['SIGTERM','SIGINT'])process.once(s,()=>{cerrado=true;ctr.stdin.end();});
