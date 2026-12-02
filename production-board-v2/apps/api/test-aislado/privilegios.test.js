import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../src/config.js';
import {checkRuntimePrivilegeBoundary,runtimePrivilegeDrift,assertAdminTarget,readMigrations} from '../src/database-identity.js';
import {RUNTIME_PRIVILEGES_BY_MIGRATION} from '../src/runtime-privileges.js';
import {migrate} from '../src/migrate.js';
import {seed} from '../src/seed.js';
import {dbConLaboratorio} from '../src/conexiones.js';

// Frontera y contrato de privilegios del runtime tras TODAS las migraciones. La lista esperada está escrita a mano en
// runtime-privileges.js a partir de los GRANT de las migraciones; aquí se valida el catálogo CONTRA esa lista (no contra
// sí mismo). Las alteraciones de privilegios ocurren en bases desechables propias, cada una en una transacción revertida
// con ROLLBACK, y solo en el clúster desechable de dev/compose.erp-aislado.yml (node dev/erp/pruebas-aisladas.mjs).
const config=cargarConfig();
if (config.environment!=='desarrollo' || config.db.port!==55441 || config.db.database!=='innovatech_erp_local') {
 throw new Error('Estas pruebas alteran privilegios: solo con node dev/erp/pruebas-aisladas.mjs (clúster desechable).');
}
const EXPOSED='PERMISOS_INCOMPATIBLES: acceso runtime fuera de las tablas propias necesarias.';
// Base desechable propia en el clúster desechable; se elimina al terminar la suite.
const creadas=[];
async function desechable(etiqueta) {
 const target={...config,db:{...config.db,database:`innovatech_erp_local_test_${etiqueta}_${randomUUID().replaceAll('-','').slice(0,8)}`}};
 assertAdminTarget(target);
 const admin=new pg.Pool(ownerDb(config));
 try {await admin.query(`CREATE DATABASE ${target.db.database} OWNER innovatech_owner`);} finally {await admin.end();}
 creadas.push(target.db.database);
 return target;
}
after(async()=>{
 const admin=new pg.Pool(ownerDb(config));
 try {for(const db of creadas) await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);} finally {await admin.end();}
});

