// Perfil sintético acotado, no representa operación del laboratorio.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createApp} from '../../../apps/api/src/app.js';
import {digest,secret} from '../../../apps/api/src/security.js';
export async function prepararPerfilAdjuntos({config,client,storage}) {
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database))throw new Error('Archivo grande sólo de prueba');
  const lab=(await client.query('SELECT id FROM laboratory_context')).rows;
  assert.equal(lab.length,1);
  const orders=(await client.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
    AND (SELECT count(*) FROM attachments f WHERE f.laboratory_id=o.laboratory_id AND f.entity='orden' AND f.entity_id=o.id AND f.withdrawn_at IS NULL)<20
    ORDER BY o.submitted_at,o.id LIMIT 1000`,[lab[0].id])).rows;
  assert.equal(orders.length,1000,'El perfil requiere 1000 órdenes abiertas con capacidad para un adjunto');
  const token=secret(),csrf=secret();
  await client.query(`INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor)
    VALUES($1,$2,$3,$4,clock_timestamp()+interval '1 hour',true)`,[digest(token),lab[0].id,'a0000000-0000-4000-8000-000000000001',csrf]);
  const count=1000,bytes=65536;
  const app=await createApp({...config,almacenamientoArchivos:{provider:'s3'}},{almacenamientoArchivos:storage});
  try {
    const hashes=new Set();
    for(let index=0;index<count;index++) {
      const content=Buffer.alloc(bytes);
      // Perfil de estrés explícito: datos únicos determinísticos sin información clínica.
      for(let offset=0;offset<bytes;offset+=32)createHash('sha256').update(`SINTETICO:${index}:${offset}`).digest().copy(content,offset);
      content.write('%PDF-1.7 SINTETICO, sin uso clinico\n');
      const hash=createHash('sha256').update(content).digest('hex');assert.ok(!hashes.has(hash));hashes.add(hash);
      const result=await app.inject({method:'POST',url:`/api/v1/archivos?entidad=orden&id=${orders[index].id}&nombre=perfil-${index}.pdf&visibilidad=operacional`,
        headers:{cookie:`innovatech_session=${token}`,origin:config.origin,'x-csrf-token':csrf,'idempotency-key':randomUUID(),'content-type':'application/octet-stream'},payload:content});
      assert.equal(result.statusCode,201,result.body);
      if((index+1)%100===0)console.log(JSON.stringify({stage:'synthetic_attachment_profile',created:index+1,total:count,bytes_each:bytes,representative:false}));
    }
    return {count,bytes_each:bytes,total_bytes:count*bytes,orders:orders.length,unique_hashes:hashes.size,storage:'object',source_bytea:false,representative:false};
  } finally {await app.close();}
}
