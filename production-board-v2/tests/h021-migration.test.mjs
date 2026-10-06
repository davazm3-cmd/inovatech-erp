import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {migrate} from '../apps/api/src/migrate.js';
import {initializeIdentity,checkDatabaseIdentity,readMigrations,assertAdminTarget} from '../apps/api/src/database-identity.js';

test('H021 incremental migration preserves v1 records and forbids commercial reassignment', {skip:process.env.INNOVATECH_H021_DB_TEST!=='1',timeout:30000},async t=>{
 const config=localConfig();assert.ok(['h021','h021-review'].includes(config.profile));assert.equal(config.db.port,config.profile==='h021-review'?55437:55435);
 const database='innovatech_alta_local_v2_test_h021_upgrade_'+randomUUID().replaceAll('-','').slice(0,8);
 const upgrade={...config,db:{...config.db,database}};assertAdminTarget(upgrade);
 const admin=new pg.Pool(ownerDb(config));t.after(()=>admin.end());
 // Generated identifier contains only fixed prefix and hex, never user input.
 await admin.query(`CREATE DATABASE ${database} OWNER innovatech_owner`);
 const db=new pg.Pool(ownerDb(upgrade));t.after(()=>db.end());
 const migrations=await readMigrations(),base=migrations[0];assert.equal(base.name,'001_capture.sql');
 const user=randomUUID(),dentist=randomUUID(),order=randomUUID(),work=randomUUID(),item=randomUUID(),op=randomUUID(),lab=config.labId;
 const c=await db.connect();
 try {
  await c.query('BEGIN');
  assert.equal((await checkDatabaseIdentity(c,upgrade,migrations,{allowEmpty:true})).fresh,true);
  await initializeIdentity(c,upgrade);await c.query(base.sql);
  await c.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',[base.name,base.sha256]);
  await c.query('INSERT INTO laboratory_context VALUES(true,$1,true)',[lab]);
  await c.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'SYN UPGRADE USER')",[lab,user]);
  await c.query("INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,'SYN UPGRADE DENTIST')",[lab,dentist]);
  await c.query("INSERT INTO catalog_items VALUES($1,$2,'fija',1)",[lab,item]);
  await c.query("INSERT INTO catalog_item_versions VALUES($1,$2,1,'SYN','unit','synthetic-v1',true,true)",[lab,item]);
  await c.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by) VALUES($1,$2,$3,$3)',[lab,order,user]);
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,instructions) VALUES($1,$2,1,'PACIENTE SYN UPGRADE',$3,'SYN TEXT PRESERVED')",[lab,order,dentist]);
  await c.query('INSERT INTO works VALUES($1,$2,$3,1,1)',[lab,work,order]);
  await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details) VALUES($1,$2,1,$3,1,1,'unit','synthetic-v1','{}')",[lab,work,item]);
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,status,http_status,result) VALUES($1,$2,$3,'enviarOrden','SYN HASH UNCHANGED',$4,$5,'confirmed',201,$6)",[lab,user,op,dentist,order,{order_id:order,operation_id:op}]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const before=(await db.query('SELECT request_hash,result FROM operations WHERE operation_id=$1',[op])).rows[0];
 await migrate(upgrade);await migrate(upgrade);
 assert.deepEqual((await db.query('SELECT request_hash,result FROM operations WHERE operation_id=$1',[op])).rows[0],before);
 assert.deepEqual((await db.query('SELECT contract_version,customer_id,capture_context_id FROM orders WHERE id=$1',[order])).rows[0],{contract_version:1,customer_id:null,capture_context_id:null});
 assert.equal((await db.query('SELECT instructions FROM order_header_versions WHERE order_id=$1',[order])).rows[0].instructions,'SYN TEXT PRESERVED');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM customers')).rows[0].n,0);
 const customer=randomUUID(),context=randomUUID();
 await db.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic','SYN CLINIC')",[lab,customer]);
 await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",[lab,context,user,customer]);
 await assert.rejects(db.query('UPDATE orders SET customer_id=$1,capture_context_id=$2,contract_version=2 WHERE id=$3',[customer,context,order]),/immutable commercial/);
 await assert.rejects(db.query("UPDATE customers SET kind='independent_dentist' WHERE id=$1",[customer]),/immutable customer/);
 await assert.rejects(db.query("UPDATE order_contexts SET kind='clinic_admin' WHERE id=$1",[context]),/immutable order context/);
 const runtime=new pg.Pool(upgrade.db);t.after(()=>runtime.end());
 await assert.rejects(runtime.query('UPDATE order_contexts SET active=false WHERE id=$1',[context]),/runtime cannot edit/);
 // Adaptado a la 004 (H02.2): el runtime tiene INSERT,DELETE sobre order_context_grants, limitado por el
 // disparador restrict_manual_grant a payments.manual.record en contextos internos activos. La garantía
 // (el runtime no altera la autorización comercial) se ejerce CON filas y se verifica desde otra conexión.
 const grantsOf=async ctx=>(await db.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY 1',[lab,ctx])).rows.map(r=>r.permission);
 const scopeDenied=e=>e.code==='P0001'&&e.message==='manual grant scope denied';
 await db.query("INSERT INTO order_context_grants VALUES($1,$2,'orders.read'),($1,$2,'orders.create')",[lab,context]);
 assert.deepEqual(await grantsOf(context),['orders.create','orders.read']);
 await assert.rejects(runtime.query("DELETE FROM order_context_grants WHERE context_id=$1 AND permission='orders.read'",[context]),scopeDenied);
 await assert.rejects(runtime.query('DELETE FROM order_context_grants'),scopeDenied);
 await assert.rejects(runtime.query("INSERT INTO order_context_grants VALUES($1,$2,'orders.economy.read')",[lab,context]),scopeDenied);
 await assert.rejects(runtime.query("UPDATE order_context_grants SET permission='orders.economy.read' WHERE context_id=$1",[context]),/runtime cannot edit/);
 assert.deepEqual(await grantsOf(context),['orders.create','orders.read'],'otra conexión: sin cambios tras los rechazos');
 // Caso permitido por el contrato vigente: no se rechaza todo.
 await runtime.query("INSERT INTO order_context_grants VALUES($1,$2,'payments.manual.record')",[lab,context]);
 assert.deepEqual(await grantsOf(context),['orders.create','orders.read','payments.manual.record']);
 await runtime.query("DELETE FROM order_context_grants WHERE context_id=$1 AND permission='payments.manual.record'",[context]);
 assert.deepEqual(await grantsOf(context),['orders.create','orders.read']);
 // Privilegios efectivos del runtime según el catálogo SQL (002: SELECT y UPDATE para bloqueos; 004: INSERT,DELETE).
 assert.deepEqual((await db.query("SELECT string_agg(privilege_type,',' ORDER BY privilege_type) p FROM information_schema.role_table_grants WHERE grantee='innovatech_api' AND table_name='order_context_grants'")).rows[0].p,'DELETE,INSERT,SELECT,UPDATE');
 assert.deepEqual((await db.query("SELECT string_agg(privilege_type,',' ORDER BY privilege_type) p FROM information_schema.role_table_grants WHERE grantee='innovatech_api' AND table_name='customers'")).rows[0].p,'SELECT,UPDATE');
 await assert.rejects(runtime.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic','FORGED')",[lab,randomUUID()]),/permission denied/);
 await assert.rejects(db.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version) VALUES($1,$2,$3,$3,2)',[lab,randomUUID(),user]));
 console.log(JSON.stringify({database,original_order:order,original_operation:op,legacy_customer:null,migrations:migrations.map(m=>({name:m.name,sha256:m.sha256}))}));
 // Preserve this synthetic database for review; never drop pre-existing resources.
});
