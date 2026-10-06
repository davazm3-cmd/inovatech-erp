import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {localConfig,ownerDb} from '../src/config.js';
import {checkRuntimePrivilegeBoundary,runtimePrivilegeDrift,assertAdminTarget,readMigrations} from '../src/database-identity.js';
import {RUNTIME_PRIVILEGES_BY_MIGRATION} from '../src/runtime-privileges.js';
import {migrate} from '../src/migrate.js';
import {seed} from '../src/seed.js';
// Contrato explícito de privilegios del runtime. La lista esperada está escrita a mano en runtime-privileges.js
// a partir de los GRANT de las migraciones; aquí se valida el catálogo CONTRA esa lista (no contra sí mismo).
// Las alteraciones de privilegios solo ocurren en una base DESECHABLE PROPIA (perfil h021-review, opt-in
// INNOVATECH_H1_DISPOSABLE=1), cada una en una transacción revertida con ROLLBACK.
const config=localConfig();
const disposable=process.env.INNOVATECH_H1_DISPOSABLE==='1';

test('el contrato solo nombra migraciones existentes',async()=>{
 const names=new Set((await readMigrations()).map(m=>m.name));
 for(const key of Object.keys(RUNTIME_PRIVILEGES_BY_MIGRATION)) assert.ok(names.has(key),`migración inexistente en el contrato: ${key}`);
});

test('base actual: sin privilegios extra ni ausentes y disparadores de protección activos (solo lectura)',async()=>{
 const owner=new pg.Pool(ownerDb(config));const c=await owner.connect();
 try {
  await c.query('BEGIN READ ONLY');
  const role=(await c.query("SELECT oid FROM pg_roles WHERE rolname='innovatech_api'")).rows[0];
  assert.deepEqual(await runtimePrivilegeDrift(c,role.oid),{extra:[],missing:[],triggers:[]});
  await checkRuntimePrivilegeBoundary(c);
 } finally {await c.query('ROLLBACK');c.release();await owner.end();}
});

