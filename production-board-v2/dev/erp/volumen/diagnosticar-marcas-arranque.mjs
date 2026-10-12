// Ejecutar sólo dentro de entorno-prueba.mjs --sin-servidores. No modifica la
// API ni el protocolo de primera tanda del verificador de concurrencia.
// Uso: ... -- node dev/erp/volumen/diagnosticar-marcas-arranque.mjs --resultado /private/tmp/marcas.json
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {performance} from 'node:perf_hooks';
import {config,owner} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {TABLAS_SENALES,atribuirMarca,resumirMarcas,diagnosticoValido} from './atribuir-marcas.mjs';

const args=process.argv.slice(2),indice=args.indexOf('--resultado'),control=args.includes('--control-escritura');
if(indice<0||!args[indice+1]||args[indice+1].startsWith('--')||args.length!==(control?3:2))
  throw Error('Uso: --resultado <archivo JSON nuevo> [--control-escritura]');
const resultado=args[indice+1],carga=`${resultado}.carga.json`;
if(!isAbsolute(resultado)||!resultado.startsWith('/private/tmp/'))
  throw Error('--resultado debe ser una ruta nueva bajo /private/tmp');
if(existsSync(resultado)||existsSync(carga))throw Error('El resultado ya existe; use una ruta nueva');
try{
await exigirBaseDePrueba(owner,config.db.database);

const ultimo=async()=> (await owner.query(`SELECT transaction_id::text AS xid FROM health_changes
  WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
  ORDER BY transaction_id DESC LIMIT 1`,[config.labId])).rows[0]?.xid??'0';
const baseline=await ultimo(),inicio=performance.now(),vistos=new Map(),errores=[];
let ocupado=false;
async function muestrear(){
  if(ocupado)return;
  ocupado=true;
  try{
    const rows=(await owner.query(`SELECT transaction_id::text AS xid FROM health_changes
      WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
        AND transaction_id>$2::xid8 ORDER BY transaction_id`,[config.labId,baseline])).rows;
    for(const {xid} of rows)if(!vistos.has(xid))vistos.set(xid,Math.round(performance.now()-inicio));
  }catch(e){if(errores.length<20)errores.push(e.code??e.message);}finally{ocupado=false;}
}

const proceso=spawn(process.execPath,['dev/erp/volumen/verificar-concurrencia.mjs',
  '--modo','mixto','--rondas','1','--primera-fria','--resultado',carga,
  ...(control?['--segundos','3','--pausa-ms','1000','--intervalo-escritura-ms','10000','--escrituras']:[])],
{stdio:'inherit',env:process.env});
const timer=setInterval(()=>void muestrear(),100);
let codigo;
try{
  codigo=await new Promise((resolve,reject)=>{
    proceso.once('error',reject);
    proceso.once('exit',(code,signal)=>resolve(signal?128:code??1));
  });
}finally{clearInterval(timer);await muestrear();}

let ensayo=null;
try{ensayo=JSON.parse(readFileSync(carga,'utf8'));}catch(e){errores.push(`Informe de carga ilegible: ${e.code??e.message}`);}
const horizonte=ensayo?.horizonte_inicial;
if(!horizonte||!/^[0-9]+$/.test(horizonte))errores.push('El verificador no registró horizonte_inicial');
const ordenesEscritas=control?(ensayo?.sostenida?.escrituras??[]).filter(e=>e.visible&&e.captura===201&&e.correccion===200&&e.cancelacion===200)
  .map(e=>e.order_id):[];
if(control&&!ordenesEscritas.length)errores.push('Control sin captura/corrección/cancelación confirmadas');
const xidsEscritor=new Set();
if(ordenesEscritas.length)for(const [tabla,columna] of [['orders','id'],['order_admin','order_id'],['works','order_id']]){
  const rows=(await owner.query(`SELECT DISTINCT xmin::text AS xid FROM public.${tabla}
    WHERE laboratory_id=$1 AND ${columna}=ANY($2::uuid[])`,[config.labId,ordenesEscritas])).rows;
  for(const row of rows)xidsEscritor.add(row.xid);
}
const xids=(await owner.query(`SELECT transaction_id::text AS xid FROM health_changes
  WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
    AND transaction_id>$2::xid8 ORDER BY transaction_id`,[config.labId,baseline])).rows.map(r=>r.xid);
// xmin es xid de 32 bits; fuera de este horizonte no se compararía sin
// distinguir generaciones y una coincidencia numérica sería engañosa.
if(xids.some(xid=>BigInt(xid)>4294967295n))errores.push('xmin de 32 bits no atribuye xid8 después de wraparound');
const tablas=[...new Set(Object.values(TABLAS_SENALES).flat().concat(['business_events']))];
const porXid=new Map(xids.map(xid=>[xid,{}]));
for(const tabla of tablas){
  // Sólo identificadores fijos de este archivo. Ninguna fila ni columna de
  // negocio entra en el informe, y no se consulta SQL activo con posibles datos.
  const rows=(await owner.query(`SELECT xmin::text AS xid,count(*)::int AS filas FROM public.${tabla}
    WHERE laboratory_id=$1 AND xmin::text=ANY($2::text[]) GROUP BY xmin::text`,[config.labId,xids])).rows;
  for(const {xid,filas} of rows)porXid.get(xid)[tabla]=filas;
}
const marcas=xids.map(xid=>({xid,primera_observacion_ms:vistos.get(xid)??null,
  senales:porXid.get(xid),escritura_confirmada:xidsEscritor.has(xid),
  atribucion:horizonte?atribuirMarca({xid,horizonteInicial:horizonte,senales:porXid.get(xid),
    escrituraConfirmada:xidsEscritor.has(xid)}):'sin_atribuir'}));
const informe={version:1,commit:ensayo?.commit??null,
  protocolo:`primera ronda mixta, API fresca, 20 sesiones; ${control?'un ciclo de escritura posterior':'sin escritor de usuario'}`,
  observacion:'sondeo cada 100 ms; xmin sólo de filas aún visibles, no prueba el autor de UPDATE/DELETE ni la hora de COMMIT',
  base_xid:baseline,horizonte_inicial:horizonte??null,duracion_ms:Math.round(performance.now()-inicio),
  codigo_verificador:codigo,ensayo_aprobado:ensayo?.aprobado??null,
  primera_ronda_muestras:ensayo?.rondas?.[0]?.muestras?.length??0,
  marcas,totales:horizonte?resumirMarcas(marcas,horizonte):null,errores_medicion:errores,
  informe_carga:carga};
informe.diagnostico_valido=diagnosticoValido({muestras:informe.primera_ronda_muestras,erroresMedicion:errores});
writeFileSync(resultado,JSON.stringify(informe,null,2),{flag:'wx',mode:0o600});
console.log(JSON.stringify({resultado,totales:informe.totales,codigo_verificador:codigo,
  ensayo_aprobado:informe.ensayo_aprobado,errores_medicion:errores.length}));
if(!informe.diagnostico_valido)process.exitCode=1;
}finally{await owner.end();}
