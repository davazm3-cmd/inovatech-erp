// Extrae las plantillas SQL del SHA bajo prueba para medir el productor completo
// en una copia anual del arnés. No imprime parámetros, identificadores ni filas.
import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_oc_full')throw new Error('Se requiere copia p6_oc_full del arnés');
const sourceOrders=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const sourceConsumption=await readFile(new URL('../../../apps/api/src/modulos/inventarios/operaciones.js',import.meta.url),'utf8');
function one(source,regexp,label){
  const matches=[...source.matchAll(regexp)];
  if(matches.length!==1)throw new Error(`Plantilla ${label} no unívoca: ${matches.length}`);
  return matches[0][1];
}
const baseSource=one(sourceOrders,/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const orderTemplate=one(sourceOrders,/const sourceQuery=\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes completo');
const unitTemplate=one(sourceConsumption,/queryMeasured\('unidades_sql',`([\s\S]*?)`, \[config\.labId/g,'Consumo unidades');
const materialTemplate=one(sourceConsumption,/queryMeasured\('materiales_sql',`([\s\S]*?)`, \[config\.labId/g,'Consumo materiales');
const lotsTemplate=one(sourceConsumption,/queryMeasured\('lotes_sql',`([\s\S]*?)`, \[config\.labId/g,'Consumo lotes');
const render=(template,names,values)=>Function(...names,`return \`${template}\``)(...values);
const c=new pg.Client({...ownerDb(cfg),statement_timeout:90000});
await c.connect();
function planSummary(plan){
  const nodes=[];
  function visit(node){nodes.push({type:node['Node Type'],relation:node['Relation Name'],actual_ms:node['Actual Total Time'],
    rows:node['Actual Rows'],loops:node['Actual Loops'],temp_read:node['Temp Read Blocks'],temp_write:node['Temp Written Blocks'],
    sort:node['Sort Method'],disk_kb:node['Sort Space Type']==='Disk'?node['Sort Space Used']:undefined});
    for(const x of node.Plans??[])visit(x);
  }visit(plan.Plan);
  return {execution_ms:plan['Execution Time'],planning_ms:plan['Planning Time'],shared_read:plan.Plan['Shared Read Blocks'],
    temp_read:plan.Plan['Temp Read Blocks'],temp_write:plan.Plan['Temp Written Blocks'],top_nodes:nodes.sort((a,b)=>(b.actual_ms??0)*(b.loops??1)-(a.actual_ms??0)*(a.loops??1)).slice(0,5)};
}
async function profile(name,sql,params){
  const e=await c.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`,params);
  const p=planSummary(e.rows[0]['QUERY PLAN'][0]);
  const before=process.memoryUsage(),start=performance.now();
  const result=await c.query(sql,params),node_ms=performance.now()-start;
  const after=process.memoryUsage();
  console.log(JSON.stringify({name,plan:p,node_ms:+node_ms.toFixed(2),rows:result.rows.length,
    result_json_bytes:Buffer.byteLength(JSON.stringify(result.rows)),heap_delta:after.heapUsed-before.heapUsed}));
  return result.rows;
}
try{
  await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const tz=cfg.laboratoryTimezone;
  const materialValid=(await c.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok;
  const q={dias_historial:60,cobranza:'all'};
  const orderSql=render(orderTemplate,['baseSql','POR_DECIDIR_SQL','proyeccionD20'],[baseSql,POR_DECIDIR_SQL,materialValid]);
  await c.query('SET LOCAL plan_cache_mode = force_generic_plan');
  const canonical=await profile('orders_control_a1',orderSql,[lab,q.dias_historial,false,tz]);
  const joinBefore='LEFT JOIN health_material_facts hf ON (hf.laboratory_id,hf.work_id,hf.sku_id)=(sr.laboratory_id,sr.work_id,sr.sku_id)';
  if(orderSql.split(joinBefore).length!==2)throw new Error('Unión D20 de Órdenes incompatible');
  const candidate=orderSql.replace('WITH corte_ordenes AS MATERIALIZED (',`WITH corte_material_facts AS MATERIALIZED (
    SELECT laboratory_id,work_id,sku_id,pending FROM health_material_facts WHERE laboratory_id=$1),
    corte_ordenes AS MATERIALIZED (`).replace(joinBefore,
    'LEFT JOIN corte_material_facts hf ON (hf.laboratory_id,hf.work_id,hf.sku_id)=(sr.laboratory_id,sr.work_id,sr.sku_id)');
  const alternative=await profile('orders_candidate_b',candidate,[lab,q.dias_historial,false,tz]);
  const control2=await profile('orders_control_a2',orderSql,[lab,q.dias_historial,false,tz]);
  const candidate2=orderSql.replace('corte_materiales AS MATERIALIZED (',`corte_material_facts AS MATERIALIZED (
    SELECT hf.laboratory_id,hf.work_id,hf.sku_id,hf.pending FROM health_material_facts hf
    WHERE hf.laboratory_id=$1 AND EXISTS (SELECT 1 FROM stock_reservations sr
      JOIN corte_ordenes co ON co.order_id=sr.order_id
      WHERE sr.laboratory_id=$1 AND sr.work_id=hf.work_id AND sr.sku_id=hf.sku_id
        AND sr.status<>'cancelada' AND co.delivered_at IS NULL AND co.cancelled_at IS NULL)),
    corte_materiales AS MATERIALIZED (`).replace(joinBefore,
    'LEFT JOIN corte_material_facts hf ON (hf.laboratory_id,hf.work_id,hf.sku_id)=(sr.laboratory_id,sr.work_id,sr.sku_id)');
  const alternative2=await profile('orders_candidate_c',candidate2,[lab,q.dias_historial,false,tz]);
  const control3=await profile('orders_control_a3',orderSql,[lab,q.dias_historial,false,tz]);
  const normalized=rows=>JSON.stringify([...rows].sort((a,b)=>BigInt(a.__order_position)<BigInt(b.__order_position)?-1:1));
  console.log(JSON.stringify({orders_parity_b:normalized(canonical)===normalized(alternative)&&normalized(control2)===normalized(alternative),
    orders_parity_c:normalized(canonical)===normalized(alternative2)&&normalized(control3)===normalized(alternative2)}));
  await c.query('SET LOCAL plan_cache_mode TO DEFAULT');
  if(!process.argv.includes('--solo-ordenes')){
  const unitSql=render(unitTemplate,['isoText','estadoMaterialesSql','proyeccionD20'],[isoText,estadoMaterialesSql,materialValid]);
  const units=await profile('consumption_units',unitSql,[lab,'activas',30,null]);
  const workIds=[...new Set(units.map(u=>u.work_id))];
  const method='promedio_ponderado';
  const materialSql=render(materialTemplate,['metodo'],[method]);
  await profile('consumption_materials',materialSql,[lab,workIds,method]);
  await profile('consumption_lots',render(lotsTemplate,[],[]),[lab,workIds]);
  console.log(JSON.stringify({works:workIds.length,projection_material_valid:materialValid}));
  }
  await c.query('ROLLBACK');
}finally{await c.end();}
