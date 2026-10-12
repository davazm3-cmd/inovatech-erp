import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {crearAlmacenamientoPrueba} from '../dev/erp/archivos/almacenamiento-prueba.mjs';
const laboratory_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const config={environment:'desarrollo',db:{database:'innovatech_erp_local_test_objetos'}};
const content=Buffer.from('%PDF-1.7 synthetic'),sha256=createHash('sha256').update(content).digest('hex');
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'inovatech-fs-'));t.after(()=>rm(root,{recursive:true,force:true}));return {root,storage:await crearAlmacenamientoPrueba({config,root})};}
test('FS de prueba guarda y recupera versión exacta y la preserva en otra raíz',async t=>{
  const {storage}=await fixture(t),other=await fixture(t);
  const row=await storage.put({laboratoryId:laboratory_id,content,sha256});
  const locator={...row,laboratory_id};
  assert.equal(row.version_id,sha256);assert.ok(row.object_key.startsWith(laboratory_id+'/'));
  assert.deepEqual(await storage.get(locator),content);
  await other.storage.restaurar(locator,content);
  assert.deepEqual(await other.storage.get(locator),content);
  await other.storage.restaurar(locator,content);
});
test('FS no acepta base real, otro laboratorio, otra versión, checksum o contenido',async t=>{
  const {storage}=await fixture(t);
  await assert.rejects(crearAlmacenamientoPrueba({config:{...config,db:{database:'innovatech_erp_local'}},root:'/tmp/no-creado'}),/base de prueba/);
  const locator={...await storage.put({laboratoryId:laboratory_id,content,sha256}),laboratory_id};
  await assert.rejects(storage.get({...locator,laboratory_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}),/clave/);
  await assert.rejects(storage.get({...locator,version_id:'0'.repeat(64)}),/localizador/);
  await assert.rejects(storage.restaurar(locator,Buffer.from('corrupt')),/contenido/);
});
test('FS rechaza corrupción, archivo ausente, enlaces y cancelación',async t=>{
  const {root,storage}=await fixture(t);
  const locator={...await storage.put({laboratoryId:laboratory_id,content,sha256}),laboratory_id};
  const file=join(root,locator.object_key,locator.version_id+'.bin');
  await writeFile(file,Buffer.alloc(content.length));await assert.rejects(storage.get(locator),/checksum/);
  await rm(file);await assert.rejects(storage.get(locator),/ENOENT/);
  const external=join(root,'external.bin');await writeFile(external,content);await symlink(external,file);
  await assert.rejects(storage.get(locator));
  await assert.rejects(storage.get(locator,{signal:AbortSignal.abort()}),/abort/i);
});
