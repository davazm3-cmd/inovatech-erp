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
// Test-only (S42, DEC-CAP-53): un pedido solo digital registra la recepción al enviarse y la aceptación exige calendario laboral.
// Instala un calendario SINTÉTICO lunes a viernes solo si el laboratorio no tiene uno. Es global y append-only: no se borra;
// el archivo que lo use no debe compartir base con pruebas que exijan «sin calendario» (captura-s30-cotejo.test.js).
export async function instalarCalendarioSintetico(c,laboratoryId,actorId){
 if((await c.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='laboratorio.calendario'",[laboratoryId])).rowCount)return;
 const operation=randomUUID();
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','calendario-fixture-SINTETICO','confirmed',200,'{}')",[laboratoryId,actorId,operation]);
 await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)SELECT $1,'laboratorio.calendario',coalesce(max(revision),0)+1,$2::jsonb,$3,$4,'Calendario de prueba SINTÉTICO S42' FROM settings_versions WHERE laboratory_id=$1 AND scope='laboratorio.calendario'",[laboratoryId,JSON.stringify({dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[],vigente_desde:'2026-01-01'}),actorId,operation]);
 await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)SELECT $1,'laboratorio.calendario',max(revision) FROM settings_versions WHERE laboratory_id=$1 AND scope='laboratorio.calendario' ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[laboratoryId]);
}
// Test-only (decisión de David, 2026-10-19): la urgencia está apagada por cliente hasta que el laboratorio la encienda.
// Las pruebas que marcan «Urgente» la encienden SINTÉTICAMENTE para su cliente; no hace nada si ya está encendida.
export async function habilitarUrgenciaSintetica(c,laboratoryId,customerId,actorId){
 const actual=(await c.query('SELECT urgent_allowed,revision FROM customer_urgency_versions WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision DESC LIMIT 1',[laboratoryId,customerId])).rows[0];
 if(actual?.urgent_allowed===true)return;
 await c.query('INSERT INTO customer_urgency_versions(laboratory_id,customer_id,revision,urgent_allowed,actor_id,reason)VALUES($1,$2,$3,true,$4,$5)',[laboratoryId,customerId,String(BigInt(actual?.revision??0)+1n),actorId,'Urgencia de prueba SINTÉTICA']);
}
// Pruebas que marcan «Urgente» sobre clientes de las semillas: la urgencia está apagada hasta encenderla (2026-10-19).
export async function habilitarUrgenciaClientesSintetica(c,laboratoryId,actorId){
 for(const {id} of (await c.query('SELECT id FROM customers WHERE laboratory_id=$1 AND active ORDER BY id',[laboratoryId])).rows)await habilitarUrgenciaSintetica(c,laboratoryId,id,actorId);
}
