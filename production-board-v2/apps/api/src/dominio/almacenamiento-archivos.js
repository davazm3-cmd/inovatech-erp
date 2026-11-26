import {createHash,randomUUID} from 'node:crypto';
import {constants as fsc} from 'node:fs';
import {access,link,lstat,mkdir,open,stat,unlink} from 'node:fs/promises';
import path from 'node:path';
import {ApiError} from '../security.js';

// Tope técnico de un archivo: 70 MiB (decisión de David, 2026-10-22; antes 60 MiB). Lo comparten el límite del cuerpo de la
// subida, el esquema de `archivos.politica`, las restricciones de base (214) y los proveedores externos.
export const MAX_ARCHIVO_BYTES=73400320;
const DESTINO_RE=/^[a-z][a-z0-9_-]{0,59}$/;
const UUID_RE=/^[0-9a-f-]{36}$/;
const CLAVE_DISCO_RE=/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/;

// Solo configuración del servidor; no se admiten endpoints/credenciales del navegador.
// Hoja de ruta, fila 21: en producción el destino se declara; «bytea» ya no se elige por omitir la variable.
export function configAlmacenamientoArchivos(env=process.env,{produccion=false}={}){
 if(produccion&&!env.ERP_ARCHIVOS_PROVEEDOR)throw Error('Falta la variable ERP_ARCHIVOS_PROVEEDOR (APP_ENV=produccion no tiene valores por omisión): s3, disco o bytea.');
 const provider=env.ERP_ARCHIVOS_PROVEEDOR||'bytea';
 if(!['bytea','s3','disco'].includes(provider))throw Error('ERP_ARCHIVOS_PROVEEDOR inválido');
 const names=['ERP_ARCHIVOS_S3_DESTINO','ERP_ARCHIVOS_S3_BUCKET','ERP_ARCHIVOS_S3_REGION','ERP_ARCHIVOS_S3_CIFRADO'];
 const configured=names.some(k=>env[k]);
 // Proveedor «disco»: carpeta del servidor (en Railway, un volumen). Sin valores de fábrica: ruta absoluta y destino lógico.
 const discoNames=['ERP_ARCHIVOS_DISCO_DIR','ERP_ARCHIVOS_DISCO_DESTINO'];
 const discoConfigured=discoNames.some(k=>env[k]);
 if(provider==='disco'||discoConfigured){
  if(configured||provider==='s3')throw Error('Elige un solo almacenamiento externo de archivos: disco o S3');
  if(discoNames.some(k=>!env[k]))throw Error('Configuración de disco de archivos incompleta');
  const dir=env[discoNames[0]];
  if(!path.isAbsolute(dir)||dir.includes('\0')||dir.split('/').includes('..')||path.resolve(dir)!==path.normalize(dir).replace(/(.)\/$/,'$1'))throw Error('Directorio de archivos inválido: debe ser una ruta absoluta normalizada');
  if(!DESTINO_RE.test(env[discoNames[1]]))throw Error('Destino de disco inválido');
  return Object.freeze({provider,target:env[discoNames[1]],dir});
 }
 if(provider==='s3'||configured){
  if(names.some(k=>!env[k]))throw Error('Configuración S3 de archivos incompleta');
  if(!/^[a-z][a-z0-9_-]{0,59}$/.test(env[names[0]]))throw Error('Destino S3 inválido');
  if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(env[names[1]]))throw Error('Bucket S3 inválido');
  if(!/^[a-z0-9-]+$/.test(env[names[2]]))throw Error('Región S3 inválida');
  if(!['AES256','aws:kms'].includes(env[names[3]])||env[names[3]]==='aws:kms'&&!env.ERP_ARCHIVOS_S3_KMS_KEY)throw Error('Cifrado S3 inválido o clave KMS ausente');
  return Object.freeze({provider,target:env[names[0]],bucket:env[names[1]],region:env[names[2]],encryption:env[names[3]],kmsKey:env.ERP_ARCHIVOS_S3_KMS_KEY||undefined});
 }
 return Object.freeze({provider});
}
const unavailable=()=>new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE','El contenido externo no está disponible.');
const corrupt=()=>new ApiError(503,'INTEGRIDAD_ARCHIVO','No se pudo verificar el contenido del archivo.');

