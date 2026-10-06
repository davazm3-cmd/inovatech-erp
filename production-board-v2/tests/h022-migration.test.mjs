import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {readMigrations,initializeIdentity,assertAdminTarget} from '../apps/api/src/database-identity.js';
import {migrate} from '../apps/api/src/migrate.js';

test('H02.2 migration adds administration without granting old contexts or changing their identity',{skip:process.env.H022_MIGRATION_TEST!=='1'},async()=>{
 const base=localConfig();assert.equal(base.profile,'h022');assert.equal(base.db.port,55439);
 const database='innovatech_alta_local_v2_test_h022_upgrade_'+randomUUID().slice(0,8);
 const config={...base,db:{...base.db,database}};assertAdminTarget(config);
 const admin=new pg.Pool(ownerDb(base));await admin.query(`CREATE DATABASE "${database}" OWNER innovatech_owner`);await admin.end();
 const db=new pg.Pool(ownerDb(config));
 try{
  const migrations=await readMigrations();const c=await db.connect();
  try{await c.query('BEGIN');await initializeIdentity(c,config);for(const m of migrations.slice(0,3)){await c.query(m.sql);await c.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',[m.name,m.sha256]);}await c.query('COMMIT');}finally{c.release();}
  const user=randomUUID(),customer=randomUUID(),context=randomUUID();
  await db.query('INSERT INTO laboratory_context(id,synthetic) VALUES($1,true)',[base.labId]);
  await db.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[base.labId,user,'H022 OLD SYNTHETIC']);
  await db.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic','H022 OLD SYNTHETIC')",[base.labId,customer]);
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",[base.labId,context,user,customer]);
  await db.query("INSERT INTO order_context_grants VALUES($1,$2,'orders.read')",[base.labId,context]);
  const before=(await db.query('SELECT * FROM order_contexts')).rows;
  await migrate(config);await migrate(config);
  assert.deepEqual((await db.query('SELECT * FROM order_contexts')).rows,before);
  assert.deepEqual((await db.query('SELECT permission FROM order_context_grants')).rows,[{permission:'orders.read'}]);
  for(const table of ['manual_payment_grant_state','manual_payment_grant_events','manual_payment_grant_operations'])assert.equal((await db.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n,0);
  console.log(JSON.stringify({database,preserved:true,migrations:migrations.map(({name,sha256})=>({name,sha256}))}));
 }finally{await db.end();}
});
