// Complemento local de recuperación. No activa almacenamiento externo en el ERP.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile, lstat, mkdir, open, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, resolve, sep} from 'node:path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join() === [...keys].sort().join();
const check = (ok, text) => {if (!ok) throw new Error(`RECUPERACION_INVALIDA: ${text}`);};
export function validarManifiesto(m) {
  check(exact(m, ['format','created_at','code_commit','database','snapshot','migrations','dump','attachments','sources']), 'campos de manifiesto');
  check(m.format === 'inovatech-recuperacion-local-v1', 'formato');
  check(typeof m.created_at === 'string' && !Number.isNaN(Date.parse(m.created_at)), 'fecha');
  check(/^[0-9a-f]{40}$/.test(m.code_commit), 'commit');
  check(/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(m.database), 'solo base de prueba');
  check(typeof m.snapshot === 'string' && m.snapshot.length > 0, 'instantánea');
  check(exact(m.sources,['laboratory_id','counts']) && UUID.test(m.sources.laboratory_id), 'laboratorio de fuentes');
  check(exact(m.sources.counts,['orders','works','production_units','business_events','audit_entries'])
    && Object.values(m.sources.counts).every(n=>typeof n==='string' && /^(0|[1-9][0-9]{0,19})$/.test(n)), 'conteos de fuentes');
  check(Array.isArray(m.migrations) && m.migrations.length > 0 && m.migrations.every(x => exact(x,['name','sha256']) && /^\d{3}_[a-z0-9_]+\.sql$/.test(x.name) && HASH.test(x.sha256)), 'migraciones');
  check(new Set(m.migrations.map(x => x.name)).size === m.migrations.length, 'migraciones duplicadas');
  validarArtefacto(m.dump);
  check(Array.isArray(m.attachments), 'adjuntos');
  const ids = new Set(), paths = new Set([m.dump.path]);
  for (const a of m.attachments) {
    check(exact(a,['laboratory_id','id','byte_size','sha256','storage','object']), 'campos de adjunto');
    check(UUID.test(a.laboratory_id) && UUID.test(a.id), 'identidad de adjunto');
    check(a.laboratory_id===m.sources.laboratory_id, 'adjunto de otro laboratorio');
    check(Number.isSafeInteger(a.byte_size) && a.byte_size > 0 && a.byte_size<=73400320 && HASH.test(a.sha256), 'integridad de adjunto');
    const key = `${a.laboratory_id}/${a.id}`;
    check(!ids.has(key), 'adjunto duplicado'); ids.add(key);
    check(a.storage === 'bytea' || a.storage === 'object', 'proveedor');
    if (a.storage === 'bytea') check(a.object === null, 'bytea sin objeto');
    else {
      check(exact(a.object,['path','byte_size','sha256','storage_target','object_key','version_id']), 'campos de objeto');
      validarArtefacto({path:a.object.path,byte_size:a.object.byte_size,sha256:a.object.sha256});
      check(typeof a.object.version_id === 'string' && a.object.version_id.length > 0 && a.object.version_id.length <= 1024 && a.object.version_id !== 'null', 'versión');
      check(typeof a.object.storage_target === 'string' && /^[a-z][a-z0-9_-]{0,59}$/.test(a.object.storage_target), 'destino lógico');
      check(typeof a.object.object_key === 'string' && a.object.object_key.length > 0 && a.object.object_key.length <= 1024, 'clave de objeto');
      check(a.object.object_key.startsWith(`${a.laboratory_id}/`), 'clave de otro laboratorio');
      check(a.object.byte_size === a.byte_size && a.object.sha256 === a.sha256, 'objeto y referencia distintos');
      check(!paths.has(a.object.path), 'ruta de artefacto duplicada'); paths.add(a.object.path);
    }
  }
  return m;
}
function validarArtefacto(x) {
  check(exact(x,['path','byte_size','sha256']), 'campos de artefacto');
  check(typeof x.path === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(x.path) && !x.path.split('/').some(s => !s || s === '.' || s === '..'), 'ruta relativa');
  check(Number.isSafeInteger(x.byte_size) && x.byte_size > 0 && HASH.test(x.sha256), 'integridad de artefacto');
}
// Rechaza enlaces en todos los componentes: nunca sale del paquete por un symlink.
export async function archivoSeguro(root, relative) {
  let p = resolve(root);
  check((await lstat(p)).isDirectory() && !(await lstat(p)).isSymbolicLink(), 'directorio privado');
  for (const component of relative.split('/')) {
    check(component && component !== '.' && component !== '..', 'ruta');
    p = resolve(p, component);
    check(p.startsWith(resolve(root) + sep), 'ruta fuera del paquete');
    check(!(await lstat(p)).isSymbolicLink(), 'enlace no admitido');
  }
  check((await lstat(p)).isFile(), 'archivo regular');
  return p;
}
export async function huellaArchivo(file) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    check((await handle.stat()).isFile(), 'archivo regular');
    let size = 0; const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({autoClose:false})) {size += chunk.length; hash.update(chunk);}
    return {byte_size:size, sha256:hash.digest('hex')};
  } finally {await handle.close();}
}
export async function verificarPaquete(root) {
  const manifestPath = await archivoSeguro(root,'manifiesto.json');
  check((await lstat(manifestPath)).size <= 64 * 1024 * 1024, 'manifiesto demasiado grande');
  const raw = await readFile(manifestPath);
  const checksum = (await readFile(await archivoSeguro(root,'manifiesto.sha256'),'utf8')).trim();
  check(HASH.test(checksum) && createHash('sha256').update(raw).digest('hex') === checksum, 'checksum del manifiesto');
  const manifest = validarManifiesto(JSON.parse(raw));
  for (const entry of [manifest.dump, ...manifest.attachments.filter(x => x.storage === 'object').map(x => x.object)]) {
    const measured = await huellaArchivo(await archivoSeguro(root,entry.path));
    check(measured.byte_size === entry.byte_size && measured.sha256 === entry.sha256, `checksum/tamaño ${entry.path}`);
  }
  return manifest;
}
export async function escribirManifiesto(root, manifest) {
  validarManifiesto(manifest);
  const raw = Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  await writeFile(resolve(root,'manifiesto.json'),raw,{flag:'wx',mode:0o600});
  await writeFile(resolve(root,'manifiesto.sha256'),createHash('sha256').update(raw).digest('hex')+'\n',{flag:'wx',mode:0o600});
}
// Copia local en otro directorio; no acredita independencia de cuenta/región/disco.
export async function copiarPaquete(source, target) {
  const manifest = await verificarPaquete(source);
  const dest = resolve(target), src = resolve(source);
  check(dest !== src && !dest.startsWith(src+sep) && !src.startsWith(dest+sep), 'directorios de copia separados');
  const partial = `${dest}.parcial`;
  await mkdir(partial,{mode:0o700});
  try {
    for (const path of ['manifiesto.json','manifiesto.sha256',manifest.dump.path,...manifest.attachments.filter(x => x.storage === 'object').map(x => x.object.path)]) {
      const out = resolve(partial,path);
      await mkdir(dirname(out),{recursive:true,mode:0o700});
      await copyFile(await archivoSeguro(source,path),out,constants.COPYFILE_EXCL);
      const fh = await open(out,'r'); try {await fh.chmod(0o600);} finally {await fh.close();}
    }
    await verificarPaquete(partial);
    // mkdir exclusivo impide reemplazar un paquete existente, incluso vacío.
    await mkdir(dest,{mode:0o700});
    try {await rename(partial,resolve(dest,'paquete'));} catch(e) {await rm(dest,{recursive:true}); throw e;}
    return resolve(dest,'paquete');
  } catch(e) {await rm(partial,{recursive:true,force:true}); throw e;}
}
