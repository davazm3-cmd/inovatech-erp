// Paridad exhaustiva de lectura puntual de Órdenes en clon anual desechable.
// Solo consulta SQL en una instantánea RR; omite el ordinal privado, que
// corresponde al conjunto y se reemplazaría por índice submitted_at/id.
import pg from 'pg';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_orders_point')throw new Error('Se requiere copia p6_orders_point del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const once=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const baseSource=once(/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const sqlTemplate=once(/const sourceQuery=\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();
const withoutOrdinal=r=>{const {__order_position,...rest}=r;return rest;};
const pctl=(values,p)=>values[Math.ceil(p*values.length)-1];
try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const valid=(await c.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok;
  assert.equal(valid,true);
  const sql=Function('baseSql','POR_DECIDIR_SQL','proyeccionD20',`return \`${sqlTemplate}\``)(baseSql,POR_DECIDIR_SQL,valid);
  const point=sql.replace('WHERE a.laboratory_id=$1 AND (','WHERE a.laboratory_id=$1 AND a.order_id=$5 AND (')
    .replace('WHERE o.laboratory_id=$1 AND (','WHERE o.laboratory_id=$1 AND o.id=$5 AND (');
  assert.notEqual(point,sql);
  assert.equal((point.match(/a\.order_id=\$5/g)??[]).length,1);
  assert.equal((point.match(/o\.id=\$5/g)??[]).length,1);
  const args=[lab,60,false,cfg.laboratoryTimezone];
  await c.query('SET LOCAL plan_cache_mode = force_generic_plan');
  const original=(await c.query({name:'p6_orders_full',text:sql,values:args})).rows;
  const noUp=(await c.query(`SELECT count(*)::int AS n FROM orders o WHERE o.laboratory_id=$1
    AND o.id=ANY($2::uuid[]) AND NOT EXISTS (SELECT 1 FROM production_units pu
      WHERE pu.laboratory_id=o.laboratory_id AND pu.order_id=o.id)`,[lab,original.map(x=>x.order_id)])).rows[0].n;
  const elapsed=[];let matched=0;
  for(const expected of original){
    const start=performance.now();
    const rows=(await c.query({name:'p6_orders_point',text:point,values:[...args,expected.order_id]})).rows;
    elapsed.push(performance.now()-start);
    assert.equal(rows.length,1);
    assert.deepStrictEqual(withoutOrdinal(rows[0]),withoutOrdinal(expected));
    matched++;
    if(matched%1000===0)console.log(JSON.stringify({progress:matched}));
  }
  elapsed.sort((a,b)=>a-b);
  console.log(JSON.stringify({source_rows:original.length,point_parity:matched,without_units:noUp,
    point_ms:{p50:+pctl(elapsed,.5).toFixed(2),p95:+pctl(elapsed,.95).toFixed(2),max:+elapsed.at(-1).toFixed(2),
      total:+elapsed.reduce((a,b)=>a+b,0).toFixed(2)}}));
  await c.query('ROLLBACK');
}finally{await c.end();}
