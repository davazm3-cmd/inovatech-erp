// Diagnóstico exclusivo del arnés, consultas canónicas y sus planes; no acredita latencia HTTP.
import pg from 'pg';
import {writeFileSync} from 'node:fs';
import {owner,config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {rentabilidadOrdenes,costoCanceladas,costoPosteriorCanceladas} from '../../../apps/api/src/dominio/rentabilidad.js';
import {poolRuntime} from '../../../apps/api/src/conexiones.js';
await exigirBaseDePrueba(owner,config.db.database);
const runtime=poolRuntime(config),c=await runtime.connect(),report=[];
try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await c.query("SET LOCAL statement_timeout='120s'");
  const {hoy,desde}=(await c.query("SELECT (now() AT TIME ZONE $1)::date::text AS hoy,((now() AT TIME ZONE $1)::date-29)::text AS desde",[config.laboratoryTimezone])).rows[0];
  const vis={material:true,metodo:'promedio_ponderado',mano_obra:true};
  const options={lab:config.labId,tz:config.laboratoryTimezone,desde,hasta:hoy,vis};
  for(const fn of [rentabilidadOrdenes,costoCanceladas,costoPosteriorCanceladas]){
    const wrapper={async query(sql,params){const plan=(await c.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`,params)).rows[0]['QUERY PLAN'];
      report.push({funcion:fn.name,sql,plan});return c.query(sql,params);}};
    await fn(wrapper,options);
  }
}finally{await c.query('ROLLBACK');c.release();await runtime.end();await owner.end();}
writeFileSync(process.argv[2],JSON.stringify(report,null,2),{mode:0o600});
