import {createHash,randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';

// Solo configuración del servidor; no se admiten endpoints/credenciales del navegador.
export function configAlmacenamientoArchivos(env=process.env){
 const provider=env.ERP_ARCHIVOS_PROVEEDOR||'bytea';
 if(!['bytea','s3'].includes(provider))throw Error('ERP_ARCHIVOS_PROVEEDOR inválido');
 const names=['ERP_ARCHIVOS_S3_DESTINO','ERP_ARCHIVOS_S3_BUCKET','ERP_ARCHIVOS_S3_REGION','ERP_ARCHIVOS_S3_CIFRADO'];
 const configured=names.some(k=>env[k]);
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

export async function crearAlmacenamientoArchivos(settings,{client=null,commands=null}={}){
 if(!settings?.target)return null;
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
    // Verificar antes de enviar bytes: mantiene el límite existente de 60 MiB.
    // No entregar una descarga parcialmente corrupta ni confiar en ETag como SHA.
    if(Number(locator.byte_size)>62914560||!r.Body?.[Symbol.asyncIterator]){r.Body?.destroy?.();throw corrupt();}
    const chunks=[];let size=0;
    const abort=()=>r.Body.destroy?.(new Error('Lectura cancelada'));
    abortSignal.addEventListener('abort',abort,{once:true});
    try{
     abortSignal.throwIfAborted();
     for await(const value of r.Body){abortSignal.throwIfAborted();const chunk=Buffer.isBuffer(value)?value:Buffer.from(value);
      size+=chunk.length;if(size>Number(locator.byte_size)||size>62914560){r.Body.destroy?.();throw corrupt();}chunks.push(chunk);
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
