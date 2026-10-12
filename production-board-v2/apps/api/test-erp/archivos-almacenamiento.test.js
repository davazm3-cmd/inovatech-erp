import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.js';
import {digest} from '../src/security.js';
import {owner,config,sesion,cliente,capturarOrden} from './helpers.js';
let app,http,legacyApp,legacyHttp,id,recepcion,tecnico,admin;const objects=new Map();let puts=0,gets=0,afterPut=null;
const storage={async put({laboratoryId,content,sha256}){
 puts++;const key=`${laboratoryId}/${randomUUID()}`;objects.set(key,Buffer.from(content));
 if(afterPut)await afterPut();return {storage_target:'ensayo',object_key:key,version_id:'v1',byte_size:String(content.length),sha256};
},async get(row){gets++;const content=objects.get(row.object_key);if(!content)throw Error('Objeto ausente de ensayo');return content;},close(){}};
const bytes=Buffer.from('%PDF-1.4 Contenido sintético privado\n');
const upload=(session,key=randomUUID(),payload=bytes,entityId=id)=>http.raw(session,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'cliente',id:entityId,nombre:'ensayo.pdf',visibilidad:'interna'})}`,
 payload,headers:{'content-type':'application/octet-stream','idempotency-key':key}});
before(async()=>{
 app=await createApp({...config,almacenamientoArchivos:{provider:'s3'}},{almacenamientoArchivos:storage});http=cliente(app);
 legacyApp=await createApp(config);legacyHttp=cliente(legacyApp);
 recepcion=await sesion('recepcion');tecnico=await sesion('tecnico');admin=await sesion('admin');
 id=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
});
after(async()=>{await app.close();await legacyApp.close();await owner.end();});
test('rechazo de firma persiste igual en S3 y bytea: replay idéntico y conflicto al cambiar el cuerpo',async()=>{
 const start=puts;
 for(const client of [http,legacyHttp]){
  const key=randomUUID(),url=`/api/v1/archivos?${new URLSearchParams({entidad:'cliente',id,nombre:'ensayo.pdf',visibilidad:'interna'})}`;
  const send=payload=>client.raw(recepcion,{method:'POST',url,payload,headers:{'content-type':'application/octet-stream','idempotency-key':key}});
  const rejected=await send(Buffer.from('firma incorrecta'));
  assert.equal(rejected.status,422);assert.equal(rejected.body.code,'CONTENIDO_NO_COINCIDE');
  assert.equal(rejected.body.operation_id,key,'el rechazo de negocio debe dejar recibo terminal');
  const again=await send(Buffer.from('firma incorrecta'));assert.equal(again.status,422);assert.deepEqual(again.body,rejected.body);
  const changed=await send(bytes);assert.equal(changed.status,409);assert.equal(changed.body.code,'OPERACION_REUTILIZADA');
  const terminal=(await owner.query('SELECT status,http_status FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,recepcion.user,key])).rows[0];
  assert.deepEqual(terminal,{status:'rejected',http_status:422});
 }
 assert.equal(puts,start,'ningún rechazo o replay escribe objetos');
});
test('permiso, entidad y firma se verifican antes de escribir almacenamiento externo',async()=>{
 const start=puts;assert.equal((await upload(tecnico)).status,403);
 assert.equal((await upload(recepcion,randomUUID(),bytes,randomUUID())).status,404);
 assert.equal((await upload(recepcion,randomUUID(),Buffer.from('no pdf'))).status,422);assert.equal(puts,start);
});
test('archivo externo de una orden abierta libera transacción y bloqueo antes de transferir',async()=>{
 const order=await capturarOrden(http,recepcion,{patient:'Orden de archivo externo · SINTÉTICO'});
 const key=randomUUID();let observed=false;
 afterPut=async()=>{
  const {n}=(await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 AND xact_start IS NOT NULL",[config.db.user])).rows[0];
  assert.equal(n,0,'la transferencia no retiene una transacción del runtime');
  const checker=await owner.connect();
  try{await checker.query('BEGIN');
   const row=(await checker.query('SELECT order_id FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE NOWAIT',[config.labId,order.orderId])).rows[0];
   assert.equal(row.order_id,order.orderId,'el FOR SHARE del preflight ya fue liberado');observed=true;
  }finally{await checker.query('ROLLBACK');checker.release();}
 };
 let result;
 try{result=await http.raw(recepcion,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:'orden.pdf',visibilidad:'interna'})}`,
  payload:bytes,headers:{'content-type':'application/octet-stream','idempotency-key':key}});}finally{afterPut=null;}
 assert.equal(result.status,201,JSON.stringify(result.body));assert.equal(observed,true);
 const download=await http.get(recepcion,`/api/v1/archivos/${result.body.attachment_id}/contenido`);
 assert.equal(download.status,200);assert.equal(download.body,bytes.toString());
});
test('una cancelación durante la transferencia se revalida y no publica el archivo',async()=>{
 const order=await capturarOrden(http,recepcion,{patient:'Cancelación durante archivo · SINTÉTICO'}),key=randomUUID(),startObjects=objects.size;
 afterPut=async()=>{
  const detail=await http.get(admin,`/api/v1/tablero/ordenes/${order.orderId}`);assert.equal(detail.status,200);
  const cancel=await http.post(admin,`/api/v1/tablero/ordenes/${order.orderId}/cancelacion`,{expected_revision:detail.body.revision,reason:'Ensayo durante transferencia externa'});
  assert.equal(cancel.status,200,JSON.stringify(cancel.body));
 };
 let result;
 try{result=await http.raw(recepcion,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:'cancelada.pdf',visibilidad:'interna'})}`,
  payload:bytes,headers:{'content-type':'application/octet-stream','idempotency-key':key}});}finally{afterPut=null;}
 assert.equal(result.status,409);assert.equal(result.body.code,'ORDEN_CERRADA');assert.equal(result.body.operation_id,key);
 assert.equal(objects.size,startObjects+1,'la conciliación del objeto queda pendiente, sin borrado ciego');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM attachments WHERE laboratory_id=$1 AND operation_id=$2',[config.labId,key])).rows[0].n,0);
});
test('corte externo conserva API y replay, aislamiento de lector y retiro antes del backend',async()=>{
 const key=randomUUID(),start=puts,r=await upload(recepcion,key);assert.equal(r.status,201,JSON.stringify(r.body));
 assert.equal(puts,start+1);const replay=await upload(recepcion,key);assert.deepEqual(replay.body,r.body);assert.equal(puts,start+1);
 assert.equal((await upload(recepcion,key,Buffer.from('%PDF-1.4 diferente'))).status,409);assert.equal(puts,start+1);
 const count=(await owner.query('SELECT (SELECT count(*) FROM attachment_objects WHERE laboratory_id=$1 AND attachment_id=$2)::int AS objetos,(SELECT count(*) FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2)::int AS byteas',[config.labId,r.body.attachment_id])).rows[0];
 assert.deepEqual(count,{objetos:1,byteas:0});
 const path=`/api/v1/archivos/${r.body.attachment_id}/contenido`,beforeGet=gets;
 assert.equal((await http.get(tecnico,path)).status,404);assert.equal(gets,beforeGet);
 const download=await http.get(recepcion,path);assert.equal(download.status,200);assert.equal(download.body,bytes.toString());
 assert.equal((await http.post(admin,`/api/v1/archivos/${r.body.attachment_id}/retiro`,{reason:'Ensayo de retiro'})).status,200);
 const withdrawnGets=gets;assert.equal((await http.get(recepcion,path)).status,410);assert.equal(gets,withdrawnGets);
});
test('fallo de publicar después de subir conserva objeto huérfano, sin metadatos confirmados',async()=>{
 const startObjects=objects.size,key=randomUUID();
 afterPut=async()=>{await owner.query("UPDATE sessions SET expires_at=clock_timestamp()-interval '1 minute' WHERE token_hash=$1",[digest(recepcion.token)]);};
 try{assert.equal((await upload(recepcion,key)).status,401);}finally{afterPut=null;await owner.query("UPDATE sessions SET expires_at=clock_timestamp()+interval '1 hour' WHERE token_hash=$1",[digest(recepcion.token)]);}
 assert.equal(objects.size,startObjects+1);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM attachments WHERE laboratory_id=$1 AND operation_id=$2',[config.labId,key])).rows[0].n,0);
});
test('localizadores son inmutables; el rol API no los borra ni modifica',async()=>{
 const r=await upload(recepcion);assert.equal(r.status,201);
 await assert.rejects(owner.query('UPDATE attachment_objects SET version_id=$3 WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,r.body.attachment_id,'v2']),/immutable/i);
 const row=(await owner.query("SELECT has_table_privilege('innovatech_api','public.attachment_objects','UPDATE') AS actualizar,has_table_privilege('innovatech_api','public.attachment_objects','DELETE') AS borrar")).rows[0];assert.deepEqual(row,{actualizar:false,borrar:false});
});