async function crearAdaptadorDisco(settings){
 // Falla al arrancar, con un mensaje claro, si la carpeta no existe o no admite escritura.
 try{
  const st=await stat(settings.dir);
  if(!st.isDirectory())throw Error('no es un directorio');
  await access(settings.dir,fsc.R_OK|fsc.W_OK|fsc.X_OK);
 }catch(e){throw Error(`ERP_ARCHIVOS_DISCO_DIR no es un directorio existente con lectura y escritura: ${e.message}`);}
 const dirDe=laboratoryId=>path.join(settings.dir,laboratoryId);
 const fsyncDir=async d=>{const h=await open(d,'r');try{await h.sync();}finally{await h.close();}};
 return {
  async put({laboratoryId,content,sha256,signal}){
   if(!UUID_RE.test(laboratoryId)||!Buffer.isBuffer(content)||!content.length||content.length>MAX_ARCHIVO_BYTES)throw unavailable();
   if(createHash('sha256').update(content).digest('hex')!==sha256)throw corrupt();
   const key=`${laboratoryId}/${randomUUID()}`,labDir=dirDe(laboratoryId),final=path.join(settings.dir,key),tmp=path.join(labDir,`.tmp-${randomUUID()}`);
   let handle=null,tmpCreado=false;
   try{
    signal?.throwIfAborted();
    await mkdir(labDir,{recursive:true,mode:0o700});
    handle=await open(tmp,'wx',0o600);tmpCreado=true;
    await handle.writeFile(content,signal?{signal}:undefined);
    await handle.sync();await handle.close();handle=null;
    signal?.throwIfAborted();
    // link falla si el nombre final existe: nunca se sobrescribe un archivo guardado.
    await link(tmp,final);
    await unlink(tmp);tmpCreado=false;
    await fsyncDir(labDir);
    return {storage_target:settings.target,object_key:key,version_id:randomUUID(),byte_size:String(content.length),sha256};
   }catch(e){
    // Solo se retira el temporal propio de esta escritura; nunca un archivo ya guardado.
    if(handle)await handle.close().catch(()=>{});
    if(tmpCreado)await unlink(tmp).catch(()=>{});
    if(e instanceof ApiError)throw e;throw unavailable();
   }
  },
  async get(locator,{signal}={}){
   if(locator.storage_target!==settings.target||!locator.version_id||!locator.laboratory_id||!UUID_RE.test(locator.laboratory_id)||
    typeof locator.object_key!=='string'||!CLAVE_DISCO_RE.test(locator.object_key)||!locator.object_key.startsWith(`${locator.laboratory_id}/`))throw unavailable();
   const size=Number(locator.byte_size);
   if(!Number.isSafeInteger(size)||size<1||size>MAX_ARCHIVO_BYTES)throw corrupt();
   let handle=null;
   try{
    signal?.throwIfAborted();
    const file=path.join(settings.dir,locator.object_key);
    if((await lstat(file)).isSymbolicLink())throw unavailable();
    handle=await open(file,fsc.O_RDONLY|(fsc.O_NOFOLLOW??0));
    const st=await handle.stat();
    if(!st.isFile()||st.size!==size)throw corrupt();
    const bytes=await handle.readFile(signal?{signal}:undefined);
    if(bytes.length!==size||createHash('sha256').update(bytes).digest('hex')!==locator.sha256)throw corrupt();
    return bytes;
   }catch(e){if(e instanceof ApiError)throw e;throw unavailable();}finally{await handle?.close().catch(()=>{});}
  },
  close(){},
 };
}

export async function crearAlmacenamientoArchivos(settings,{client=null,commands=null}={}){
 if(!settings?.target)return null;
 if(settings.dir)return crearAdaptadorDisco(settings);
 const sdk=commands??await import('@aws-sdk/client-s3');
 const s3=client??new sdk.S3Client({region:settings.region,maxAttempts:2});
 return {
  async put({laboratoryId,content,sha256,signal}){
   const key=`${laboratoryId}/${randomUUID()}`;
   try{
    const checksum=Buffer.from(sha256,'hex').toString('base64');
    const result=await s3.send(new sdk.PutObjectCommand({Bucket:settings.bucket,Key:key,Body:content,
     ContentLength:content.length,ChecksumSHA256:checksum,IfNoneMatch:'*',
     ServerSideEncryption:settings.encryption,...(settings.kmsKey?{SSEKMSKeyId:settings.kmsKey}:{})}),{abortSignal:AbortSignal.any([AbortSignal.timeout(90000),...(signal?[signal]:[])])});
    if(!result.VersionId||result.VersionId==='null')throw unavailable();
    if(result.ChecksumSHA256!==undefined&&result.ChecksumSHA256!==checksum)throw corrupt();
    return {storage_target:settings.target,object_key:key,version_id:result.VersionId,byte_size:String(content.length),sha256};
   }catch(e){if(e instanceof ApiError)throw e;throw unavailable();}
  },
  async get(locator,{signal}={}){
   if(locator.storage_target!==settings.target||!locator.version_id||!locator.object_key||!locator.laboratory_id||!locator.object_key.startsWith(`${locator.laboratory_id}/`))throw unavailable();
   let body;
   try{
    const abortSignal=AbortSignal.any([AbortSignal.timeout(30000),...(signal?[signal]:[])]);
    const r=await s3.send(new sdk.GetObjectCommand({Bucket:settings.bucket,Key:locator.object_key,VersionId:locator.version_id,ChecksumMode:'ENABLED'}),{abortSignal});
    body=r.Body;
    if(r.VersionId!==locator.version_id||String(r.ContentLength)!==String(locator.byte_size))throw corrupt();
    // Verificar antes de enviar bytes: mantiene el límite de 70 MiB.
    // No entregar una descarga parcialmente corrupta ni confiar en ETag como SHA.
    if(Number(locator.byte_size)>MAX_ARCHIVO_BYTES||!r.Body?.[Symbol.asyncIterator]){r.Body?.destroy?.();throw corrupt();}
    const chunks=[];let size=0;
    const abort=()=>r.Body.destroy?.(new Error('Lectura cancelada'));
    abortSignal.addEventListener('abort',abort,{once:true});
    try{
     abortSignal.throwIfAborted();
     for await(const value of r.Body){abortSignal.throwIfAborted();const chunk=Buffer.isBuffer(value)?value:Buffer.from(value);
      size+=chunk.length;if(size>Number(locator.byte_size)||size>MAX_ARCHIVO_BYTES){r.Body.destroy?.();throw corrupt();}chunks.push(chunk);
     }
    }finally{abortSignal.removeEventListener('abort',abort);}
    const bytes=Buffer.concat(chunks,size);
    if(String(bytes.length)!==String(locator.byte_size)||createHash('sha256').update(bytes).digest('hex')!==locator.sha256)throw corrupt();
    return bytes;
   }catch(e){if(e instanceof ApiError)throw e;throw unavailable();}finally{body?.destroy?.();}
  },
  close(){s3.destroy?.();},
 };
}
