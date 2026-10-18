// Lectura del original conservado por el arnés: contrasta avisos antes del reparto.
// No copia ni modifica datos; siempre se ejecuta como hijo de entorno-prueba.
import pg from 'pg';
import {writeFileSync} from 'node:fs';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {resolverLaboratorio} from '../../../apps/api/src/laboratorio.js';
import {checkDatabaseIdentity,readMigrations} from '../../../apps/api/src/database-identity.js';
import {auditarInventario} from '../../../apps/api/src/dominio/consistencia-inventario.js';
import {exigirBaseDePrueba} from './comun.mjs';
let cfg=cargarConfig();const source=process.argv[2],output=process.argv[3];
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(source??'')||!output)throw new Error('Solo evidencia sintética del arnés en la instancia exclusiva');
const own=new pg.Client(ownerDb(cfg));await own.connect();
try{await exigirBaseDePrueba(own,cfg.db.database);}finally{await own.end();}
cfg={...cfg,db:{...cfg.db,database:source}};
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();
try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await exigirBaseDePrueba(c,source);await checkDatabaseIdentity(c,cfg,await readMigrations());cfg=await resolverLaboratorio(c,cfg);
  const report=process.argv.includes('--solo-almacenamiento')?{ok:null,checks:[],auditoria:'no_ejecutada'}:await auditarInventario(c,cfg);
  report.almacenamiento=(await c.query(`SELECT c.relname AS tabla,c.reltuples::bigint AS filas_estimadas,
    pg_relation_size(c.oid)::text AS bytes_heap,pg_total_relation_size(c.oid)::text AS bytes_totales,
    s.n_live_tup::text AS vivas_estimadas,s.n_dead_tup::text AS muertas_estimadas
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid
    WHERE n.nspname='public' AND c.relname=ANY($1::text[]) ORDER BY c.relname`,[['health_production_facts','health_material_facts','health_custody_delivery',
    'health_custody_consumption','production_unit_events','production_units','stock_movements','stock_reservations','orders','operations']])).rows;
  await c.query('COMMIT');writeFileSync(output,JSON.stringify({base:source,solo_lectura:true,...report},null,2),{mode:0o600});
  console.log(JSON.stringify({auditoria:report.auditoria??'ejecutada',checks:report.checks.map(x=>({codigo:x.code,nivel:x.level,fallos:x.failures})),almacenamiento:report.almacenamiento}));
  if(report.ok===false)process.exitCode=1;
}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}