test('verificador reforzado en base desechable propia',{skip:!disposable},async t=>{
 assert.equal(config.profile,'h021-review','solo el perfil propio h021-review (55437)');
 const target={...config,db:{...config.db,database:'innovatech_alta_local_v2_test_h021_priv_'+randomUUID().replaceAll('-','').slice(0,8)}};
 assertAdminTarget(target);
 const admin=new pg.Pool(ownerDb(config));
 try {await admin.query(`CREATE DATABASE ${target.db.database} OWNER innovatech_owner`);} finally {await admin.end();}
 console.log('base desechable',target.db.database);
 const owner=new pg.Pool(ownerDb(target));t.after(()=>owner.end());
 const roleOid=async c=>(await c.query("SELECT oid FROM pg_roles WHERE rolname='innovatech_api'")).rows[0].oid;
 const inTx=async(sql,fn)=>{const c=await owner.connect();try {await c.query('BEGIN');for(const s of [].concat(sql))await c.query(s);return await fn(c);} finally {await c.query('ROLLBACK');c.release();}};
 const accepted=async()=>{const c=await owner.connect();try {await c.query('BEGIN READ ONLY');await checkRuntimePrivilegeBoundary(c);assert.deepEqual(await runtimePrivilegeDrift(c,await roleOid(c)),{extra:[],missing:[],triggers:[]});} finally {await c.query('ROLLBACK');c.release();}};

 await t.test('instalación desde cero (migración, comprobación final y semilla) y configuración legítima aceptada',async()=>{
  await migrate(target);await seed(target);
  assert.equal((await owner.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,18);
  await accepted();
 });

 const extras=[
  ['DELETE en cierres de surtido (O1)','GRANT DELETE ON public.surtido_intent_closures TO innovatech_api','surtido_intent_closures:DELETE'],
  ['DELETE en cierres de recepción (O1)','GRANT DELETE ON public.recepcion_intent_closures TO innovatech_api','recepcion_intent_closures:DELETE'],
  ['INSERT en event_resolutions (O2)','GRANT INSERT ON public.event_resolutions TO innovatech_api','event_resolutions:INSERT'],
  ['UPDATE en resume_audit (O2)','GRANT UPDATE ON public.resume_audit TO innovatech_api','resume_audit:UPDATE'],
  ['TRUNCATE en sessions','GRANT TRUNCATE ON public.sessions TO innovatech_api','sessions:TRUNCATE'],
  ['REFERENCES en orders','GRANT REFERENCES ON public.orders TO innovatech_api','orders:REFERENCES'],
  ['UPDATE de una columna no declarada','GRANT UPDATE(order_id) ON public.business_events TO innovatech_api','business_events.order_id:UPDATE'],
  ['INSERT de una columna no declarada','GRANT INSERT(created_at) ON public.stock_lots TO innovatech_api','stock_lots.created_at:INSERT'],
  ['DELETE a PUBLIC','GRANT DELETE ON public.works TO PUBLIC','works:DELETE'],
 ];
 for(const [name,grant,item] of extras) await t.test(`concesión extra rechazada: ${name}`,async()=>{
  await inTx(grant,async c=>{
   assert.ok((await runtimePrivilegeDrift(c,await roleOid(c))).extra.includes(item),item);
   await assert.rejects(checkRuntimePrivilegeBoundary(c),/PERMISOS_INCOMPATIBLES: /);
  });
  await accepted();
 });

 await t.test('concesión heredada de otro rol: rechazada por pertenencia y detectada como extra',async()=>{
  const r='innovatech_prueba_herencia_'+randomUUID().replaceAll('-','').slice(0,8);
  await inTx([`CREATE ROLE ${r} NOLOGIN`,`GRANT DELETE ON public.orders TO ${r}`,`GRANT ${r} TO innovatech_api`],async c=>{
   assert.ok((await runtimePrivilegeDrift(c,await roleOid(c))).extra.includes('orders:DELETE'));
   await assert.rejects(checkRuntimePrivilegeBoundary(c),/PERMISOS_INCOMPATIBLES/);
  });
  assert.equal((await owner.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[r])).rows[0].n,0,'rol revertido');
  await accepted();
 });

 const missing=[
  ['SELECT de tabla','REVOKE SELECT ON public.orders FROM innovatech_api','orders:SELECT'],
  ['INSERT de 018','REVOKE INSERT ON public.resolucion_intent_closures FROM innovatech_api','resolucion_intent_closures:INSERT'],
  ['UPDATE de columna','REVOKE UPDATE(result) ON public.manual_payment_grant_operations FROM innovatech_api','manual_payment_grant_operations.result:UPDATE'],
  ['INSERT de columna de 016','REVOKE INSERT(expires_at) ON public.stock_lots FROM innovatech_api','stock_lots.expires_at:INSERT'],
 ];
 for(const [name,revoke,item] of missing) await t.test(`privilegio legítimo ausente detectado: ${name}`,async()=>{
  await inTx(revoke,async c=>{
   assert.ok((await runtimePrivilegeDrift(c,await roleOid(c))).missing.includes(item),item);
   await assert.rejects(checkRuntimePrivilegeBoundary(c),/PERMISOS_INCOMPATIBLES: privilegio runtime declarado ausente/);
  });
  await accepted();
 });

 await t.test('UPDATE nominal: el privilegio existe, el disparador impide el cambio y su ausencia se detecta',async()=>{
  const runtime=new pg.Pool(target.db);
  try {
   assert.equal((await owner.query("SELECT has_table_privilege('innovatech_api','public.users','UPDATE') x")).rows[0].x,true);
   const before=(await owner.query('SELECT id,display_name FROM users ORDER BY id LIMIT 1')).rows[0];
   await assert.rejects(runtime.query('UPDATE users SET display_name=$2 WHERE id=$1',[before.id,'ALTERADO']),e=>/runtime cannot edit/.test(e.message));
   assert.deepEqual((await owner.query('SELECT id,display_name FROM users WHERE id=$1',[before.id])).rows[0],before,'otra conexión: sin cambios');
  } finally {await runtime.end();}
  for(const [sql,item] of [['ALTER TABLE public.users DISABLE TRIGGER deny_runtime_update','users:deny_runtime_update'],['DROP TRIGGER deny_runtime_update ON public.customers','customers:deny_runtime_update'],['DROP TRIGGER restrict_manual_grant ON public.order_context_grants','order_context_grants:restrict_manual_grant']])
   await inTx(sql,async c=>{
    assert.deepEqual((await runtimePrivilegeDrift(c,await roleOid(c))).triggers,[item]);
    await assert.rejects(checkRuntimePrivilegeBoundary(c),/PERMISOS_INCOMPATIBLES: disparador de protección ausente o deshabilitado/);
   });
  await accepted();
 });

 await t.test('nueva ejecución sobre la base ya migrada: migrador y semilla sin cambiar el historial',async()=>{
  const hist=async()=>(await owner.query('SELECT name,sha256,applied_at FROM schema_migrations ORDER BY name')).rows;
  const before=await hist();
  await migrate(target);await seed(target);
  assert.deepEqual(await hist(),before);
  await accepted();
 });

 await t.test('el migrador se niega a actuar si ya existe una concesión extra',async()=>{
  const c=await owner.connect();
  try {await c.query('GRANT DELETE ON public.surtido_intent_closures TO innovatech_api');
   await assert.rejects(migrate(target),/PERMISOS_INCOMPATIBLES: privilegio runtime no declarado: surtido_intent_closures:DELETE/);
  } finally {await c.query('REVOKE DELETE ON public.surtido_intent_closures FROM innovatech_api');c.release();}
  await accepted();
 });
});
