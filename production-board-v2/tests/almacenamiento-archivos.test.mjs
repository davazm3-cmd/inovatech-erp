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
