// Neutraliza únicamente el espacio vacío introducido por el backdate masivo del
// arnés. No es mantenimiento de producción. Ejecutar con escritores detenidos.
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {resolverLaboratorio} from '../../../apps/api/src/laboratorio.js';
import {checkDatabaseIdentity,readMigrations} from '../../../apps/api/src/database-identity.js';
import {exigirBaseDePrueba} from './comun.mjs';
let cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(cfg.db.database))throw new Error('Solo una copia sintética del arnés en la instancia exclusiva');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:0});await c.connect();
try{
  await exigirBaseDePrueba(c,cfg.db.database);await checkDatabaseIdentity(c,cfg,await readMigrations());cfg=await resolverLaboratorio(c,cfg);
  const {otros}=(await c.query('SELECT count(*)::int AS otros FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type=\'client backend\'')).rows[0];
  if(otros)throw new Error('Detener los escritores y lectores de esta copia antes de compactarla');
  const start=performance.now();await c.query('VACUUM FULL ANALYZE');
  // La reescritura cambia relfilenode: la guardia rechaza el fingerprint anterior.
  // Reconstruir con las funciones del propietario y comprobar la validez nueva.
  await c.query('BEGIN');
  try{await c.query('SELECT health_production_rebuild(),health_custody_rebuild(),health_material_rebuild()');await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK');throw e;}
  await c.query('VACUUM ANALYZE');
  const valid=(await c.query('SELECT health_production_valid($1) AS produccion,health_custody_valid($1) AS custodia,health_material_valid($1) AS materiales',[cfg.labId])).rows[0];
  if(!Object.values(valid).every(Boolean))throw new Error('Proyecciones sin prueba de validez después de compactar');
  console.log(JSON.stringify({base:cfg.db.database,preparacion:'compactación del bloat del reparto sintético',ms:performance.now()-start,proyecciones:valid}));
}finally{await c.end();}
