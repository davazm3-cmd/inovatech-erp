// Hijo de entorno-prueba.mjs. Los negativos deben fallar sin tocar la base origen.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {copiarPaquete,verificarPaquete} from './manifiesto.mjs';
import {entornoRecuperacion,inventarioAdjuntos,contarFuentes} from './base-prueba.mjs';

const root=await mkdtemp(join(tmpdir(),'inovatech-recuperacion-ensayo-'));
function run(file,args,success=true,expectedError=null) {
  const r=spawnSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url)),...args],{env:process.env,encoding:'utf8',maxBuffer:1024*1024});
  if(success) assert.equal(r.status,0,`${file}: ${r.stderr}`);
  else {
    assert.equal(r.status,1,`${file} debía rechazar el paquete normalmente: ${r.stderr}`);
    assert.match(r.stderr,expectedError,`${file} falló por otra causa`);
  }
  console.log(JSON.stringify({step:file,expected:success?'success':'failure',status:r.status,output:success?r.stdout.trim():r.stderr.split('\n').slice(0,4).join('\n')}));
}
try {
  const before=await entornoRecuperacion();
  let expected,expectedDatabases,expectedSources;
  try {
    expected=await inventarioAdjuntos(before.owner);
    expectedSources=await contarFuentes(before.owner);
    expectedDatabases=(await before.owner.query("SELECT datname FROM pg_database WHERE datname LIKE 'innovatech_erp_local_test_rec_%' AND shobj_description(oid,'pg_database')='entorno-prueba' ORDER BY datname")).rows;
  } finally {await before.owner.end();}
  run('./preparar.mjs',[join(root,'origen')]);
  const original=join(root,'origen','paquete');
  const copy=await copiarPaquete(original,join(root,'copia'));
  assert.deepEqual(await verificarPaquete(copy),await verificarPaquete(original));
  run('./ensayar.mjs',[copy]);
  const dump=await open(join(copy,'base.dump'),'r+');
  try {
    const position=(await dump.stat()).size-1,original=Buffer.alloc(1);
    await dump.read(original,0,1,position);
    await dump.write(Buffer.from([original[0]^1]),0,1,position);
    try {run('./ensayar.mjs',[copy],false,/RECUPERACION_INVALIDA: checksum\/tamaño base.dump/);}
    finally {await dump.write(original,0,1,position);}
  } finally {await dump.close();}
  const manifestRaw=await readFile(join(copy,'manifiesto.json'));
  const modified=JSON.parse(manifestRaw);
  // Checksum sintácticamente válido pero manifiesto distinto del contenido restaurado.
  modified.attachments[0].sha256='0'.repeat(64);
  const bytes=Buffer.from(JSON.stringify(modified));
  await writeFile(join(copy,'manifiesto.json'),bytes);
  await writeFile(join(copy,'manifiesto.sha256'),createHash('sha256').update(bytes).digest('hex')+'\n');
  run('./ensayar.mjs',[copy],false,/Adjuntos restaurados completos: IDs, tamaños y hashes/);
  await writeFile(join(copy,'manifiesto.json'),manifestRaw);
  await writeFile(join(copy,'manifiesto.sha256'),createHash('sha256').update(manifestRaw).digest('hex')+'\n');
  const changedCounts=JSON.parse(manifestRaw);
  changedCounts.sources.counts.orders=(BigInt(changedCounts.sources.counts.orders)+1n).toString();
  const changedBytes=Buffer.from(JSON.stringify(changedCounts));
  await writeFile(join(copy,'manifiesto.json'),changedBytes);
  await writeFile(join(copy,'manifiesto.sha256'),createHash('sha256').update(changedBytes).digest('hex')+'\n');
  run('./ensayar.mjs',[copy],false,/Conteos de fuentes restaurados completos/);
  await writeFile(join(copy,'manifiesto.json'),manifestRaw);
  await writeFile(join(copy,'manifiesto.sha256'),createHash('sha256').update(manifestRaw).digest('hex')+'\n');
  run('./ensayar.mjs',[copy]);
  const after=await entornoRecuperacion();
  try {
    assert.deepEqual(await inventarioAdjuntos(after.owner),expected,'El origen conserva todos sus contenidos y metadatos');
    assert.deepEqual(await contarFuentes(after.owner),expectedSources,'El origen conserva sus cinco conteos de negocio');
    const leftovers=(await after.owner.query("SELECT datname FROM pg_database WHERE datname LIKE 'innovatech_erp_local_test_rec_%' AND shobj_description(oid,'pg_database')='entorno-prueba' ORDER BY datname")).rows;
    assert.deepEqual(leftovers,expectedDatabases,'Sin nuevos destinos propios tras el ensayo; no se eliminan bases ajenas');
  } finally {await after.owner.end();}
  console.log(JSON.stringify({isolated_rehearsal:true,negatives:['dump_corrupto','metadatos_no_coinciden_con_contenido','conteos_de_negocio_no_coinciden'],api_available_proven:false,aws_rto_proven:false}));
} finally {await rm(root,{recursive:true,force:true});}
