// Ejecutar sólo mediante entorno-prueba.mjs --sin-servidores, con base desechable.
// Uso: ... -- node dev/erp/volumen/diagnosticar-memoria-arranque.mjs --resultado /private/tmp/memoria.json
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {config,owner} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--resultado')throw Error('Uso: --resultado <archivo JSON nuevo>');
const resultado=args[1],carga=`${resultado}.carga.json`,memoria=`${resultado}.api-memoria.json`;
if(!isAbsolute(resultado)||!resultado.startsWith('/private/tmp/'))
  throw Error('--resultado debe ser ruta nueva bajo /private/tmp');
if([resultado,carga,memoria,`${carga}.api.log`].some(existsSync))
  throw Error('Algún archivo de salida ya existe; use una ruta nueva');
try{
  await exigirBaseDePrueba(owner,config.db.database);
  const preload=pathToFileURL(fileURLToPath(new URL('./precargar-perfil-memoria.mjs',import.meta.url))).href;
  const proceso=spawn(process.execPath,[`--import=${preload}`,
    'dev/erp/volumen/verificar-concurrencia.mjs','--modo','mixto','--rondas','1',
    '--primera-fria','--preparar-cola','--resultado',carga],
  {stdio:'inherit',env:{...process.env,ERP_DIAG_MEM_RESULT:memoria}});
  const codigo=await new Promise((resolve,reject)=>{
    proceso.once('error',reject);
    proceso.once('exit',(code,signal)=>resolve(signal?128:code??1));
  });
  const errores=[];let ensayo,perfil;
  try{ensayo=JSON.parse(readFileSync(carga,'utf8'));}catch(e){errores.push(`Carga ilegible: ${e.code??'ERROR'}`);}
  try{perfil=JSON.parse(readFileSync(memoria,'utf8'));}catch(e){errores.push(`Perfil ilegible: ${e.code??'ERROR'}`);}
  const muestras=ensayo?.rondas?.[0]?.muestras?.length??0;
  if(!muestras)errores.push('Primera ronda sin muestras');
  if(!perfil?.ventanas?.length||!perfil?.cortes?.length)errores.push('Perfil sin muestras de memoria y cortes');
  const informe={version:1,commit:ensayo?.commit??null,
    protocolo:'primera ronda mixta, API fresca, 20 sesiones, cola preparada; diagnóstico optativo de memoria',
    codigo_verificador:codigo,ensayo_aprobado:ensayo?.aprobado??null,
    primera_ronda_muestras:muestras,diagnostico_valido:errores.length===0,
    errores_medicion:errores,informe_carga:carga,perfil_api:memoria};
  writeFileSync(resultado,JSON.stringify(informe,null,2),{flag:'wx',mode:0o600});
  console.log(JSON.stringify(informe));
  if(!informe.diagnostico_valido)process.exitCode=1;
}finally{await owner.end();}
