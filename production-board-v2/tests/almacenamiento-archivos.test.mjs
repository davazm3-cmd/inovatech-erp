import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {crearAlmacenamientoArchivos,configAlmacenamientoArchivos} from '../apps/api/src/dominio/almacenamiento-archivos.js';

const env={ERP_ARCHIVOS_PROVEEDOR:'s3',ERP_ARCHIVOS_S3_DESTINO:'prueba',ERP_ARCHIVOS_S3_BUCKET:'ejemplo-prueba',ERP_ARCHIVOS_S3_REGION:'region-prueba-1',ERP_ARCHIVOS_S3_CIFRADO:'AES256'};
const content=Buffer.from('%PDF-1.4 archivo sintético\n'),sha256=createHash('sha256').update(content).digest('hex');
const locator={laboratory_id:'lab',storage_target:'prueba',object_key:'lab/id',version_id:'version-prueba',byte_size:String(content.length),sha256};
test('bytea sigue por omisión; S3 requiere todos los parámetros y cifra explícita',async()=>{
 assert.deepEqual(configAlmacenamientoArchivos({}),{provider:'bytea'});
 assert.equal(await crearAlmacenamientoArchivos({provider:'bytea'}),null);
 for(const key of ['ERP_ARCHIVOS_S3_DESTINO','ERP_ARCHIVOS_S3_BUCKET','ERP_ARCHIVOS_S3_REGION','ERP_ARCHIVOS_S3_CIFRADO'])assert.throws(()=>configAlmacenamientoArchivos({...env,[key]:''}),/incompleta/);
 assert.throws(()=>configAlmacenamientoArchivos({...env,ERP_ARCHIVOS_PROVEEDOR:'fs'}),/PROVEEDOR/);
 assert.throws(()=>configAlmacenamientoArchivos({...env,ERP_ARCHIVOS_S3_CIFRADO:'aws:kms'}),/KMS/);
 assert.equal(configAlmacenamientoArchivos({...env,ERP_ARCHIVOS_PROVEEDOR:'bytea'}).target,'prueba','rollback bytea conserva lector externo configurado');
});
test('SDK recibe creación inmutable/checksum y claves opacas distintas sin ACL pública',async()=>{
 const sent=[];const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async command=>{sent.push(command.input);return {VersionId:'v1'};}}});
 const a=await adapter.put({laboratoryId:'laboratorio-sintetico',content,sha256}),b=await adapter.put({laboratoryId:'laboratorio-sintetico',content,sha256});
 assert.notEqual(a.object_key,b.object_key);assert.equal(a.sha256,sha256);
 for(const s of sent){assert.equal(s.IfNoneMatch,'*');assert.equal(s.ACL,undefined);assert.equal(s.ChecksumSHA256,Buffer.from(sha256,'hex').toString('base64'));assert.equal(s.ServerSideEncryption,'AES256');assert.equal(s.ContentLength,content.length);}
});
test('almacenamiento sin versión o error remoto falla explícitamente sin borrar objetos',async()=>{
 for(const [response,code] of [[{},'ALMACENAMIENTO_NO_DISPONIBLE'],[{VersionId:'null'},'ALMACENAMIENTO_NO_DISPONIBLE'],[{VersionId:'v1',ChecksumSHA256:'incorrecto'},'INTEGRIDAD_ARCHIVO']]){
  const calls=[];const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async c=>{calls.push(c.constructor.name);return response;}}});
  await assert.rejects(adapter.put({laboratoryId:'lab',content,sha256}),e=>e.code===code);assert.deepEqual(calls,['PutObjectCommand']);
 }
 const calls=[];const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async c=>{calls.push(c.constructor.name);throw Error('Fallo de transporte');}}});
 await assert.rejects(adapter.put({laboratoryId:'lab',content,sha256}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');assert.deepEqual(calls,['PutObjectCommand']);
});
test('descarga versión exacta y verifica contenido antes de devolverlo',async()=>{
 let input;const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async c=>{input=c.input;return {VersionId:locator.version_id,ContentLength:content.length,Body:Readable.from([content])};}}});
 assert.deepEqual(await adapter.get(locator),content);assert.equal(input.VersionId,locator.version_id);assert.equal(input.ChecksumMode,'ENABLED');
 await assert.rejects(adapter.get({...locator,storage_target:'otro'}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
 await assert.rejects(adapter.get({...locator,laboratory_id:'otro-laboratorio'}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
});
test('hash/tamaño/versión incorrectos y objeto ausente no entregan bytes ni fallback',async()=>{
 for(const response of [{VersionId:'otra',ContentLength:content.length},{VersionId:locator.version_id,ContentLength:content.length+1},
  {VersionId:locator.version_id,ContentLength:content.length,Body:Readable.from([Buffer.alloc(content.length)])}]){
  const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async()=>response}});
  await assert.rejects(adapter.get(locator),e=>e.code==='INTEGRIDAD_ARCHIVO');
 }
 const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async()=>{throw Error('NoSuchKey');}}});
 await assert.rejects(adapter.get(locator),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
});
test('stream con longitud falsa se destruye antes de acumular más que el tamaño declarado',async()=>{
 const body=Readable.from([content,Buffer.from('extra')]);
 const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async()=>({VersionId:locator.version_id,ContentLength:content.length,Body:body})}});
 await assert.rejects(adapter.get(locator),e=>e.code==='INTEGRIDAD_ARCHIVO');assert.equal(body.destroyed,true);
});
test('cancelación llega al SDK y al stream sin borrar contenido confirmado',async()=>{
 const controller=new AbortController();let received;
 const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async(c,options)=>{received=options.abortSignal;options.abortSignal.throwIfAborted();return {};}}});
 controller.abort();await assert.rejects(adapter.put({laboratoryId:'lab',content,sha256,signal:controller.signal}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');assert.equal(received.aborted,true);
 const body=Readable.from((async function*(){yield content.subarray(0,1);controller.abort();yield content.subarray(1);})());
 const second=new AbortController();
 const reader=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(env),{client:{send:async()=>{second.abort();return {VersionId:locator.version_id,ContentLength:content.length,Body:body};}}});
 await assert.rejects(reader.get(locator,{signal:second.signal}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
 assert.equal(body.destroyed,true);
});

// Proveedor «disco» (decisión de David, 2026-10-22): carpeta del servidor, misma interfaz que S3.
const LAB='11111111-1111-4111-8111-111111111111',OTRO='22222222-2222-4222-8222-222222222222';
const envDisco=dir=>({ERP_ARCHIVOS_PROVEEDOR:'disco',ERP_ARCHIVOS_DISCO_DESTINO:'disco-prueba',ERP_ARCHIVOS_DISCO_DIR:dir});
const conCarpeta=async fn=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'erp-disco-prueba-'));
 try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
};
test('disco: configuración exige ruta absoluta y destino, y no se mezcla con S3',()=>{
 const ok=envDisco('/tmp/erp-archivos');
 assert.equal(configAlmacenamientoArchivos(ok).dir,'/tmp/erp-archivos');
 for(const key of ['ERP_ARCHIVOS_DISCO_DIR','ERP_ARCHIVOS_DISCO_DESTINO'])assert.throws(()=>configAlmacenamientoArchivos({...ok,[key]:''}),/incompleta/);
 assert.throws(()=>configAlmacenamientoArchivos({...ok,ERP_ARCHIVOS_DISCO_DIR:'relativa/carpeta'}),/absoluta/);
 assert.throws(()=>configAlmacenamientoArchivos({...ok,ERP_ARCHIVOS_DISCO_DIR:'/tmp/../etc'}),/absoluta/);
 assert.throws(()=>configAlmacenamientoArchivos({...ok,ERP_ARCHIVOS_DISCO_DESTINO:'Con Espacios'}),/Destino/);
 assert.throws(()=>configAlmacenamientoArchivos({...ok,...env}),/solo almacenamiento|un solo/);
});
test('disco: put y get conservan el contenido, no sobrescriben y se rechaza una carpeta inexistente',async()=>{
 await assert.rejects(crearAlmacenamientoArchivos(configAlmacenamientoArchivos(envDisco('/tmp/erp-no-existe-'+process.pid))),/ERP_ARCHIVOS_DISCO_DIR/);
 await conCarpeta(async dir=>{
  const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(envDisco(dir)));
  const [a,b]=await Promise.all([adapter.put({laboratoryId:LAB,content,sha256}),adapter.put({laboratoryId:LAB,content,sha256})]);
  assert.notEqual(a.object_key,b.object_key);assert.ok(a.object_key.startsWith(`${LAB}/`));assert.equal(a.storage_target,'disco-prueba');assert.ok(a.version_id);
  assert.deepEqual(await adapter.get({...a,laboratory_id:LAB}),content);
  assert.deepEqual(await adapter.get({...b,laboratory_id:LAB}),content);
  await assert.rejects(adapter.put({laboratoryId:LAB,content,sha256:'0'.repeat(64)}),e=>e.code==='INTEGRIDAD_ARCHIVO');
  const {readdir}=await import('node:fs/promises');assert.equal((await readdir(`${dir}/${LAB}`)).filter(n=>n.startsWith('.tmp-')).length,0,'sin temporales residuales');
 });
});
test('disco: contenido alterado, ausente, tamaño distinto o clave ajena no entregan bytes',async()=>{
 await conCarpeta(async dir=>{
  const {writeFile,rm,symlink}=await import('node:fs/promises');
  const adapter=await crearAlmacenamientoArchivos(configAlmacenamientoArchivos(envDisco(dir)));
  const o={...await adapter.put({laboratoryId:LAB,content,sha256}),laboratory_id:LAB},file=`${dir}/${o.object_key}`;
  await writeFile(file,Buffer.alloc(content.length));
  await assert.rejects(adapter.get(o),e=>e.code==='INTEGRIDAD_ARCHIVO');
  await writeFile(file,Buffer.concat([content,Buffer.from('x')]));
  await assert.rejects(adapter.get(o),e=>e.code==='INTEGRIDAD_ARCHIVO');
  await rm(file);
  await assert.rejects(adapter.get(o),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
  await assert.rejects(adapter.get({...o,object_key:`${LAB}/../../etc/passwd`}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
  await assert.rejects(adapter.get({...o,laboratory_id:OTRO}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
  await assert.rejects(adapter.get({...o,storage_target:'otro'}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
  await assert.rejects(adapter.get({...o,version_id:null}),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
  await symlink('/etc/hosts',file);
  await assert.rejects(adapter.get(o),e=>e.code==='ALMACENAMIENTO_NO_DISPONIBLE');
 });
});
