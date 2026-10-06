import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {localConfig, ownerDb} from './config.js';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';
import {readdir} from 'node:fs/promises';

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
export async function seed(config = localConfig()) {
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
 await c.query('INSERT INTO laboratory_context(id,synthetic) VALUES($1,true) ON CONFLICT DO NOTHING',[config.labId]);
 const lab=await c.query('SELECT id,synthetic FROM laboratory_context');
 if(lab.rows[0]?.id!==config.labId || !lab.rows[0]?.synthetic) throw new Error('Contexto local incompatible');
 // Seed is initialization only: never restore revoked grants, links, catalog or configuration.
 const exists=await c.query('SELECT 1 FROM users WHERE laboratory_id=$1',[config.labId]);
 if(exists.rowCount) { console.log('Seed ya inicializado: sin sobrescribir permisos/configuración.'); }
 else {
  for(const code of ['ordenes.crear','ordenes.leer']) await c.query('INSERT INTO permissions(code) VALUES($1)',[code]);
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
  for(const category of ['fija','removible','implante','ortodoncia','guardas','servicios']) {
   const id=randomUUID();
   await c.query('INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,$3)',[config.labId,id,category]);
   await c.query('INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,$4,$5,true)',[config.labId,id,`${category} · EJEMPLO SINTÉTICO`,'unidad_sintetica','synthetic-v1']);
  }
  // Fresh databases run migrations before the laboratory row exists.
  // Existing databases get these additive entries from migration 005 instead.
  for(const [id,category,name,schema] of [
   ['d0310000-0000-4000-8000-000000000001','fija','Puente fijo · ensayo dental','dental-v1/bridge'],
   ['d0310000-0000-4000-8000-000000000002','removible','Prótesis total superior convencional · ensayo dental','dental-v1/total'],
   ['d0310000-0000-4000-8000-000000000003','fija','Coronas · soportes mixtos · ensayo dental','dental-v1/mixed'],
  ]) {
   await c.query('INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,$3)',[config.labId,id,category]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'conjunto_sintetico',$4,true)",[config.labId,id,name,schema]);
  }
  await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason) VALUES($1,1,'orden_completa','Inicialización explícita del ensayo sintético')",[config.labId]);
  await c.query('INSERT INTO incorporation_config VALUES($1,1)',[config.labId]);
  // 006/044: synthetic warehouse, SKUs, lots, initial receptions and recipes (owner-only SQL function). The erp profile
  // builds a ~210-day synthetic history (src/semillas): its initial stock is the first fact of that history, not today's.
  await c.query('SELECT seed_synthetic_inventory($1,$2::timestamptz)',[config.labId,config.profile==='erp'?new Date(Date.now()-210*86400000).toISOString():null]);
  console.log('Identidades vinculadas por issuer/subject, permisos y catálogo SINTÉTICOS inicializados.');
  if(config.profile==='erp') await seedModules(c,config);
 }
 await c.query('COMMIT');
} catch(e) {if(c) await c.query('ROLLBACK');throw e;} finally {c?.release();await pool.end();}
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await seed();
