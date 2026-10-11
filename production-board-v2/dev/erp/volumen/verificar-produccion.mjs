// Solo hijo del arnés aislado, sobre una copia sintética marcada. No certifica AWS ni carga sostenida.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {owner,sesion,nuevaApp,cliente,config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
await exigirBaseDePrueba(owner,config.db.database);
const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
const report={database:config.db.database,scope:'copia histórica sintética; veinte sesiones de una identidad',requests:[],errors:0};
const measured=async(label,fn,status=200)=>{
  const start=performance.now(),r=await fn();const ms=Math.round(performance.now()-start);
  report.requests.push({label,status:r.status,ms,bytes:Buffer.byteLength(JSON.stringify(r.body))});
  if(r.status!==status) report.errors++;
  assert.equal(r.status,status,JSON.stringify(r.body));return r.body;
};
try {
  report.volume=(await owner.query(`SELECT (SELECT count(*)::int FROM orders WHERE laboratory_id=$1) AS orders,
    (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1) AS units,
    (SELECT count(*)::int FROM production_unit_events WHERE laboratory_id=$1) AS events`,[config.labId])).rows[0];
  const oracle=(await owner.query(`SELECT count(*) FILTER (WHERE status='en_flujo')::int AS wip,
    count(*) FILTER (WHERE status IN ('en_flujo','lista'))::int AS units FROM production_units WHERE laboratory_id=$1`,[config.labId])).rows[0];
  const pending=(await owner.query(`SELECT count(*)::int AS n FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.contract_version=2
    AND a.delivered_at IS NULL AND a.cancelled_at IS NULL AND w.retired_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM production_units u WHERE u.laboratory_id=w.laboratory_id AND u.work_id=w.id)`,[config.labId])).rows[0].n;
  for(let i=0;i<3;i++) {
    const summary=await measured('resumen',()=>http.get(admin,'/api/v1/produccion/resumen'));
    assert.equal(summary.model.units.length,0);assert.equal(summary.model.kpis.find(k=>k.id==='wip').value,oracle.wip);
  }
  const cut=await measured('crear-corte',()=>http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
  let cursor=null;const ids=[];
  do {
    const page=await measured('pagina',()=>http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`));
    assert.equal(page.total,oracle.units+pending);assert.ok(page.items.length<=50);
    ids.push(...page.items.map(u=>u.uuid ?? u.id));cursor=page.next_cursor;
  }while(cursor);
  assert.equal(new Set(ids).size,ids.length);assert.equal(ids.length,oracle.units+pending);report.total=ids.length;
  const sessions=await Promise.all(Array.from({length:20},()=>sesion('admin')));
  await Promise.all(sessions.map(s=>measured('veinte-paginas',()=>http.get(s,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=50`))));
  report.latency=Object.fromEntries([...new Set(report.requests.map(r=>r.label))].map(label=>{
    const values=report.requests.filter(r=>r.label===label).map(r=>r.ms).sort((a,b)=>a-b);
    return [label,{n:values.length,p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1)}];
  }));
  console.log(JSON.stringify({...report,requests:undefined}));
  if(process.env.ERP_RESULTADO_PRODUCCION) await writeFile(process.env.ERP_RESULTADO_PRODUCCION,JSON.stringify(report,null,2)+'\n');
} finally {await app.close();await owner.end();}
