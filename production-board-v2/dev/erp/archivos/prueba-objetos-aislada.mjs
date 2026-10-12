// Ensayo combinado 8/9: fuente, copia y destino FS diferentes, únicamente datos del arnés.
import assert from 'node:assert/strict';
import {buscarEvidenciaAdjunto} from './evidencia-api.mjs';
import {prepararPerfilAdjuntos} from './preparar-perfil-adjuntos.mjs';
import {spawn} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {finished} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,open,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crearAlmacenamientoPrueba} from './almacenamiento-prueba.mjs';
import {entornoRecuperacion} from './base-prueba.mjs';
import {migrarByteaPrueba} from './migrar-bytea-prueba.mjs';
import {copiarPaquete,verificarPaquete} from './manifiesto.mjs';
import {prepararArchivoMaximo,prepararArchivoRetirado} from './preparar-archivo-maximo.mjs';
import {comprobarEspacio} from './comprobar-espacio.mjs';

const args=process.argv.slice(2),annual=args.includes('--anual'),large=args.includes('--archivo-maximo'),profile=args.includes('--perfil-1000');
if(args.some(a=>!['--anual','--archivo-maximo','--perfil-1000'].includes(a)))throw new Error('Uso: prueba-objetos-aislada.mjs [--anual] [--archivo-maximo]');

