import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {verificarCompatibilidadCodigo} from '../dev/erp/archivos/version-codigo.mjs';
import {limpiarDestino} from '../dev/erp/archivos/limpiar-destino.mjs';
// git se ejecuta sin las variables locales del repositorio (GIT_DIR, GIT_INDEX_FILE, GIT_WORK_TREE…): si esta prueba corre dentro
// de un gancho de Git, heredarlas haría que `git init`, `git config` y `git commit` del repositorio desechable escribieran en el
// repositorio real (incidente del 2026-11-22). Se quitan de process.env para que tampoco las herede version-codigo.mjs.
for (const v of spawnSync('git',['rev-parse','--local-env-vars'],{encoding:'utf8'}).stdout.split('\n').filter(Boolean)) delete process.env[v];
async function repository(t) {
 const cwd=await mkdtemp(join(tmpdir(),'inovatech-rec-code-'));t.after(()=>rm(cwd,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','--quiet');git('config','user.name','Recuperación de prueba');git('config','user.email','recovery@example.invalid');
 await mkdir(join(cwd,'production-board-v2/apps/api/src'),{recursive:true});
 await writeFile(join(cwd,'production-board-v2/apps/api/src/app.js'),'// producto inicial\n');
 await writeFile(join(cwd,'production-board-v2/package-lock.json'),'{}\n');
 const commit=()=>{git('add','.');git('commit','--quiet','-m','fixture');return git('rev-parse','HEAD');};
 return {cwd,git,commit,source:commit()};
}
test('commits distintos sólo de docs/herramientas son compatibles con el respaldo',async t=>{
 const r=await repository(t);await mkdir(join(r.cwd,'production-board-v2/dev/erp/archivos'),{recursive:true});
 await writeFile(join(r.cwd,'production-board-v2/dev/erp/archivos/ensayar.mjs'),'// herramienta\n');
 await writeFile(join(r.cwd,'PLAN.md'),'documentación\n');const target=r.commit();assert.notEqual(target,r.source);
 assert.deepEqual(verificarCompatibilidadCodigo(r.source,{cwd:r.cwd}),{source_commit:r.source,target_commit:target,product_tree_equal:true});
});
test('API o dependencias distintas y producto dirty fallan sin legitimar el commit',async t=>{
 const r=await repository(t),api=join(r.cwd,'production-board-v2/apps/api/src/app.js');
 await writeFile(api,'// cambio no confirmado\n');assert.throws(()=>verificarCompatibilidadCodigo(r.source,{cwd:r.cwd}),/PRODUCTO_SIN_COMMIT/);
 r.commit();assert.throws(()=>verificarCompatibilidadCodigo(r.source,{cwd:r.cwd}),/INCOMPATIBLE/);
 const current=r.git('rev-parse','HEAD');await writeFile(join(r.cwd,'production-board-v2/package-lock.json'),'{"version":1}\n');r.commit();
 assert.throws(()=>verificarCompatibilidadCodigo(current,{cwd:r.cwd}),/INCOMPATIBLE/);
 await writeFile(join(r.cwd,'production-board-v2/apps/api/src/nuevo.js'),'// sin commit\n');
 assert.throws(()=>verificarCompatibilidadCodigo(r.git('rev-parse','HEAD'),{cwd:r.cwd}),/PRODUCTO_SIN_COMMIT/);
});
test('migraciones, web y dominio compartido también forman parte del producto compatible',async t=>{
 const r=await repository(t);
 for(const name of ['apps/api/migrations/100_fixture.sql','apps/web/src/app.js','shared/model.mjs']) {
  const source=r.git('rev-parse','HEAD'),file=join(r.cwd,'production-board-v2',name);
  await mkdir(file.slice(0,file.lastIndexOf('/')),{recursive:true});await writeFile(file,'// fuente sintética\n');r.commit();
  assert.throws(()=>verificarCompatibilidadCodigo(source,{cwd:r.cwd}),/INCOMPATIBLE/);
 }
});
test('commit desconocido o forma inválida no permiten reconstrucción',async t=>{
 const r=await repository(t);assert.throws(()=>verificarCompatibilidadCodigo('f'.repeat(40),{cwd:r.cwd}),/NO_DISPONIBLE/);
 assert.throws(()=>verificarCompatibilidadCodigo('HEAD',{cwd:r.cwd}),/INVALIDO/);
});
function cleanupFixture({ownerFailure=false,marker='entorno-prueba',dropFailure=false}={}) {
 const calls=[];const error=new Error('SOURCE_CLOSE_FAILED');
 const options={restored:{async end(){calls.push('restored.end');}},owner:{async end(){calls.push('owner.end');if(ownerFailure)throw error;}},
  admin:{async query(sql){calls.push(sql.startsWith('DROP')?'drop':'marker');if(sql.startsWith('DROP')){if(dropFailure)throw new Error('DROP_BLOCKED');return {};}return {rows:[{marker}]};},async end(){calls.push('admin.end');}},
  created:true,target:'innovatech_erp_local_test_rec_abcdef123456',storage:{async close(){calls.push('storage.close');}},objectsCreated:true,objectsDirectory:'owned-test-directory'};
 return {calls,error,options,dependencies:{async eliminarDirectorio(){calls.push('remove.objects');}}};
}
test('fallo al cerrar owner no omite DROP marcado, cierre admin ni limpieza de objetos propios',async()=>{
 const f=cleanupFixture({ownerFailure:true});await assert.rejects(limpiarDestino(f.options,f.dependencies),e=>e===f.error);
 assert.deepEqual(f.calls,['restored.end','owner.end','marker','drop','admin.end','storage.close','remove.objects']);
});
test('marcador incorrecto y DROP bloqueado retienen objetos y cierran admin',async()=>{
 for(const scenario of [{marker:'ajeno'},{dropFailure:true}]){
  const f=cleanupFixture(scenario);await assert.rejects(limpiarDestino(f.options,f.dependencies));
  assert.ok(f.calls.includes('admin.end'));assert.ok(f.calls.includes('storage.close'));assert.ok(!f.calls.includes('remove.objects'));
  if(scenario.marker)assert.ok(!f.calls.includes('drop'));
 }
});
test('destino inválido no se borra y cleanup funciona también antes de CREATE',async()=>{
 const bad=cleanupFixture();bad.options.target='innovatech_erp_local';await assert.rejects(limpiarDestino(bad.options,bad.dependencies),/inválido/);
 assert.ok(!bad.calls.includes('marker'));assert.ok(!bad.calls.includes('drop'));assert.ok(bad.calls.includes('admin.end'));
 const early=cleanupFixture({ownerFailure:true});early.options.created=false;
 await assert.rejects(limpiarDestino(early.options,early.dependencies),e=>e===early.error);
 assert.deepEqual(early.calls,['restored.end','owner.end','admin.end','storage.close','remove.objects']);
});
