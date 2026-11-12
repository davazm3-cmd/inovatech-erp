import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {cargarConfig, ownerDb, LAB_ID} from './config.js';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';
import {readdir} from 'node:fs/promises';
import {sembrarInventarioEjemplo} from './semillas/inventario-ejemplo.js';
import {TIPOS_CAPTURA} from '../../../shared/captura-catalogo.mjs';

// Perfil erp: datos SINTÉTICOS del tablero completo. Cada módulo aporta src/semillas/<NNN>_<modulo>.js con
// sembrar(client, config); se ejecutan en orden y en la MISMA transacción de inicialización. Solo la primera vez.
async function seedModules(c, config) {
 const dir=new URL('./semillas/',import.meta.url);
 const files=(await readdir(dir)).filter(f=>/^\d{3}_[a-z0-9_]+\.js$/.test(f)).sort();
 for(const file of files) {
  const mod=await import(new URL(file,dir).href);
  if(typeof mod.sembrar!=='function') throw new Error(`Semilla sin sembrar(): ${file}`);
  await mod.sembrar(c,config);
  console.log(`Semilla ${file} aplicada.`);
 }
}
export async function seed(config = cargarConfig()) {
if(config.environment!=='desarrollo') throw new Error('La semilla de ejemplo es solo de desarrollo; una instalación real usa npm run instalar.');
// El laboratorio de ejemplo tiene id fijo: las pruebas y los recorridos lo conocen.
config=Object.freeze({...config,labId:config.labId??LAB_ID});
assertAdminTarget(config);
const migrations=await readMigrations();
const pool=new pg.Pool(ownerDb(config));
let c;
const subjects=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const dentists=['dddddddd-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000002'];
try {
 c=await pool.connect();
 await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock(7130301)');
 const identity=await checkDatabaseIdentity(c,config,migrations);
 if(identity.applied!==migrations.length) throw new Error('HISTORIAL_INCOMPATIBLE: migraciones propias pendientes antes de sembrar.');
 await checkRuntimePrivilegeBoundary(c);
 await c.query("INSERT INTO laboratory_context(id,environment) VALUES($1,'desarrollo') ON CONFLICT DO NOTHING",[config.labId]);
 const lab=await c.query('SELECT id,environment FROM laboratory_context');
 if(lab.rows[0]?.id!==config.labId || lab.rows[0]?.environment!=='desarrollo') throw new Error('Los datos de ejemplo solo se siembran en un laboratorio de desarrollo');
 // Seed is initialization only: never restore revoked grants, links, catalog or configuration.
 const exists=await c.query('SELECT 1 FROM users WHERE laboratory_id=$1',[config.labId]);
 if(exists.rowCount) { console.log('Seed ya inicializado: sin sobrescribir permisos/configuración.'); }
 else {
  for(let i=0;i<dentists.length;i++) await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,dentists[i],`Dentista ${i===0?'A':'B'} SINTÉTICO`]);
  for(let i=0;i<subjects.length;i++) {
   const id=randomUUID();
   await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,['Dentista A SINTÉTICO','Dentista B SINTÉTICO','Capturista SINTÉTICO','Sin vínculo SINTÉTICO'][i]]);
   await c.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)',[config.labId,id,config.issuer,subjects[i]]);
   if(i<2) await c.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[config.labId,id,dentists[i]]);
   for(const permission of ['ordenes.crear','ordenes.leer']) {
    if(i===2) for(const dentist of dentists) await c.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),config.labId,id,permission,'dentista',dentist]);
    else await c.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),config.labId,id,permission,'solicitante_vinculado']);
   }
  }
  for(const category of TIPOS_CAPTURA) {
   const id=randomUUID();
   await c.query('INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,$3)',[config.labId,id,category]);
   await c.query('INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,$4,$5,true)',[config.labId,id,`${category} · EJEMPLO SINTÉTICO`,'unidad_sintetica','sin-detalles-v1']);
  }
  // Variantes dentales de ejemplo (contrato dental-v1).
  for(const [id,category,name,schema] of [
   ['d0310000-0000-4000-8000-000000000001','fija','Puente fijo · ensayo dental','dental-v1/bridge'],
   ['d0310000-0000-4000-8000-000000000002','removible','Prótesis total superior convencional · ensayo dental','dental-v1/total'],
   ['d0310000-0000-4000-8000-000000000003','fija','Coronas · soportes mixtos · ensayo dental','dental-v1/mixed'],
  ]) {
   await c.query('INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,$3)',[config.labId,id,category]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'conjunto_sintetico',$4,true)",[config.labId,id,name,schema]);
  }
  await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason) VALUES($1,1,'orden_completa','Inicialización del entorno de desarrollo')",[config.labId]);
  await c.query('INSERT INTO incorporation_config VALUES($1,1)',[config.labId]);
  // Almacén, artículos, lotes, recepciones iniciales y recetas de ejemplo. La semilla de los módulos (src/semillas) escribe
  // una historia de ~210 días: la existencia inicial es su primer hecho, no el de hoy.
  await sembrarInventarioEjemplo(c,config.labId,new Date(Date.now()-210*86400000).toISOString());
  console.log('Datos de ejemplo del entorno de desarrollo inicializados.');
  await seedModules(c,config);
 }
 await c.query('COMMIT');
 // Tras la carga masiva, estadísticas frescas: sin ellas el planificador trata las tablas como vacías y consultas con
 // muchas uniones (p. ej. la búsqueda de /produccion/eventos) llegaban al statement_timeout hasta que pasaba el autoanalyze.
 await c.query('ANALYZE');
} catch(e) {if(c) await c.query('ROLLBACK');throw e;} finally {c?.release();await pool.end();}
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await seed();