test('la frontera de privilegios acepta exactamente lo que conceden las migraciones aplicadas',async()=>{
 const owner=new pg.Pool(ownerDb(config));const c=await owner.connect();
 try {
  await c.query('BEGIN READ ONLY');
  const applied=(await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n;
  assert.equal(applied,(await readMigrations()).length,'base con todas las migraciones aplicadas');
  await checkRuntimePrivilegeBoundary(c);
 } finally {await c.query('ROLLBACK');c.release();await owner.end();}
});

test('H-1 en base desechable propia: instalación limpia, privilegios de 018 exactos y extras rechazados',async t=>{
 const target=await desechable('h1');
 const owner=new pg.Pool(ownerDb(target));t.after(()=>owner.end());

 await t.test('D instalación desde vacío: todas las migraciones y la semilla terminan',async()=>{
  await migrate(target);await seed(target);
  const migraciones=await readMigrations();
  const rows=(await owner.query('SELECT count(*)::int n,max(name) m FROM schema_migrations')).rows[0];
  assert.deepEqual(rows,{n:migraciones.length,m:migraciones.at(-1).name});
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

test('sin tablas temporales para el runtime y toda función privilegiada busca pg_temp al final',async()=>{
 const runtime=new pg.Pool({...config.db,max:1});const owner=new pg.Pool(ownerDb(config));
 try {
  await assert.rejects(runtime.query('CREATE TEMP TABLE suplanta(i int)'),e=>e.code==='42501','el runtime no crea tablas temporales');
  const sinPgTemp=(await owner.query(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef AND NOT EXISTS(SELECT 1 FROM unnest(coalesce(p.proconfig,'{}')) c WHERE c ~ '^search_path=.*pg_temp$')
   ORDER BY 1`)).rows.map(r=>r.proname);
  assert.deepEqual(sinPgTemp,[],'funciones SECURITY DEFINER sin pg_temp al final del search_path');
  // El verificador lo exige: con TEMPORARY concedido de nuevo, la frontera se rechaza (transacción revertida).
  const c=await owner.connect();
  try {
   await c.query('BEGIN');
   await c.query(`GRANT TEMPORARY ON DATABASE ${config.db.database} TO PUBLIC`);
   await assert.rejects(checkRuntimePrivilegeBoundary(c),/el runtime puede crear tablas temporales/);
  } finally {await c.query('ROLLBACK');c.release();}
 } finally {await runtime.end();await owner.end();}
});

test('publish_recipe_version desde el runtime exige la autoridad del comando publicarReceta',async()=>{
 const runtime=new pg.Pool({...config.db,max:1});
 try {
  await assert.rejects(runtime.query('SELECT public.publish_recipe_version($1,$2,1,0,$3,$4,$5,NULL,$6::jsonb)',
   [LAB_ID,randomUUID(),randomUUID(),randomUUID(),'sin autoridad','[]']),e=>/^NO_AUTORIZADO/.test(e.message),'actor y operación inventados');
 } finally {await runtime.end();}
});

test('verificador reforzado en base desechable propia',async t=>{
 const target=await desechable('priv');
 const owner=new pg.Pool(ownerDb(target));t.after(()=>owner.end());
 const roleOid=async c=>(await c.query("SELECT oid FROM pg_roles WHERE rolname='innovatech_api'")).rows[0].oid;
 const inTx=async(sql,fn)=>{const c=await owner.connect();try {await c.query('BEGIN');for(const s of [].concat(sql))await c.query(s);return await fn(c);} finally {await c.query('ROLLBACK');c.release();}};
 const accepted=async()=>{const c=await owner.connect();try {await c.query('BEGIN READ ONLY');await checkRuntimePrivilegeBoundary(c);assert.deepEqual(await runtimePrivilegeDrift(c,await roleOid(c)),{extra:[],missing:[],triggers:[]});} finally {await c.query('ROLLBACK');c.release();}};

 await t.test('instalación desde cero (migración, comprobación final y semilla) y configuración legítima aceptada',async()=>{
  await migrate(target);await seed(target);
  assert.equal((await owner.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,(await readMigrations()).length);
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
  // Desde la 249 `users` tiene RLS: un runtime sin la variable de sesión no ve filas y el UPDATE no llegaría al disparador. El pool lleva
  // el laboratorio, como el de la API (`dbConLaboratorio`), para que lo que se compruebe siga siendo el disparador.
  const runtime=new pg.Pool(dbConLaboratorio(target.db,LAB_ID));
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

 await t.test('DV-1201-12: expected_balance de la custodia de efectivo no se actualiza con el rol runtime (privilegio y guarda de la 244)',async()=>{
  assert.equal((await owner.query("SELECT has_column_privilege('innovatech_api','public.logistics_cash_custody','expected_balance','UPDATE') x")).rows[0].x,false);
  assert.equal((await owner.query("SELECT has_column_privilege('innovatech_api','public.logistics_cash_custody','expected_balance','INSERT') x")).rows[0].x,true);
  const runtime=new pg.Pool(target.db);
  try {
   await assert.rejects(runtime.query("UPDATE public.logistics_cash_custody SET expected_balance=1 WHERE false"),e=>e.code==='42501'||/permission denied/.test(e.message));
  } finally {await runtime.end();}
  // La guarda también lo cubre para quien sí puede actualizar la tabla (el dueño no pasa por el privilegio): el cambio de la columna es una transición no permitida.
  assert.match((await owner.query("SELECT pg_get_functiondef('public.guard_logistics_cash()'::regprocedure) d")).rows[0].d,/NEW\.expected_balance[\s\S]*OLD\.expected_balance|NEW\.operation_id,NEW\.expected_balance/);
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
