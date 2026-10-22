// STL binario sintético cercano a 70 MiB, exclusivamente con el proveedor FS inyectado del arnés.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../../apps/api/src/app.js';
import {digest,secret} from '../../../apps/api/src/security.js';

export async function prepararArchivoRetirado({config,client}) {
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database))throw new Error('Archivo retirado sólo de prueba');
  const lab=(await client.query('SELECT id FROM laboratory_context')).rows;
  assert.equal(lab.length,1);
  const order=(await client.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
    AND o.submitted_at<=transaction_timestamp()-interval '400 days' ORDER BY o.submitted_at,o.id LIMIT 1`,[lab[0].id])).rows[0];
  assert.ok(order,'Primero crear pendiente sintética antigua');
  const token=secret(),csrf=secret();
  await client.query(`INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor)
    VALUES($1,$2,$3,$4,clock_timestamp()+interval '1 hour',true)`,[digest(token),lab[0].id,'a0000000-0000-4000-8000-000000000001',csrf]);
  const app=await createApp(config);
  const headers={cookie:`innovatech_session=${token}`,origin:config.origin,'x-csrf-token':csrf};
  try {
    const uploaded=await app.inject({method:'POST',url:`/api/v1/archivos?entidad=orden&id=${order.id}&nombre=retirado-sintetico.pdf&visibilidad=operacional`,
      headers:{...headers,'idempotency-key':randomUUID(),'content-type':'application/octet-stream'},payload:Buffer.from('%PDF-1.7 SINTETICO retirado')});
    assert.equal(uploaded.statusCode,201,uploaded.body);
    const id=uploaded.json().attachment_id;
    const removed=await app.inject({method:'POST',url:`/api/v1/archivos/${id}/retiro`,headers:{...headers,'idempotency-key':randomUUID(),'content-type':'application/json'},payload:{reason:'SINTETICO - comprobar retiro tras recuperar'}});
    assert.equal(removed.statusCode,200,removed.body);
    return id;
  } finally {await app.close();}
}

export async function prepararArchivoMaximo({config,client,storage}) {
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database))throw new Error('Archivo grande sólo de prueba');
  const lab=(await client.query('SELECT id FROM laboratory_context')).rows;
  assert.equal(lab.length,1);
  const old=(await client.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
    AND o.submitted_at<=transaction_timestamp()-interval '400 days' ORDER BY o.submitted_at,o.id LIMIT 1`,[lab[0].id])).rows[0];
  assert.ok(old,'Primero crear pendiente sintética antigua');
  const token=secret(),csrf=secret();
  await client.query(`INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor)
    VALUES($1,$2,$3,$4,clock_timestamp()+interval '1 hour',true)`,[digest(token),lab[0].id,'a0000000-0000-4000-8000-000000000001',csrf]);
  const triangles=Math.floor((73400320-84)/50),bytes=84+triangles*50;
  const content=Buffer.alloc(bytes);content.write('STL SINTETICO - prueba de limite, sin uso clinico');content.writeUInt32LE(triangles,80);
  const app=await createApp({...config,almacenamientoArchivos:{provider:'s3'}},{almacenamientoArchivos:storage});
  try {
    const result=await app.inject({method:'POST',url:`/api/v1/archivos?entidad=orden&id=${old.id}&nombre=maximo-sintetico.stl&visibilidad=operacional`,
      headers:{cookie:`innovatech_session=${token}`,origin:config.origin,'x-csrf-token':csrf,'idempotency-key':randomUUID(),'content-type':'application/octet-stream'},payload:content});
    assert.equal(result.statusCode,201,result.body);
    const id=result.json().attachment_id;
    assert.equal((await client.query('SELECT count(*)::int AS n FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[lab[0].id,id])).rows[0].n,0,'Nuevo objeto no depende de un bytea duplicado');
    return {id,bytes,storage:'object',source_bytea:false};
  } finally {await app.close();}
}
