// Escritura sintética determinista posterior al snapshot del respaldo. No es un hook de producto.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../../../apps/api/src/app.js';
import {ownerDb} from '../../../apps/api/src/config.js';
import {digest,secret} from '../../../apps/api/src/security.js';

export async function escribirDespuesCorte(config) {
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database))throw new Error('Escritura concurrente sólo del arnés');
  const writer=new pg.Client(ownerDb(config));await writer.connect();let app;
  try {
    const lab=(await writer.query('SELECT id FROM laboratory_context')).rows;
    assert.equal(lab.length,1);
    const order=(await writer.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
      AND o.submitted_at<=transaction_timestamp()-interval '400 days' ORDER BY o.submitted_at,o.id LIMIT 1`,[lab[0].id])).rows[0];
    assert.ok(order,'Preparar fixture pendiente de 400 días antes de exigir escritura concurrente');
    const token=secret(),csrf=secret();
    await writer.query(`INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor)
      VALUES($1,$2,$3,$4,clock_timestamp()+interval '1 hour',true)`,[digest(token),lab[0].id,'a0000000-0000-4000-8000-000000000001',csrf]);
    app=await createApp(config); // El proveedor permanece bytea; no se habilita S3.
    const response=await app.inject({method:'POST',url:`/api/v1/archivos?entidad=orden&id=${order.id}&nombre=posterior-corte-sintetico.pdf&visibilidad=operacional`,
      headers:{cookie:`innovatech_session=${token}`,origin:config.origin,'x-csrf-token':csrf,'idempotency-key':randomUUID(),'content-type':'application/octet-stream'},
      payload:Buffer.from('%PDF-1.7 posterior al corte SINTETICO')});
    assert.equal(response.statusCode,201,response.body);
    return response.json().attachment_id;
  } finally {try {await app?.close();} finally {await writer.end();}}
}
