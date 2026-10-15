// Diagnóstico de solo lectura en una copia anual marcada por el arnés.
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || !/^innovatech_erp_local_test_p6_oc_probe$/.test(cfg.db.database))throw new Error('Se requiere la copia p6_oc_probe del arnés');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:90000});
await c.connect();
try{
  await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const ids=(await c.query(`SELECT DISTINCT pu.work_id FROM production_units pu
    WHERE pu.laboratory_id=$1 AND (pu.status IN ('en_flujo','lista') OR coalesce(pu.delivered_at,pu.cancelled_at)>transaction_timestamp()-interval '30 days')`,[lab])).rows.map(x=>x.work_id);
  const count=(await c.query('SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1',[lab])).rows[0].n;
  console.log(JSON.stringify({works_in_window:ids.length,units_total:count}));
  const probes=[
    ['charges_filter',`SELECT count(*),round(sum(quantity*unit_cost),2) FROM inventory_material_charges($1,$3::text,NULL) WHERE work_id=ANY($2::uuid[])`,[lab,ids,'promedio_ponderado']],
    ['charges_all',`SELECT count(*),round(sum(quantity*unit_cost),2) FROM inventory_material_charges($1,$2::text,NULL)`,[lab,'promedio_ponderado']],
    ['orders_scope',`SELECT count(*) FROM order_admin a JOIN orders o ON (o.laboratory_id,o.id)=(a.laboratory_id,a.order_id)
      WHERE a.laboratory_id=$1 AND ((a.delivered_at IS NULL AND a.cancelled_at IS NULL)
      OR coalesce(a.delivered_at,a.cancelled_at)>transaction_timestamp()-interval '60 days')`,[lab]],
  ];
  for(const [name,sql,params] of probes){
    const t=performance.now();
    const plan=await c.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`,params);
    const p=plan.rows[0]['QUERY PLAN'][0];
    const nodes=[];
    const visit=node=>{nodes.push({type:node['Node Type'],relation:node['Relation Name'],actual_rows:node['Actual Rows'],loops:node['Actual Loops'],
      shared_reads:node['Shared Read Blocks'],temp_writes:node['Temp Written Blocks']});for(const child of node.Plans??[])visit(child);};
    visit(p.Plan);
    console.log(JSON.stringify({name,wall_ms:Math.round((performance.now()-t)*100)/100,planning_ms:p['Planning Time'],
      execution_ms:p['Execution Time'],result_rows:p.Plan.Plans?.[0]?.['Actual Rows'],nodes:nodes.slice(0,24)}));
  }
  await c.query('ROLLBACK');
}finally{await c.end();}
