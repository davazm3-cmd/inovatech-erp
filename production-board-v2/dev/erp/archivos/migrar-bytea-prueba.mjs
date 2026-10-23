// Copia verificada sólo del arnés hacia FS privado de prueba; no migra a nube ni borra bytea.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {entornoRecuperacion} from './base-prueba.mjs';
import {crearAlmacenamientoPrueba} from './almacenamiento-prueba.mjs';

export async function migrarByteaPrueba({client,config,storage,max=null}) {
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) throw new Error('Migración sólo de prueba');
  if(max!==null && (!Number.isSafeInteger(max) || max<1)) throw new Error('Máximo inválido');
  const labs=(await client.query('SELECT id FROM laboratory_context')).rows;
  if(labs.length!==1) throw new Error('Se exige un laboratorio');
  const lab=labs[0].id;let cursor=null,copied=0,existing=0,processed=0;
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    for(;;) {
      const rows=(await client.query(`SELECT a.id,a.byte_size,a.sha256,
        x.storage_target,x.object_key,x.version_id,x.byte_size::text AS object_size,x.sha256 AS object_hash
        FROM attachments a LEFT JOIN attachment_objects x ON (x.laboratory_id,x.attachment_id)=(a.laboratory_id,a.id)
        WHERE a.laboratory_id=$1 AND ($2::uuid IS NULL OR a.id>$2) ORDER BY a.id LIMIT 50`,[lab,cursor])).rows;
      if(!rows.length)break;
      for(const row of rows) {
        if(max!==null && processed>=max)break;
        const locator=row.object_key?{laboratory_id:lab,storage_target:row.storage_target,object_key:row.object_key,version_id:row.version_id,byte_size:row.object_size,sha256:row.object_hash}:null;
        if(locator) {
          if(locator.byte_size!==String(row.byte_size) || locator.sha256!==row.sha256)throw new Error('Localizador histórico inconsistente');
          await storage.get(locator);existing++;
        } else {
          // Una sola carga binaria, como máximo 70 MiB; no 50 cuerpos juntos.
          const content=(await client.query('SELECT content FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[lab,row.id])).rows[0]?.content;
          if(!Buffer.isBuffer(content) || content.length!==row.byte_size || createHash('sha256').update(content).digest('hex')!==row.sha256)throw new Error('Bytea histórico inconsistente');
          const out=await storage.put({laboratoryId:lab,content,sha256:row.sha256});
          if(String(out.byte_size)!==String(row.byte_size) || out.sha256!==row.sha256)throw new Error('Descriptor de copia inconsistente');
          const verified=await storage.get({...out,laboratory_id:lab});
          if(verified.length!==row.byte_size || createHash('sha256').update(verified).digest('hex')!==row.sha256)throw new Error('Copia no verificada');
          await client.query(`INSERT INTO attachment_objects(laboratory_id,attachment_id,storage_target,object_key,version_id,byte_size,sha256)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,[lab,row.id,out.storage_target,out.object_key,out.version_id,out.byte_size,out.sha256]);
          copied++;
        }
        processed++;cursor=row.id;
      }
      if(max!==null && processed>=max)break;
    }
    const remaining=Number((await client.query(`SELECT count(*) FROM attachments a WHERE a.laboratory_id=$1 AND NOT EXISTS
      (SELECT 1 FROM attachment_objects x WHERE x.laboratory_id=a.laboratory_id AND x.attachment_id=a.id)`,[lab])).rows[0].count);
    await client.query('COMMIT');
    return {copied,existing,processed,remaining,complete:remaining===0,source_bytea_retained:true};
  } catch(e) {await client.query('ROLLBACK');throw e;}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [root,maxArg,...extra]=process.argv.slice(2);
  if(!root || extra.length || maxArg!==undefined && !/^[1-9][0-9]*$/.test(maxArg))throw new Error('Uso: node dev/erp/archivos/migrar-bytea-prueba.mjs <FS-privado> [máximo-adjuntos]');
  const {config,owner}=await entornoRecuperacion();
  try {
    const storage=await crearAlmacenamientoPrueba({config,root});
    console.log(JSON.stringify(await migrarByteaPrueba({client:owner,config,storage,max:maxArg?Number(maxArg):null})));
  } finally {await owner.end();}
}
