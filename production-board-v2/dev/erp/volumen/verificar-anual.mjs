// Evidencia de altas independientes y conservación tras el reparto temporal.
// Solo hijo del arnés; no genera ni corrige datos. El informe queda fuera de Git.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {resolverLaboratorio} from '../../../apps/api/src/laboratorio.js';
import {auditarInventario} from '../../../apps/api/src/dominio/consistencia-inventario.js';
import {exigirBaseDePrueba,PACIENTE_VOLUMEN} from './comun.mjs';

const args=process.argv.slice(2),op=(name,def)=>args.includes(name)?args[args.indexOf(name)+1]:def;
const n=Number(op('--ordenes','26000')),workers=Number(op('--procesos','4'));
const manifest=op('--manifiesto',null),output=op('--resultado',null);
if(!Number.isInteger(n)||n<1||!Number.isInteger(workers)||workers<1||!manifest||!output)throw new Error('--ordenes, --procesos, --manifiesto y --resultado requeridos');
let cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||!/^innovatech_erp_local_test_/.test(cfg.db.database))throw new Error('Solo una base del arnés');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const report={fecha:new Date().toISOString(),objetivo:n,calendario:{dias_laborales:260,ordenes_por_dia:100,feriados_modelados:false},checks:[],aprobado:false};
const check=(name,passed,detail)=>{report.checks.push({nombre:name,aprobado:passed,detalle:detail});console.log(JSON.stringify(report.checks.at(-1)));};
await c.connect();
try{
  await exigirBaseDePrueba(c,cfg.db.database);cfg=await resolverLaboratorio(c,cfg);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const paths=workers===1?[manifest]:Array.from({length:workers},(_,i)=>`${manifest}.${i+1}.jsonl`);
  const receipts=paths.flatMap(path=>{
    const bytes=readFileSync(path);
    (report.manifiestos??=[]).push({archivo:path,sha256:createHash('sha256').update(bytes).digest('hex')});
    return bytes.toString().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  });
  check('recibos de altas reales',receipts.length===n&&new Set(receipts.map(r=>r.orden_id)).size===n&&new Set(receipts.map(r=>r.operacion_id)).size===n,{recibos:receipts.length});
  const orders=(await c.query(`SELECT o.id,op.operation_id,op.request_hash,op.result->>'order_id' AS confirmado,
    array(SELECT w.id::text FROM works w WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id ORDER BY w.id) AS trabajos
    FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
    LEFT JOIN operations op ON op.laboratory_id=o.laboratory_id AND op.order_id=o.id AND op.command='enviarOrden'
      AND op.contract_version=2 AND op.status='confirmed' AND op.http_status=201
    WHERE o.laboratory_id=$1 AND h.patient_reference=$2`,[cfg.labId,PACIENTE_VOLUMEN])).rows;
  const byId=new Map(orders.map(o=>[o.id,o]));
  check('recibos contra órdenes, operaciones y trabajos',orders.length===n&&new Set(orders.map(o=>o.request_hash)).size===n&&receipts.every(r=>{
    const o=byId.get(r.orden_id);return o&&o.confirmado===r.orden_id&&o.operation_id===r.operacion_id&&JSON.stringify(o.trabajos)===JSON.stringify([...r.trabajos].sort());
  }),{ordenes:orders.length,huellas_distintas:new Set(orders.map(o=>o.request_hash)).size});
  const calendar=(await c.query(`WITH d AS(SELECT (o.submitted_at AT TIME ZONE $3)::date AS dia,count(*)::int AS n
    FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
    WHERE o.laboratory_id=$1 AND h.patient_reference=$2 GROUP BY 1)
    SELECT count(*)::int AS dias,sum(n)::int AS ordenes,min(n)::int AS minimo,max(n)::int AS maximo,
      count(*) FILTER(WHERE extract(isodow FROM dia)>5)::int AS fines_semana FROM d`,[cfg.labId,PACIENTE_VOLUMEN,cfg.laboratoryTimezone])).rows[0];
  check('calendario laborable',calendar.ordenes===n&&calendar.fines_semana===0&&(n!==26000||(calendar.dias===260&&calendar.minimo===100&&calendar.maximo===100)),calendar);
  for(const [name,canonical,stored] of [
    ['producción','SELECT to_jsonb(x) AS fila FROM health_production_canonical($1,NULL) x',"SELECT to_jsonb(x)-'laboratory_id' AS fila FROM health_production_facts x WHERE laboratory_id=$1"],
    ['materiales','SELECT to_jsonb(x) AS fila FROM health_material_canonical($1,NULL) x',"SELECT to_jsonb(x)-'laboratory_id' AS fila FROM health_material_facts x WHERE laboratory_id=$1"],
    ['custodia',"SELECT (to_jsonb(x)-'delivery_movement_id')||jsonb_build_object('id',x.delivery_movement_id) AS fila FROM health_custody_delivery_canonical($1,NULL) x","SELECT to_jsonb(x)-'laboratory_id' AS fila FROM health_custody_delivery x WHERE laboratory_id=$1"],
  ]){
    const {diferencias}=(await c.query(`WITH canon AS MATERIALIZED(${canonical}),guardado AS MATERIALIZED(${stored})
      SELECT count(*)::int AS diferencias FROM((SELECT * FROM canon EXCEPT SELECT * FROM guardado) UNION ALL(SELECT * FROM guardado EXCEPT SELECT * FROM canon)) d`,[cfg.labId])).rows[0];
    check(`proyección ${name} contra cálculo canónico`,diferencias===0,{diferencias});
  }
  report.inventario=await auditarInventario(c,cfg);
  check('invariantes y cronología de Inventarios',report.inventario.ok,report.inventario.checks.map(x=>({codigo:x.code,nivel:x.level,fallos:x.failures})));
  await c.query('COMMIT');
  report.aprobado=report.checks.every(x=>x.aprobado);
}catch(e){report.error={mensaje:e.message,codigo:e.code};await c.query('ROLLBACK').catch(()=>{});}
finally{await c.end();writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});}
if(!report.aprobado)process.exitCode=1;
