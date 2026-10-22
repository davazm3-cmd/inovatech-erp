// Proveedor filesystem exclusivamente para pruebas marcadas. Nunca se configura en producción.
import {createHash,randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir,lstat,open} from 'node:fs/promises';
import {resolve} from 'node:path';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const MAX=73400320;
const fail=message=>{throw new Error(`ARCHIVO_PRUEBA_INVALIDO: ${message}`);};
const hash=content=>createHash('sha256').update(content).digest('hex');
export async function crearAlmacenamientoPrueba({config,root,target='prueba_recuperacion'}) {
  if(config?.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db?.database)) fail('requiere base de prueba');
  if(!/^[a-z][a-z0-9_-]{0,59}$/.test(target)) fail('destino');
  const directory=resolve(root);
  try {await mkdir(directory,{mode:0o700});} catch(e) {if(e.code!=='EEXIST')throw e;}
  const stat=await lstat(directory);
  if(!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode&0o077)!==0) fail('directorio privado');
  function validate(locator) {
    if(!UUID.test(locator.laboratory_id) || locator.storage_target!==target || !HASH.test(locator.version_id)
      || !HASH.test(locator.sha256) || locator.version_id!==locator.sha256
      || !/^[1-9][0-9]*$/.test(String(locator.byte_size)) || Number(locator.byte_size)>MAX) fail('localizador');
    const parts=locator.object_key?.split('/');
    if(parts?.length!==2 || parts[0]!==locator.laboratory_id || !UUID.test(parts[1])) fail('clave/laboratorio');
    return [...parts,`${locator.version_id}.bin`];
  }
  async function file(locator,create=false) {
    const parts=validate(locator);let current=directory;
    for(const part of parts.slice(0,-1)) {
      current=resolve(current,part);
      if(create) {try {await mkdir(current,{mode:0o700});} catch(e) {if(e.code!=='EEXIST')throw e;}}
      const st=await lstat(current);
      if(!st.isDirectory() || st.isSymbolicLink()) fail('enlace/directorio');
    }
    return resolve(current,parts.at(-1));
  }
  async function get(locator,{signal}={}) {
    signal?.throwIfAborted();
    const handle=await open(await file(locator),constants.O_RDONLY|constants.O_NOFOLLOW);
    try {
      const st=await handle.stat();
      if(!st.isFile() || String(st.size)!==String(locator.byte_size)) fail('tamaño');
      const bytes=await handle.readFile();signal?.throwIfAborted();
      if(String(bytes.length)!==String(locator.byte_size) || hash(bytes)!==locator.sha256) fail('checksum');
      return bytes;
    } finally {await handle.close();}
  }
  async function restaurar(locator,content,{signal}={}) {
    signal?.throwIfAborted();validate(locator);
    if(!Buffer.isBuffer(content) || content.length>MAX || String(content.length)!==String(locator.byte_size) || hash(content)!==locator.sha256) fail('contenido');
    const name=await file(locator,true);let handle;
    try {handle=await open(name,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);}
    catch(e) {if(e.code!=='EEXIST')throw e;return get(locator,{signal});}
    try {await handle.writeFile(content);await handle.sync();signal?.throwIfAborted();}
    finally {await handle.close();}
    return get(locator,{signal});
  }
  return {
    async put({laboratoryId,content,sha256,signal}) {
      const locator={laboratory_id:laboratoryId,storage_target:target,object_key:`${laboratoryId}/${randomUUID()}`,version_id:sha256,byte_size:String(content.length),sha256};
      await restaurar(locator,content,{signal});
      const {laboratory_id,...result}=locator;return result;
    },get,restaurar,close(){},root:directory,target,
  };
}