const root=await mkdtemp(join(tmpdir(),'inovatech-objetos-recuperacion-'));
const evidenceRoot=await mkdtemp(join(tmpdir(),'inovatech-ensayo-evidencia-'));
let stepNumber=0,completed=false;
async function run(file,args,{failure=null}={}) {
  const p=spawn(process.execPath,[fileURLToPath(new URL(file,import.meta.url)),...args],{env:process.env,stdio:['ignore','pipe','pipe']});
  const logPath=join(evidenceRoot,`${++stepNumber}.stdout.log`),errorPath=join(evidenceRoot,`${stepNumber}.stderr.log`);
  const output=createWriteStream(logPath,{flags:'wx',mode:0o600}),errors=createWriteStream(errorPath,{flags:'wx',mode:0o600});
  let stdout='',stderr='';
  p.stdout.pipe(output);p.stderr.pipe(errors);
  p.stdout.on('data',chunk=>{stdout=(stdout+chunk).slice(-1024*1024);process.stdout.write(chunk);});
  p.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-1024*1024);process.stderr.write(chunk);});
  const status=await new Promise((ok,no)=>{p.once('error',no);p.once('close',ok);});
  await Promise.all([finished(output),finished(errors)]);
  const r={status,stdout,stderr,logPath,errorPath};
  assert.equal(r.status,failure?1:0,`${file}: ${r.stderr}; evidencia completa: ${r.errorPath}`);
  if(failure)assert.match(r.stderr,failure);
  console.log(JSON.stringify({step:file,status:r.status,expected:failure?'failure':'success',stdout_file:logPath,stderr_file:errorPath,output:failure?String(failure):'Verificado; salida completa emitida por el hijo'}));
  return r;
}
const {config,owner,container}=await entornoRecuperacion();
try {
  const sourceOrders=Number((await owner.query('SELECT count(*) FROM orders WHERE laboratory_id=(SELECT id FROM laboratory_context)')).rows[0].count);
  if(annual)assert.ok(sourceOrders>=26000,'El modo anual exige la copia representativa antes de modificarla');
  console.log(JSON.stringify({stage:'preflight',annual,source_orders:sourceOrders,disk:await comprobarEspacio({client:owner,container,directory:root})}));
  await run('./preparar-pendiente-antigua.mjs',[]);
  const withdrawnFixture=await prepararArchivoRetirado({config,client:owner});
  const lab=(await owner.query('SELECT id FROM laboratory_context')).rows[0].id;
  const originals=async()=>(await owner.query(`SELECT attachment_id::text,octet_length(content) AS bytes,encode(sha256(content),'hex') AS sha256
    FROM attachment_contents WHERE laboratory_id=$1 ORDER BY attachment_id`,[lab])).rows;
  const before=await originals();assert.ok(before.length>3,'Se exigen adjuntos de la semilla');
  const storage=await crearAlmacenamientoPrueba({config,root:join(root,'fs-origen')});
  const partial=await migrarByteaPrueba({client:owner,config,storage,max:3});
  assert.equal(partial.copied,3);assert.equal(partial.complete,false);
  const complete=await migrarByteaPrueba({client:owner,config,storage});
  assert.equal(complete.existing,3);assert.equal(complete.complete,true);
  const repeated=await migrarByteaPrueba({client:owner,config,storage});
  assert.equal(repeated.copied,0);assert.equal(repeated.existing,before.length);
  assert.deepEqual(await originals(),before,'Bytea históricos conservados exactamente después de migración');
  console.log(JSON.stringify({migration:{partial,complete,repeated},original_bytes_unchanged:true}));
  const largeFile=large?await prepararArchivoMaximo({config,client:owner,storage}):null;
  if(largeFile)console.log(JSON.stringify({large_file:largeFile}));
  if(profile) {
    const databaseBytes=BigInt((await owner.query('SELECT pg_database_size(current_database())::text AS bytes')).rows[0].bytes);
    console.log(JSON.stringify({stage:'profile_disk_forecast',profile:'1000x64KiB',representative:false,disk:await comprobarEspacio({client:owner,container,directory:root,bundleBytes:databaseBytes+4n*1000n*65536n})}));
  }
  const attachmentProfile=profile?await prepararPerfilAdjuntos({config,client:owner,storage}):null;
  const prepared=JSON.parse((await run('./preparar.mjs',[join(root,'respaldo'),'--objetos-fs',storage.root,'--escritura-concurrente'])).stdout.trim());
  const original=join(root,'respaldo','paquete'),manifest=await verificarPaquete(original);
  assert.equal(manifest.attachments.filter(a=>a.storage==='object').length,before.length+(largeFile?1:0)+(attachmentProfile?.count??0));
  assert.ok(prepared.after_cut_attachment && !manifest.attachments.some(a=>a.id===prepared.after_cut_attachment),'Alta posterior fuera de manifiesto');
  const copy=await copiarPaquete(original,join(root,'copia'));
  await run('./ensayar.mjs',[copy],{failure:/OBJETOS_NO_INTEGRADOS/});
  // Corromper el mayor objeto exige también el rechazo de un archivo cercano al límite,
  // modificando sólo un byte, sin cargarlo entero para el diagnóstico.
  const object=manifest.attachments.filter(a=>a.storage==='object').sort((a,b)=>b.byte_size-a.byte_size)[0].object;
  const handle=await open(join(copy,object.path),'r+');
  try {
    const position=(await handle.stat()).size-1,byte=Buffer.alloc(1);await handle.read(byte,0,1,position);
    await handle.write(Buffer.from([byte[0]^1]),0,1,position);
    try {await run('./ensayar.mjs',[copy,'--objetos-fs',join(root,'rechazo-corrupto')],{failure:/RECUPERACION_INVALIDA: checksum\/tamaño objects/});}
    finally {await handle.write(byte,0,1,position);}
  } finally {await handle.close();}
  // Un historial SQL igual no basta: el producto/dependencias del commit
  // respaldado deben ser compatibles. Rechazos antes de abrir/crear destino.
  const manifestPath=join(copy,'manifiesto.json'),checksumPath=join(copy,'manifiesto.sha256');
  const originalManifest=await readFile(manifestPath),originalChecksum=await readFile(checksumPath);
  try {
    for(const [commit,error] of [['f'.repeat(40),/CODIGO_RESPALDO_NO_DISPONIBLE/],
      ['626a2ca6702203cf4f7bcbbaf363cd1ad6db55c2',/CODIGO_RESPALDO_INCOMPATIBLE/]]) {
      const changed=Buffer.from(JSON.stringify({...manifest,code_commit:commit}));
      await writeFile(manifestPath,changed);await writeFile(checksumPath,createHash('sha256').update(changed).digest('hex')+'\n');
      await run('./ensayar.mjs',[copy,'--objetos-fs',join(root,'rechazo-codigo')],{failure:error});
    }
  } finally {await writeFile(manifestPath,originalManifest);await writeFile(checksumPath,originalChecksum);}
  const recovery=await run('./ensayar.mjs',[copy,'--objetos-fs',join(root,'fs-restaurado'),'--api','--esperar-cola-ms',annual?'900000':'60000','--exigir-400-dias',...(annual?['--exigir-anual']:[])]);
  const report=recovery.stdout.split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(x=>x.rehearsal===true);
  assert.ok(report);assert.equal(report.api_available_proven,true);
  for(const proof of [{projections:report.projections,original_keys:report.original_keys},report.api.recovered_projections]) {
    assert.ok(proof);assert.deepEqual(Object.keys(proof.projections).sort(),['custody','material','original_demand','production']);
    assert.ok(Object.values(proof.projections).every(v=>v===true));
    assert.equal(proof.original_keys.missing,'0');assert.equal(proof.original_keys.extra,'0');
    assert.equal(proof.original_keys.expected,proof.original_keys.actual);
  }
  assert.equal((await buscarEvidenciaAdjunto(report.api.attachments.evidence.path,withdrawnFixture))?.status,410,'Retiro conservado en la API recuperada');
  const after=await originals();
  assert.deepEqual(after.filter(a=>a.attachment_id!==prepared.after_cut_attachment),before,'El ensayo conserva originales bytea de la fuente');
  assert.equal(after.length,before.length+1,'La fuente sí conserva la alta posterior al corte');
  console.log(JSON.stringify({objects_rehearsal:true,annual,source_orders:sourceOrders,source_bytea_retained:true,manifest_objects:manifest.attachments.length,attachment_profile:attachmentProfile,large_file:largeFile,after_cut_attachment_excluded:true,recovery:report,aws_rto_proven:false,aws_version_mapping_proven:false}));
  completed=true;
} finally {
  try {await owner.end();} finally {
    if(completed)await rm(root,{recursive:true,force:true});
    else console.error(JSON.stringify({stage:'failed_rehearsal_retained',directory:root,evidence_directory:evidenceRoot,reason:'Inspeccionar destino/marker antes de eliminar objetos; nunca borrar tras cleanup indeterminado'}));
  }
}
