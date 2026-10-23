// Solo hijo del arnés aislado, sobre una copia sintética marcada. No certifica AWS ni carga sostenida.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {request} from 'node:http';
import {owner,sesion,nuevaApp,config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {MEDICION_FLUJO_SQL} from '../../../apps/api/src/modulos/produccion.js';
import {authFor} from '../../../apps/api/src/security.js';
import {calcularTablero,resumenTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
await exigirBaseDePrueba(owner,config.db.database);
const startup=performance.now(),app=await nuevaApp();
const base=await app.listen({port:0,host:'127.0.0.1'}),startupMs=performance.now()-startup;
// HTTP de un servidor listo, como en operación. El arranque se mide por separado;
// no se consulta el tablero para calentarlo. La primera petición de negocio sigue en frío.
const send=(s,url,body)=>new Promise((resolve,reject)=>{
  const req=request(base+url,{method:body===undefined?'GET':'POST',
    headers:{connection:'close',cookie:`innovatech_session=${s.token}`,origin:config.origin,'x-csrf-token':s.csrf,
      ...(body===undefined?{}:{'content-type':'application/json','idempotency-key':randomUUID()})},
  },res=>{const chunks=[];res.on('data',b=>chunks.push(b));res.on('error',reject);
    res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString())});}catch(e){reject(e);}});
  });req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
});
const http={get:(s,url)=>send(s,url),post:(s,url,body)=>send(s,url,body)},admin=await sesion('admin');
const cutFirst=process.argv.includes('--corte-primero');
const report={database:config.db.database,scope:'HTTP local; copia histórica sintética; veinte sesiones de una identidad',startupMs,firstRequest:cutFirst?'crear-corte':'resumen',requests:[],errors:0};
const measured=async(label,fn,status=200)=>{
  const start=performance.now(),r=await fn();const ms=performance.now()-start;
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
  let cut;
  if(cutFirst)cut=await measured('crear-corte',()=>http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
  for(let i=0;i<3;i++) {
    const summary=await measured('resumen',()=>http.get(admin,'/api/v1/produccion/resumen'));
    assert.equal(summary.model.units.length,0);assert.equal(summary.model.kpis.find(k=>k.id==='wip').value,oracle.wip);
  }
  if(!cut)cut=await measured('crear-corte',()=>http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
  let cursor=null;const ids=[];
  do {
    const page=await measured('pagina',()=>http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`));
    assert.equal(page.total,oracle.units+pending);assert.ok(page.items.length<=50);
    ids.push(...page.items.map(u=>u.uuid ?? u.id));cursor=page.next_cursor;
  }while(cursor);
  assert.equal(new Set(ids).size,ids.length);assert.equal(ids.length,oracle.units+pending);report.total=ids.length;
  console.log(JSON.stringify({etapa:'lecturas HTTP; equivalencia pendiente',startupMs,firstRequest:report.firstRequest,
    requests:report.requests.filter(r=>r.label!=='pagina'),total:report.total}));
  // Equivalencia de todas las UP elegibles, independiente de la página y del SQL optimizado.
  const units=(await http.get(admin,'/api/v1/produccion/unidades?dias_entregadas=30')).body.items;
  const c=await owner.connect();
  try{
    await c.query('BEGIN READ ONLY');await c.query("SET LOCAL statement_timeout='60s'");
    const canonical=(await c.query(`SELECT pu.id,${MEDICION_FLUJO_SQL} AS flow_measure,
      (SELECT count(*)::int FROM route_nodes n WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id AND n.version=pu.route_version) AS nodes_total,
      (SELECT count(*)::int FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id) AS reworks_total,
      (SELECT count(*)::int FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id AND r.status<>'completado') AS reworks_open,
      (SELECT count(*)::int FROM nonconformities n WHERE n.laboratory_id=pu.laboratory_id AND n.unit_id=pu.id) AS ncs_total,
      (SELECT count(*)::int FROM nonconformities n WHERE n.laboratory_id=pu.laboratory_id AND n.unit_id=pu.id AND n.status<>'cerrada') AS ncs_open,
      (SELECT count(*)::int FROM attachments a WHERE a.laboratory_id=pu.laboratory_id AND a.entity='unidad' AND a.entity_id=pu.id AND a.withdrawn_at IS NULL) AS evidence_count,
      CASE WHEN pu.status IN ('entregada','cancelada') THEN NULL ELSE ${estadoMaterialesSql('pu','sr.work_id=pu.work_id')} END AS materials_status
      FROM production_units pu WHERE laboratory_id=$1 AND id=ANY($2::uuid[])`,[config.labId,units.map(u=>u.unit_id)])).rows;
    const byId=new Map(canonical.map(u=>[u.id,u]));
    for(const u of units){const expected=byId.get(u.unit_id);assert.ok(expected);assert.deepEqual(u.flow_measure,expected.flow_measure,u.code);
      for(const field of ['materials_status','nodes_total','reworks_total','reworks_open','ncs_total','ncs_open','evidence_count'])assert.equal(u[field],expected[field],`${u.code}: ${field}`);}
    report.canonicalUnits=units.length;
    report.materialStates=Object.fromEntries([...new Set(units.map(u=>u.materials_status))].map(state=>[state,units.filter(u=>u.materials_status===state).length]));
    const auth=await authFor(c,config,admin.token),now=new Date().toISOString();
    const fixed={query:async(input,...args)=>{
      const r=await c.query(input,...args);
      if(typeof input==='string' && input.startsWith('SELECT to_char((clock_timestamp())') && input.endsWith(' AS now'))r.rows[0].now=now;
      return r;
    }};
    // Comparar por fila evita retener dos grafos completos y un enorme informe de assert.
    const signature=u=>createHash('sha256').update(JSON.stringify(u)).digest('hex');
    const expected=await (async()=>{
      const full=await calcularTablero(fixed,config,auth,{detalleEntregadas:true});
      return {summary:JSON.parse(JSON.stringify(resumenTablero(full))),
        live:new Map(full.model.units.filter(u=>!u.delivered).map(u=>[u.uuid ?? u.id,signature(u)]))};
    })();
    const lean=await calcularTablero(fixed,config,auth);
    assert.deepEqual(JSON.parse(JSON.stringify(resumenTablero(lean))),expected.summary);
    const live=lean.model.units.filter(u=>!u.delivered);assert.equal(live.length,expected.live.size);
    for(const u of live)assert.equal(signature(u),expected.live.get(u.uuid ?? u.id),u.id);
    report.equivalentSummary=true;
  }finally{await c.query('ROLLBACK');c.release();}
  const sessions=await Promise.all(Array.from({length:20},()=>sesion('admin')));
  await Promise.all(sessions.map(s=>measured('veinte-paginas',()=>http.get(s,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=50`))));
  report.latency=Object.fromEntries([...new Set(report.requests.map(r=>r.label))].map(label=>{
    const values=report.requests.filter(r=>r.label===label).map(r=>r.ms).sort((a,b)=>a-b);
    return [label,{n:values.length,p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1)}];
  }));
  console.log(JSON.stringify({...report,requests:undefined}));
  const output=process.argv[process.argv.indexOf('--resultado')+1];
  const path=process.argv.includes('--resultado') ? output : process.env.ERP_RESULTADO_PRODUCCION;
  if(path) await writeFile(path,JSON.stringify(report,null,2)+'\n');
  assert.ok(report.requests.filter(r=>['resumen','crear-corte'].includes(r.label)).every(r=>r.ms<=2000),'resumen y creación del corte deben cumplir dos segundos, incluida la primera lectura');
} finally {await app.close();await owner.end();}
