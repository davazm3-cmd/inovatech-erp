// Reproduce el plan de version-cache.sql exclusivamente en el clon desechable.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {config} from '../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from '../../dev/erp/volumen/comun.mjs';

const output=process.argv[2];
if(!output?.startsWith('/private/tmp/')||config.environment!=='desarrollo'||
  config.db.port!==55465||config.db.database!=='innovatech_erp_local_test_p6_can_evidence'||
  process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009')
  throw Error('Solo clon sintético p6_can_evidence; resultado nuevo bajo /private/tmp');

const sql=readFileSync(fileURLToPath(new URL('./version-cache.sql',import.meta.url)),'utf8').trim().replace(/;$/,'');
const client=new pg.Client(config.db);
await client.connect();
try{
  await exigirBaseDePrueba(client,config.db.database);
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const plan=(await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+sql,[config.labId])).rows[0]['QUERY PLAN'][0];
  await client.query('COMMIT');
  writeFileSync(output,JSON.stringify({environment:{pg:(await client.query('SHOW server_version')).rows[0].server_version,
    pool_max:config.db.max},plan},null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({planning_ms:plan['Planning Time'],execution_ms:plan['Execution Time'],output}));
}finally{await client.end();}
