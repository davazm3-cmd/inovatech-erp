// Disponibilidad funcional de la API restaurada, con servidor HTTP local efímero del arnés.
import assert from 'node:assert/strict';
import {crearEvidenciaApi,registrarPeticion} from './evidencia-api.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {createApp} from '../../../apps/api/src/app.js';
import {digest,secret} from '../../../apps/api/src/security.js';
import {defaultConsumers,deferredTypes} from '../../../apps/api/src/dispatcher.js';
import {verificarProyeccionesRestauradas} from './validar-proyecciones.mjs';
import {auditarInventario} from '../../../apps/api/src/dominio/consistencia-inventario.js';

export async function probarApiRestaurada({client,config,manifest,storage=null,waitQueueMs=0,requireAnnual=false,require400=false}) {
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database))throw new Error('API sólo de prueba');
  if(!Number.isSafeInteger(waitQueueMs) || waitQueueMs<0 || waitQueueMs>14400000)throw new Error('Plazo de cola inválido');
  const laboratoryId=manifest.sources.laboratory_id;
  const token=secret(),csrf=secret();
  // Identidad de ejemplo existente: no se inventan permisos ni se modifican roles restaurados.
  const user=(await client.query('SELECT id FROM users WHERE laboratory_id=$1 AND id=$2 AND active',[laboratoryId,'a0000000-0000-4000-8000-000000000001'])).rows[0];
  assert.ok(user,'Se requiere administrador sintético de la semilla');
  await client.query(`INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor)
    VALUES($1,$2,$3,$4,clock_timestamp()+interval '5 hours',true)`,[digest(token),laboratoryId,user.id,csrf]);
  const evidence=await crearEvidenciaApi(manifest);
  const report={startup_ms:null,requests:{},outbox:null,orders:null,csv:null,attachments:evidence.summary,audit:null,rss_max:process.memoryUsage().rss,oidc_login_proven:false};
  const sampler=setInterval(()=>{report.rss_max=Math.max(report.rss_max,process.memoryUsage().rss);},200);sampler.unref();
  let app;
  const consumers=Object.keys(defaultConsumers);
  const backlog=async()=>(await client.query(`SELECT
    count(*) FILTER (WHERE published_at IS NULL AND quarantined_at IS NULL AND type=ANY($2::text[]))::int AS pending,
    count(*) FILTER (WHERE published_at IS NULL AND quarantined_at IS NOT NULL AND type=ANY($2::text[]))::int AS quarantined,
    count(*) FILTER (WHERE published_at IS NULL AND type=ANY($3::text[]))::int AS deferred,
    count(*) FILTER (WHERE published_at IS NULL AND NOT(type=ANY($4::text[])))::int AS unknown
    FROM business_events WHERE laboratory_id=$1`,[laboratoryId,consumers,deferredTypes,[...consumers,...deferredTypes]])).rows[0];
  const before=await backlog(),startup=performance.now();
  try {
    app=await createApp(config,{calentarConexiones:true,dispatcher:true,planificador:true,
      ...(storage?{almacenamientoArchivos:storage}:{}),registro:line=>{if(line.evento==='peticion')registrarPeticion(report.requests,line);}});
    const base=await app.listen({host:'127.0.0.1',port:0});report.startup_ms=Math.round(performance.now()-startup);
    const send=(path,body,authenticated=true)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{connection:'close',
      ...(authenticated?{cookie:`innovatech_session=${token}`} : {}),
      ...(body===undefined?{}:{'content-type':'application/json',origin:config.origin,'x-csrf-token':csrf,'idempotency-key':randomUUID()})},body:body===undefined?undefined:JSON.stringify(body)});
    const json=async(path,body)=>{const r=await send(path,body);assert.equal(r.status,body===undefined?200:201,`${path}: ${await r.clone().text()}`);return r.json();};
    const health=await json('/api/v1/salud');assert.equal(health.base,'ok');
    const session=await json('/api/v1/session');assert.equal(session.user_id,user.id);
    const cut=await json('/api/v1/tablero/ordenes/consultas',{});
    const expected=(await client.query(`SELECT o.id FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND ((a.delivered_at IS NULL AND a.cancelled_at IS NULL)
      OR coalesce(a.delivered_at,a.cancelled_at)>$2::timestamptz-interval '60 days') ORDER BY o.submitted_at DESC,o.id`,[laboratoryId,cut.corte])).rows.map(x=>x.id);
    let cursor=null;const ids=[];
    do {
      const page=await json(`/api/v1/tablero/ordenes?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+encodeURIComponent(cursor):''}`);
      assert.equal(page.total,expected.length);ids.push(...page.items.map(x=>x.order_id));cursor=page.next_cursor;
    } while(cursor);
    assert.deepEqual(ids,expected,'Listado restaurado igual al oráculo SQL y en orden');
    assert.equal(new Set(ids).size,ids.length);
    const old=(await client.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND a.delivered_at IS NULL AND a.cancelled_at IS NULL
      AND o.submitted_at<=transaction_timestamp()-interval '400 days' ORDER BY o.submitted_at,o.id`,[laboratoryId])).rows.map(x=>x.id);
    assert.ok(old.every(id=>ids.includes(id)),'Pendientes de 400 días presentes');
    if(require400)assert.ok(old.length>0,'Falta fixture pendiente de 400 días antes del respaldo');
    report.orders={total:ids.length,unique:new Set(ids).size,old_400_days:old.length,old_400_days_visible:old.every(id=>ids.includes(id)),oracle_equal:true};
    const csv=await send('/api/v1/tablero/ordenes.csv');assert.equal(csv.status,200);
    const hash=createHash('sha256');let bytes=0,newlines=0,quoted=false;
    for await(const chunk of csv.body) {
      hash.update(chunk);bytes+=chunk.length;
      // Las comillas dobles escapadas alternan dos veces; las nuevas líneas dentro
      // de un campo entrecomillado no cuentan como registros CSV independientes.
      for(const b of chunk) {if(b===34)quoted=!quoted;else if(b===10 && !quoted)newlines++;}
    }
    assert.equal(quoted,false);assert.equal(newlines-1,Number(manifest.sources.counts.orders));
    assert.equal(Number(csv.headers.get('x-export-rows')),newlines-1);
    assert.equal(Number(csv.headers.get('content-length')),bytes);
    assert.equal(csv.headers.get('x-content-sha256'),hash.digest('hex'));
    if(requireAnnual)assert.ok(newlines-1>20000,'CSV de volumen anual debe superar 20 000 filas');
    report.csv={rows:newlines-1,bytes,hash_verified:true,complete:true};
    const metadata=new Map((await client.query('SELECT id,withdrawn_at FROM attachments WHERE laboratory_id=$1 ORDER BY id',[laboratoryId])).rows.map(row=>[row.id,row]));
    for(const a of manifest.attachments) {
      try {
      assert.ok(metadata.has(a.id),`Metadata ausente: ${a.id}`);
      const withdrawn=metadata.get(a.id).withdrawn_at;
      const response=await send(`/api/v1/archivos/${a.id}/contenido`);
      assert.equal(response.status,withdrawn?410:200,`Adjunto ${a.id}`);
      if(!withdrawn) {
        let count=0;const digest=createHash('sha256');
        for await(const chunk of response.body) {count+=chunk.length;digest.update(chunk);}
        assert.equal(count,a.byte_size);assert.equal(digest.digest('hex'),a.sha256);
      } else await response.arrayBuffer();
      const denied=await send(`/api/v1/archivos/${a.id}/contenido`,undefined,false);assert.equal(denied.status,401);await denied.arrayBuffer();
      await evidence.record({id:a.id,storage:a.storage,status:response.status,unauthenticated:401,byte_size:a.byte_size,sha256:a.sha256,object:a.object});
      } catch(error) {
        await evidence.record({id:a.id,status:'failed',byte_size:a.byte_size,sha256:a.sha256,object:a.object,error:{name:error.name,message:error.message,stack:error.stack}});
        error.message+=`; evidencia completa: ${evidence.summary.evidence.path}`;throw error;
      }
    }
    assert.equal(report.attachments.total,manifest.attachments.length,'Evidencia HTTP completa para todos los adjuntos');
    const queuedStart=performance.now();let after=await backlog();
    while(after.pending>0 && performance.now()-queuedStart<waitQueueMs) {
      assert.equal(after.quarantined,0,'Cola restaurada con cuarentena');assert.equal(after.unknown,0,'Cola restaurada con tipo desconocido');
      console.log(JSON.stringify({stage:'outbox_ordinary_interval',elapsed_ms:Math.round(performance.now()-queuedStart),...after}));
      await new Promise(resolve=>setTimeout(resolve,Math.min(10000,waitQueueMs-(performance.now()-queuedStart))));
      after=await backlog();
    }
    if(waitQueueMs>0)assert.equal(after.pending,0,'Cola no recuperada dentro del plazo del ensayo');
    assert.equal(after.quarantined,0);assert.equal(after.unknown,0);
    report.outbox={before,after,wait_ms:Math.round(performance.now()-queuedStart),ordinary_interval:true,fully_recovered:after.pending===0};
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      report.recovered_projections=await verificarProyeccionesRestauradas(client,laboratoryId);
      const audit=await auditarInventario(client,{...config,labId:laboratoryId});
      report.audit={checks:audit.checks.map(({code,level,failures})=>({code,level,failures})),error_failures:audit.checks.filter(x=>x.level==='error').reduce((n,x)=>n+x.failures,0)};
      assert.equal(report.audit.error_failures,0,'Invariantes de Inventarios tras recuperación');
    } finally {await client.query('ROLLBACK');}
    return report;
  } finally {clearInterval(sampler);try {await app?.close();} finally {await evidence.close();}}
}
