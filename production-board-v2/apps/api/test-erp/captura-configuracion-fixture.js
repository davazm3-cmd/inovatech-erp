import {randomUUID} from 'node:crypto';
// Test-only: preserves configured scope payloads through normal append-only versions.
// An originally absent scope cannot be deleted: verify missing configuration in its own fresh database.
export async function capturarConfiguracion(c,laboratoryId,scopes){
 const {rows}=await c.query('SELECT s.scope,v.payload FROM settings_current s JOIN settings_versions v USING(laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope=ANY($2::text[])',[laboratoryId,scopes]);
 return rows.map(r=>({scope:r.scope,payload:structuredClone(r.payload)}));
}
export async function restaurarConfiguracion(c,laboratoryId,actorId,snapshot){
 if(!snapshot.length)return;
 const operation=randomUUID();await c.query('BEGIN');
 try{
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','restauracion-fixture-SINTETICA')",[laboratoryId,actorId,operation]);
 for(const {scope,payload}of snapshot){
  const current=(await c.query('SELECT s.revision::text,v.payload FROM settings_current s JOIN settings_versions v USING(laboratory_id,scope,revision)WHERE s.laboratory_id=$1 AND s.scope=$2 FOR UPDATE OF s',[laboratoryId,scope])).rows[0];
  if(!current)throw new Error('Ámbito previamente configurado perdió su puntero: '+scope);
  if(JSON.stringify(current.payload)===JSON.stringify(payload))continue;
  const revision=(BigInt(current.revision)+1n).toString();
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[laboratoryId,scope,revision,JSON.stringify(payload),actorId,operation,'Restaurar configuración previa tras fixture SINTÉTICA']);
  await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2',[laboratoryId,scope,revision]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[laboratoryId,actorId,operation]);
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}
}
