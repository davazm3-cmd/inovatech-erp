import pg from 'pg';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {assertAdminTarget,readMigrations,checkDatabaseIdentity} from '../apps/api/src/database-identity.js';

export const ids=Object.freeze({
 labAdmin:'a0220000-0000-4000-8000-000000000001',
 clinicA:'c0210000-0000-4000-8000-000000000001',clinicB:'c0210000-0000-4000-8000-000000000002',independent:'c0210000-0000-4000-8000-000000000003',
 dentistA:'dddddddd-0000-4000-8000-000000000001',dentistB:'dddddddd-0000-4000-8000-000000000002',
 own:'a0210000-0000-4000-8000-000000000001',dentistClinicA:'a0210000-0000-4000-8000-000000000002',dentistClinicB:'a0210000-0000-4000-8000-000000000003',
 receptionA:'a0210000-0000-4000-8000-000000000004',receptionB:'a0210000-0000-4000-8000-000000000005',adminA:'a0210000-0000-4000-8000-000000000006',technician:'a0210000-0000-4000-8000-000000000007',
});

// Test tooling only. No runtime route imports this owner capability.
export async function h022Fixture() {
 const config=localConfig();
 if(process.env.APP_PROFILE!=='h022'||config.db.database!=='innovatech_alta_local_v2_test_h022'||config.db.host!=='127.0.0.1'||config.db.port!==55439) throw Error('H022_EXCLUSIVE_TEST_DATABASE_REQUIRED');
 assertAdminTarget(config);
 const db=new pg.Pool(ownerDb(config));
 try {
  const migrations=await readMigrations();const identity=await checkDatabaseIdentity(db,config,migrations);
  if(identity.applied!==migrations.length) throw Error('H022_MIGRATIONS_REQUIRED');
  const rows=(await db.query('SELECT subject,user_id FROM user_identities WHERE laboratory_id=$1 AND issuer=$2',[config.labId,config.issuer])).rows;
  const user=prefix=>rows.find(r=>r.subject.startsWith(prefix))?.user_id;
  const users={dentistA:user('11111111'),dentistB:user('22222222'),reception:user('33333333'),staff:user('44444444')};
  if(Object.values(users).some(v=>!v))throw Error('H022_SYNTHETIC_IDENTITIES_REQUIRED');
  // Initialization marker: never restore grants/relations on rerun.
  if(!(await db.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2',[config.labId,ids.clinicA])).rowCount) {
   const c=await db.connect();
   try {
    await c.query('BEGIN');
    for(const [id,kind,name] of [[ids.clinicA,'clinic','CLÍNICA A H022 SINTÉTICA'],[ids.clinicB,'clinic','CLÍNICA B H022 SINTÉTICA'],[ids.independent,'independent_dentist','CUENTA INDEPENDIENTE H022 SINTÉTICA']])await c.query('INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,$3,$4)',[config.labId,id,kind,name]);
    for(const [customer,dentist] of [[ids.clinicA,ids.dentistA],[ids.clinicB,ids.dentistB],[ids.independent,ids.dentistA]])await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)',[config.labId,customer,dentist]);
    const contexts=[
     [ids.own,users.dentistA,'independent_dentist',ids.independent,ids.dentistA,['orders.create','orders.read','orders.economy.read']],
     [ids.dentistClinicA,users.dentistA,'clinic_dentist',ids.clinicA,ids.dentistA,['orders.create','orders.read']],
     [ids.dentistClinicB,users.dentistB,'clinic_dentist',ids.clinicB,ids.dentistB,['orders.create','orders.read']],
     [ids.receptionA,users.reception,'lab_staff',ids.clinicA,null,['orders.create','orders.read']],
     [ids.receptionB,users.reception,'lab_staff',ids.clinicB,null,['orders.create','orders.read']],
     [ids.adminA,users.staff,'clinic_admin',ids.clinicA,null,['orders.read','orders.economy.read']],
     [ids.technician,users.staff,'technician',null,null,['orders.read']],
    ];
    for(const [id,uid,kind,customer,dentist,permissions] of contexts){
     await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,id,uid,kind,customer,dentist]);
     for(const permission of permissions)await c.query('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,id,permission]);
    }
    await c.query('COMMIT');
   }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  // Separate initialization marker permits H02.1 fixtures to pre-exist without
  // restoring a revoked administrator or regranting authority on a later run.
  if(!(await db.query('SELECT 1 FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,ids.labAdmin])).rowCount){
   const c=await db.connect();
   try{await c.query('BEGIN');await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind) VALUES($1,$2,$3,'lab_admin')",[config.labId,ids.labAdmin,users.staff]);await c.query("INSERT INTO order_context_grants VALUES($1,$2,'payments.manual.delegate')",[config.labId,ids.labAdmin]);await c.query('COMMIT');}catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  }
  return {db,config,users};
 }catch(e){await db.end();throw e;}
}
