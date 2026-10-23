import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,symlink,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validarManifiesto,escribirManifiesto,verificarPaquete,copiarPaquete} from '../dev/erp/archivos/manifiesto.mjs';

const hash = x => createHash('sha256').update(x).digest('hex');
const id = '00000000-0000-4000-8000-000000000001';
function manifest() {
  return {format:'inovatech-recuperacion-local-v1',created_at:'2026-10-11T00:00:00Z',code_commit:'a'.repeat(40),database:'innovatech_erp_local_test_recuperacion',snapshot:'1:2:',migrations:[{name:'001_test.sql',sha256:'b'.repeat(64)}],dump:{path:'base.dump',byte_size:4,sha256:hash('dump')},sources:{laboratory_id:id,counts:{orders:'2',works:'3',production_units:'5',business_events:'8',audit_entries:'13'}},attachments:[{laboratory_id:id,id,byte_size:3,sha256:hash('pdf'),storage:'bytea',object:null}]};
}
async function fixture(t, mutate=()=>{}) {
  const root=await mkdtemp(join(tmpdir(),'inovatech-recuperacion-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const m=manifest();mutate(m);
  await writeFile(join(root,'base.dump'),'dump');
  if(m.attachments[0].storage==='object') await writeFile(join(root,'objeto.bin'),'pdf');
  await escribirManifiesto(root,m);
  return {root,m};
}
test('paquete bytea válido y copia local completa verificable',async t=>{
  const {root,m}=await fixture(t);
  assert.deepEqual(await verificarPaquete(root),m);
  const destination=root+'-copia';t.after(()=>rm(destination,{recursive:true,force:true}));
  const copy=await copiarPaquete(root,destination);
  assert.deepEqual(await verificarPaquete(copy),m);
  assert.equal((await readFile(join(copy,'base.dump'))).toString(),'dump');
  await assert.rejects(copiarPaquete(root,destination));
});
test('objetos opcionales tienen bytes/hash y versión explícita',async t=>{
  const {root,m}=await fixture(t,m=>{m.attachments[0].storage='object';m.attachments[0].object={path:'objeto.bin',byte_size:3,sha256:hash('pdf'),storage_target:'prueba',object_key:`${id}/${id}/${hash('pdf')}`,version_id:'version-1'};});
  assert.deepEqual(await verificarPaquete(root),m);
  await rm(join(root,'objeto.bin'));
  await assert.rejects(verificarPaquete(root));
});
test('corrupción del dump o del manifiesto falla antes de copiar',async t=>{
  const {root}=await fixture(t);
  await writeFile(join(root,'base.dump'),'damp');
  await assert.rejects(verificarPaquete(root),/checksum/);
  await writeFile(join(root,'base.dump'),'dump');
  await writeFile(join(root,'manifiesto.json'),'{}');
  await assert.rejects(verificarPaquete(root),/checksum/);
});
test('symlinks no sirven como artefactos de recuperación',async t=>{
  const {root}=await fixture(t);
  await writeFile(join(root,'otro.dump'),'dump');
  await rm(join(root,'base.dump'));await symlink('otro.dump',join(root,'base.dump'));
  await assert.rejects(verificarPaquete(root),/enlace/);
});
test('rechaza rutas peligrosas, duplicados, versión ausente o nula y base real',()=>{
  for(const change of [m=>{m.dump.path='../base.dump';},m=>{m.attachments.push(m.attachments[0]);},m=>{m.database='innovatech_erp_local';},m=>{m.dump.byte_size=0;},m=>{m.extra='campo';},m=>{m.attachments[0].storage='object';m.attachments[0].object={path:'objeto.bin',byte_size:3,sha256:hash('pdf'),storage_target:'prueba',object_key:'objeto',version_id:''};},m=>{m.attachments[0].storage='object';m.attachments[0].object={path:'objeto.bin',byte_size:3,sha256:hash('pdf'),storage_target:'prueba',object_key:`${id}/${id}`,version_id:'null'};}]){
    const m=manifest();change(m);assert.throws(()=>validarManifiesto(m),/RECUPERACION_INVALIDA/);
  }
});
test('no copia dentro del original ni sobre un directorio existente',async t=>{
  const {root}=await fixture(t);
  await assert.rejects(copiarPaquete(root,root),/separados/);
  await assert.rejects(copiarPaquete(root,join(root,'copia')),/separados/);
});
