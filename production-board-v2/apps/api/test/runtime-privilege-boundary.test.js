import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {localConfig,ownerDb} from '../src/config.js';
import {checkRuntimePrivilegeBoundary,assertAdminTarget} from '../src/database-identity.js';
import {migrate} from '../src/migrate.js';
import {seed} from '../src/seed.js';
// Frontera de privilegios del runtime tras TODAS las migraciones: migrate.js y seed.js la exigen antes
// de actuar, así que una tabla concedida por una migración y ausente de la lista bloquea cualquier
// migración o semilla posterior. La primera prueba solo hace consultas de catálogo en READ ONLY.
// Las que alteran privilegios exigen una base DESECHABLE PROPIA (perfil h021-review, opt-in
// INNOVATECH_H1_DISPOSABLE=1) y cada alteración se revierte con ROLLBACK. Nunca la base compartida.
const config=localConfig();
const EXPOSED='PERMISOS_INCOMPATIBLES: acceso runtime fuera de las tablas propias necesarias.';
const disposable=process.env.INNOVATECH_H1_DISPOSABLE==='1';

test('la frontera de privilegios acepta exactamente lo que conceden las migraciones aplicadas',async()=>{
 const owner=new pg.Pool(ownerDb(config));const c=await owner.connect();
 try {
  await c.query('BEGIN READ ONLY');
  const applied=(await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n;
  assert.ok(applied>=18,'base con la migración 018 aplicada');
  await checkRuntimePrivilegeBoundary(c);
 } finally {await c.query('ROLLBACK');c.release();await owner.end();}
});

test('H-1 en base desechable propia: instalación limpia, privilegios de 018 exactos y extras rechazados',{skip:!disposable},async t=>{
 assert.equal(config.profile,'h021-review','solo el perfil propio h021-review (55437)');
 const target={...config,db:{...config.db,database:'innovatech_alta_local_v2_test_h021_h1_'+randomUUID().replaceAll('-','').slice(0,8)}};
 assertAdminTarget(target);
 const admin=new pg.Pool(ownerDb(config));
 try {await admin.query(`CREATE DATABASE ${target.db.database} OWNER innovatech_owner`);} finally {await admin.end();}
 console.log('base desechable',target.db.database);
 const owner=new pg.Pool(ownerDb(target));t.after(()=>owner.end());

 await t.test('D instalación desde vacío: las 18 migraciones y la semilla terminan',async()=>{
  await migrate(target);await seed(target);
  const rows=(await owner.query('SELECT count(*)::int n,max(name) m FROM schema_migrations')).rows[0];
  assert.deepEqual(rows,{n:18,m:'018_resolution_intent_closures.sql'});
  assert.ok((await owner.query('SELECT count(*)::int n FROM user_identities')).rows[0].n>0,'semilla aplicada');
 });

 await t.test('B privilegios legítimos: el catálogo concede exactamente lo declarado en 018 y la frontera lo acepta',async()=>{
  // Oráculo independiente del producto: la sentencia GRANT del archivo de migración y el catálogo SQL estándar.
  const sql=await readFile(new URL('../migrations/018_resolution_intent_closures.sql',import.meta.url),'utf8');
  const declared=/GRANT\s+([A-Z,]+)\s+ON\s+public\.resolucion_intent_closures\s+TO\s+innovatech_api/.exec(sql)[1].split(',').sort();
  assert.deepEqual(declared,['INSERT','SELECT']);
  const actual=(await owner.query("SELECT privilege_type FROM information_schema.role_table_grants WHERE grantee='innovatech_api' AND table_schema='public' AND table_name='resolucion_intent_closures' ORDER BY 1")).rows.map(r=>r.privilege_type);
  assert.deepEqual(actual,declared);
  assert.equal((await owner.query("SELECT count(*)::int n FROM information_schema.column_privileges WHERE grantee='innovatech_api' AND table_name='resolucion_intent_closures' AND privilege_type NOT IN ('SELECT','INSERT')")).rows[0].n,0);
  const c=await owner.connect();
  try {await c.query('BEGIN READ ONLY');await checkRuntimePrivilegeBoundary(c);} finally {await c.query('ROLLBACK');c.release();}
 });

 // Cada extra se concede dentro de una transacción y se revierte; tras cada caso la frontera vuelve a aceptar.
 const extras=[
  ['UPDATE en la tabla de 018','GRANT UPDATE ON public.resolucion_intent_closures TO innovatech_api'],
  ['DELETE en la tabla de 018','GRANT DELETE ON public.resolucion_intent_closures TO innovatech_api'],
  ['TRUNCATE en la tabla de 018','GRANT TRUNCATE ON public.resolucion_intent_closures TO innovatech_api'],
  ['UPDATE de columna en la tabla de 018','GRANT UPDATE(reason) ON public.resolucion_intent_closures TO innovatech_api'],
  ['REFERENCES en la tabla de 018','GRANT REFERENCES ON public.resolucion_intent_closures TO innovatech_api'],
  ['TRIGGER en la tabla de 018','GRANT TRIGGER ON public.resolucion_intent_closures TO innovatech_api'],
  ['DELETE a PUBLIC en la tabla de 018','GRANT DELETE ON public.resolucion_intent_closures TO PUBLIC'],
  ['SELECT en una tabla no listada (general)','GRANT SELECT ON public.schema_migrations TO innovatech_api'],
  ['INSERT en una tabla no listada (general)','GRANT INSERT ON public.schema_migrations TO innovatech_api'],
  ['SELECT a PUBLIC en una tabla no listada (general)','GRANT SELECT ON public.schema_migrations TO PUBLIC'],
 ];
 // La comprobación general es por TABLA: una tabla de su lista tolera cualquier privilegio (observaciones O1/O2
 // en docs/evidence/aceptacion-piloto-final/h1, previas a H-1). Por eso aquí no se afirma lo contrario.
 for(const [name,grant] of extras) await t.test(`C rechaza el privilegio extra: ${name}`,async()=>{
  const c=await owner.connect();
  try {
   await c.query('BEGIN');await c.query(grant);
   await assert.rejects(checkRuntimePrivilegeBoundary(c),e=>e.message===EXPOSED);
  } finally {await c.query('ROLLBACK');c.release();}
  const k=await owner.connect();
  try {await k.query('BEGIN READ ONLY');await checkRuntimePrivilegeBoundary(k);} finally {await k.query('ROLLBACK');k.release();}
 });
});
