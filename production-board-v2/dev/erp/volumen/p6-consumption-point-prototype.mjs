// Perfil de fuentes puntuales de Consumo en clon anual aislado. Sin cambios de producto.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_consumption_point')throw new Error('Se requiere copia p6_consumption_point del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/inventarios/operaciones.js',import.meta.url),'utf8');
const one=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const unitTemplate=one(/const units = \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'unidades');
const materialTemplate=one(/const calculo = workIds\.length \? \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'materiales');
const render=(template,names,values)=>Function(...names,`return \`${template}\``)(...values);
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();
const timed=async(sql,args)=>{const t=performance.now(),rows=(await c.query(sql,args)).rows;return {rows,ms:+(performance.now()-t).toFixed(2)};};
const explain=async(sql,args)=>{const p=(await c.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`,args)).rows[0]['QUERY PLAN'][0];
  return {execution_ms:p['Execution Time'],shared_hit:p.Plan['Shared Hit Blocks'],shared_read:p.Plan['Shared Read Blocks'],
    temp_read:p.Plan['Temp Read Blocks'],temp_write:p.Plan['Temp Written Blocks']};};
try{
  const mark=(await c.query(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const valid=(await c.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok;
  assert.equal(valid,true);
  const unitSql=render(unitTemplate,['isoText','estadoMaterialesSql','proyeccionD20'],[isoText,estadoMaterialesSql,valid]);
  const unitPoint=unitSql.replace('WHERE pu.laboratory_id=$1 AND (','WHERE pu.laboratory_id=$1 AND pu.id=$5 AND (');
  assert.equal((unitPoint.match(/pu\.id=\$5/g)??[]).length,1);
  const unitArgs=[lab,'activas',30,null];
  const units=await timed(unitSql,unitArgs);
  const workIds=[...new Set(units.rows.map(x=>x.work_id))];
  assert.ok(units.rows.length>0 && workIds.length>0);
  const targetUnit=units.rows[0];
  const unitOne=await timed(unitPoint,[...unitArgs,targetUnit.id]);
  assert.equal(unitOne.rows.length,1);
  assert.deepStrictEqual(unitOne.rows[0],targetUnit);
  const unitPlan=await explain(unitPoint,[...unitArgs,targetUnit.id]);
  const method='promedio_ponderado';
  const materialSql=render(materialTemplate,['metodo'],[method]);
  const all=await timed(materialSql,[lab,workIds,method]);
  assert.equal(all.rows.length,1);
  const targetWork=all.rows[0].mats[0]?.work_id??targetUnit.work_id;
  const oneWork=await timed(materialSql,[lab,[targetWork],method]);
  const materialPlan=await explain(materialSql,[lab,[targetWork],method]);
  const expectedMats=all.rows[0].mats.filter(x=>x.work_id===targetWork);
  const expectedCost=all.rows[0].costos.filter(x=>x.work_id===targetWork);
  assert.deepStrictEqual(oneWork.rows[0].mats,expectedMats);
  assert.deepStrictEqual(oneWork.rows[0].costos,expectedCost);
  console.log(JSON.stringify({units:units.rows.length,works:workIds.length,material_rows:all.rows[0].mats.length,
    unit_full_ms:units.ms,unit_point_ms:unitOne.ms,unit_point_plan:unitPlan,
    material_full_ms:all.ms,material_point_ms:oneWork.ms,material_point_plan:materialPlan,
    unit_parity:true,material_and_work_cost_parity:true,method,projection_valid:valid}));
  await c.query('ROLLBACK');
}finally{await c.query('ROLLBACK').catch(()=>{});await c.end();}
