// Ejecutar únicamente como hijo del arnés, en una base sintética marcada.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {request} from 'node:http';
import pg from 'pg';
import {owner,sesion,nuevaApp,config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

await exigirBaseDePrueba(owner,config.db.database);
const sources=['../../../apps/api/src/modulos/tablero-ordenes.js','../../../apps/api/src/dominio/corte-ordenes.js',
  '../../../apps/api/src/consultas-lectura.js','../../../apps/api/migrations/095_ordenes_materiales_lectura.sql',
  '../../../apps/api/src/privilegios/095_ordenes_materiales_lectura.js','./verificar-ordenes.mjs'];
const commit=(()=>{try{return execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}catch{return null;}})();
const report={database:config.db.database,commit,
  codeLabel:process.argv.includes('--codigo-base')?process.argv[process.argv.indexOf('--codigo-base')+1]:null,
  sourceHashes:Object.fromEntries(sources.map(path=>[path,createHash('sha256').update(readFileSync(new URL(path,import.meta.url))).digest('hex')])),
  client:'node:http',diagnostic:process.argv.includes('--explicar-primera'),requests:[],queries:[]};
const original=pg.Client.prototype.query;
let listQuery;
pg.Client.prototype.query=function(input,...args){
  const sql=typeof input==='string'?input:input.text;
  if(sql.startsWith('SELECT (o.submitted_at AT TIME ZONE $4)') || sql.startsWith('WITH corte_'))listQuery={text:sql,values:args[0]??input.values};
  const start=performance.now();
  const explainFirst=process.argv.includes('--explicar-primera') && sql.startsWith('WITH corte_') && !report.firstPlan;
  const r=explainFirst ? (async()=>{
    report.firstPlan=(await original.call(this,'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sql,input.values??args[0])).rows;
    return original.call(this,input,...args);
  })() : original.call(this,input,...args);
  if(r?.then)return r.then(result=>{
    report.queries.push({sql:(typeof input==='string'?input:input.text).slice(0,160),ms:performance.now()-start,rows:result.rowCount});
    return result;
  });
  return r;
};
const startup=performance.now(),app=await nuevaApp();
const base=await app.listen({port:0,host:'127.0.0.1'});
report.startupMs=performance.now()-startup;
const admin=await sesion('admin');
// HTTP nativo, como el verificador de Producción: sin incluir la inicialización
// diferida de fetch/undici del proceso de pruebas en la primera lectura del ERP.
const send=(url,body)=>new Promise((resolve,reject)=>{
  const start=performance.now();
  const req=request(base+url,{method:body===undefined?'GET':'POST',headers:{cookie:`innovatech_session=${admin.token}`,
    origin:config.origin,'x-csrf-token':admin.csrf,connection:'close',...(body===undefined?{}:{'content-type':'application/json','idempotency-key':randomUUID()})}},res=>{
    const chunks=[];res.on('data',b=>chunks.push(b));res.on('error',reject);
    res.on('end',()=>{
      try{
        const data=JSON.parse(Buffer.concat(chunks).toString());report.requests.push({url,status:res.statusCode,ms:performance.now()-start});
        assert.equal(res.statusCode,body===undefined?200:201,JSON.stringify(data));resolve(data);
      }catch(e){reject(e);}
    });
  });req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
});
try{
  report.queries=[];
  const cut=await send('/api/v1/tablero/ordenes/consultas',{});
  report.creationQueries=report.queries;report.queries=[];
  const expected=(await owner.query(`SELECT o.id FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND ((a.delivered_at IS NULL AND a.cancelled_at IS NULL)
    OR coalesce(a.delivered_at,a.cancelled_at)>now()-interval '60 days') ORDER BY o.submitted_at DESC,o.id`,[config.labId])).rows.map(r=>r.id);
  let cursor=null;const ids=[],items=[];
  do{
    const p=await send(`/api/v1/tablero/ordenes?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`);
    assert.equal(p.total,expected.length);assert.equal(p.counts.all,expected.length);
    ids.push(...p.items.map(r=>r.order_id));items.push(...p.items);cursor=p.next_cursor;
  }while(cursor);
  assert.deepEqual(ids,expected);assert.equal(new Set(ids).size,ids.length);
  report.total=ids.length;
  for(let i=0;i<2;i++)await send('/api/v1/tablero/ordenes/consultas',{});
  report.passed=!report.diagnostic && report.requests.filter(r=>r.status===201).every(r=>r.ms<=600);
  const canonical=(await send('/api/v1/tablero/ordenes?dias_historial=60')).items;
  assert.deepEqual(items.map(({submitted_day:_day,...row})=>row),canonical);
  report.canonicalRows=canonical.length;
  report.storage=(await owner.query(`SELECT count(*)::int AS blocks,
    count(*) FILTER (WHERE payload ? '__deflate')::int AS compressed_blocks,
    sum(pg_column_size(payload))::text AS bytes FROM read_query_items WHERE laboratory_id=$1 AND query_id=$2`,[config.labId,cut.consulta_id])).rows[0];
  report.indexes=(await owner.query(`SELECT indexrelname,pg_relation_size(indexrelid)::text AS bytes
    FROM pg_stat_user_indexes WHERE indexrelname IN ('inventory_delivery_custody_unresolved_work','stock_reservations_order_material_status','business_events_order_has_material_demand')`)).rows;
  if(process.argv.includes('--explicar')){
    const c=await owner.connect();
    try{
      await c.query('BEGIN READ ONLY');await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)",[config.labId]);await c.query('SET LOCAL ROLE innovatech_api');
      report.explain=(await c.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+listQuery.text,listQuery.values)).rows;
    }finally{await c.query('ROLLBACK');c.release();}
  }
  const output=process.argv[process.argv.indexOf('--resultado')+1];
  if(process.argv.includes('--resultado'))await writeFile(output,JSON.stringify(report,null,2));
  console.log(JSON.stringify({total:report.total,startupMs:report.startupMs,cuts:report.requests.filter(r=>r.status===201),creationQueries:report.creationQueries,passed:report.passed}));
  assert.ok(report.passed,'Creación del corte supera 600 ms');
}finally{pg.Client.prototype.query=original;await app.close();await owner.end();}
