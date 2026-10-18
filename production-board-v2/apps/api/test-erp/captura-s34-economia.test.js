import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,sesion,nuevaApp,cliente,config,USERS} from './helpers.js';

// S34-T1 · R-25 / CA-025: la base rechaza `orders.economy.read` para personal y dentista de clínica.
const lab=config.labId;
let app,http,admin,clinic,independent;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
 clinic=(await owner.query(`SELECT cu.id customer_id,cd.dentist_id FROM customers cu JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
  WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND cd.active ORDER BY cu.id,cd.dentist_id LIMIT 1`,[lab])).rows[0];
 independent=(await owner.query(`SELECT cu.id customer_id,cd.dentist_id FROM customers cu JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
  WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active ORDER BY cu.id,cd.dentist_id LIMIT 1`,[lab])).rows[0];
 assert.ok(clinic&&independent,'semillas de clínica e independiente requeridas');
});
after(async()=>{await app.close();await owner.end();});

const contextOf=async(c,kind)=>{
 const id=randomUUID(),own=kind==='independent_dentist'?independent:clinic,dentist=['clinic_dentist','independent_dentist'].includes(kind)?own.dentist_id:null;
 await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[lab,id,USERS.admin,kind,own.customer_id,dentist]);
 return id;
};
const grant=(c,id,permission='orders.economy.read')=>c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,id,permission]);
// Cada intento corre en su transacción y se revierte, para no dejar contextos ni concesiones.
const intento=async(kind,permission)=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const id=await contextOf(c,kind);
  await c.query('SAVEPOINT g');
  try{await grant(c,id,permission);return {ok:true};}
  catch(e){return {ok:false,error:e};}
 }finally{await c.query('ROLLBACK');c.release();}
};

for(const kind of ['clinic_staff','clinic_dentist'])test(`CA-025: la base rechaza orders.economy.read a ${kind}`,async()=>{
 const r=await intento(kind);
 assert.equal(r.ok,false,'la concesión debe rechazarse');
 assert.equal(r.error.code,'23514');
 assert.equal(r.error.constraint,'NO_AUTORIZADO');
 assert.match(r.error.message,/^NO_AUTORIZADO/);
 for(const permission of ['orders.read','orders.create'])assert.equal((await intento(kind,permission)).ok,true,`${kind}: ${permission} sigue permitido`);
});

for(const kind of ['clinic_admin','independent_dentist'])test(`CA-025: ${kind} sí recibe orders.economy.read`,async()=>{
 const r=await intento(kind);
 assert.equal(r.ok,true,r.error?.message);
});

test('CA-025: cambiar la concesión de un permiso permitido a economía en personal de clínica también se rechaza',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const id=await contextOf(c,'clinic_staff');
  await grant(c,id,'orders.read');
  await c.query('SAVEPOINT u');
  await assert.rejects(c.query("UPDATE order_context_grants SET permission='orders.economy.read' WHERE laboratory_id=$1 AND context_id=$2",[lab,id]),/NO_AUTORIZADO/);
 }finally{await c.query('ROLLBACK');c.release();}
});

test('CA-025: por la API, invitar personal de clínica con economía se rechaza y no deja intención',async()=>{
 const before=(await owner.query('SELECT count(*)::int n FROM capture_portal_invitation_intents WHERE laboratory_id=$1',[lab])).rows[0].n;
 const portal={customer_id:clinic.customer_id,dentist_id:null,dentist_ids:[],branch_ids:[],dentist_restricted:false,branch_restricted:false,kind:'clinic_staff',
  reason:'Economía rechazada CA-025 · SINTÉTICO'};
 for(const extra of [{portal:{...portal,grants:['orders.economy.read']}},{portal:{...portal,permissions:['orders.economy.read']}}]){
  const r=await http.post(admin,'/api/v1/configuracion/invitaciones',{email:`econ-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Economía rechazada · SINTÉTICO',role_ids:[],...extra});
  assert.ok([400,403,422].includes(r.status),`${r.status} ${JSON.stringify(r.body)}`);
 }
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_portal_invitation_intents WHERE laboratory_id=$1',[lab])).rows[0].n,before);
});
