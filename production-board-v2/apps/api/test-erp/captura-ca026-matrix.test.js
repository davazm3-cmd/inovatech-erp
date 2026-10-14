import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente} from './helpers.js';
import {autorizarActorCaptura} from '../src/customer-access.js';

let app,http,admin,staffSession,customer,dentist,otherDentist,staffContext,dentistContext;
const auth=user_id=>({laboratory_id:config.labId,user_id});
const selected=(context_id,requesting_dentist_id=dentist)=>({context_id,customer_id:customer,requesting_dentist_id});
const error=(status,code)=>e=>e.status===status&&e.code===code;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');staffSession=await sesion('tecnico');
 const source=(await owner.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd
 JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
 WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[config.labId])).rows[0];
 assert.ok(source,'clínica sintética CLN-001 con dentista vinculado');
 customer=source.customer_id;dentist=source.dentist_id;
 otherDentist=(await owner.query(`SELECT dentist_id FROM customer_dentists
 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id<>$3 AND active ORDER BY dentist_id LIMIT 1`,
 [config.labId,customer,dentist])).rows[0]?.dentist_id??null;
 assert.ok(otherDentist,'CLN-001 requiere segundo dentista sintético para comprobar identidad de sesión');
 staffContext=randomUUID();dentistContext=randomUUID();
 await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)
 VALUES($1,$2,$3,'clinic_staff',$4,NULL),($1,$5,$6,'clinic_dentist',$4,$7)`,
 [config.labId,staffContext,USERS.tecnico,customer,dentistContext,USERS.admin,dentist]);
 for(const id of[staffContext,dentistContext])await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)
 VALUES($1,$2,'orders.create')`,[config.labId,id]);
});
after(async()=>{await app?.close();await owner.end();});
async function setPolicy(who_creates_orders){
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
 [config.labId,customer])).rows[0]?.revision??'0';
 const r=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{
  who_creates_orders,clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',
  budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Matriz CA-026 SINTÉTICA'});
 assert.equal(r.status,200,JSON.stringify(r.body));
}
const attempt=(session,context_id)=>http.post(session,'/api/v1/captura/ordenes',{
 context_id,customer_id:customer,header:{requesting_dentist_id:dentist}});
test('CA-026: dentistas, solo clínica, ambos y política pendiente se aplican por contexto vigente',async()=>{
 const staff=()=>autorizarActorCaptura(owner,config,auth(USERS.tecnico),selected(staffContext));
 const doctor=()=>autorizarActorCaptura(owner,config,auth(USERS.admin),selected(dentistContext));
 await owner.query('UPDATE customer_portal_settings SET capture_confirmed_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',
 [config.labId,customer]);
 await assert.rejects(staff(),error(409,'CONFIGURACION_PENDIENTE'));
 await assert.rejects(doctor(),error(409,'CONFIGURACION_PENDIENTE'));
 const pending=await attempt(staffSession,staffContext);
 assert.equal(pending.status,409,JSON.stringify(pending.body));assert.equal(pending.body.code,'CONFIGURACION_PENDIENTE');
 await setPolicy('dentistas');
 await assert.rejects(staff(),error(403,'NO_AUTORIZADO'));
 const staffDenied=await attempt(staffSession,staffContext);
 assert.equal(staffDenied.status,403,JSON.stringify(staffDenied.body));assert.equal(staffDenied.body.code,'NO_AUTORIZADO');
 assert.equal((await doctor()).dentist.id,dentist);
 await setPolicy('solo_clinica');
 assert.equal((await staff()).dentist.id,dentist);
 await assert.rejects(doctor(),error(403,'NO_AUTORIZADO'));
 const doctorDenied=await attempt(admin,dentistContext);
 assert.equal(doctorDenied.status,403,JSON.stringify(doctorDenied.body));assert.equal(doctorDenied.body.code,'NO_AUTORIZADO');
 await setPolicy('ambos');
 assert.equal((await staff()).dentist.id,dentist);
 assert.equal((await doctor()).dentist.id,dentist);
 await assert.rejects(
  autorizarActorCaptura(owner,config,auth(USERS.admin),selected(dentistContext,otherDentist)),error(403,'NO_AUTORIZADO'));
});
test('CA-026: independiente pide para sí sin política de clínica y no puede sustituir dentista',async()=>{
 const row=(await owner.query(`SELECT oc.id AS context_id,oc.user_id,oc.customer_id,oc.dentist_id
 FROM order_contexts oc JOIN customers c ON(c.laboratory_id,c.id)=(oc.laboratory_id,oc.customer_id)
 WHERE oc.laboratory_id=$1 AND oc.kind='independent_dentist' AND c.kind='independent_dentist' AND oc.active
 ORDER BY oc.id LIMIT 1`,[config.labId])).rows[0];
 assert.ok(row,'contexto independiente sintético');
 const beforeSetting=(await http.get(admin,'/api/v1/configuracion/ajustes/clientes.independientes')).body;
 assert.equal(beforeSetting.payload.portal_independientes,false,'la semilla exige habilitación explícita');
 const enabled=await http.post(admin,'/api/v1/configuracion/ajustes/clientes.independientes',{
  expected_revision:beforeSetting.revision,payload:{...beforeSetting.payload,portal_independientes:true},reason:'CA-026 habilitación SINTÉTICA'});
 assert.equal(enabled.status,200,JSON.stringify(enabled.body));
 try{
  const policy=(await owner.query('SELECT capture_confirmed_at FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
   [config.labId,row.customer_id])).rows[0];
  assert.equal(policy?.capture_confirmed_at??null,null);
  const result=await autorizarActorCaptura(owner,config,auth(row.user_id),{
   context_id:row.context_id,customer_id:row.customer_id,requesting_dentist_id:row.dentist_id});
  assert.equal(result.dentist.id,row.dentist_id);
  await assert.rejects(autorizarActorCaptura(owner,config,auth(row.user_id),{
   context_id:row.context_id,customer_id:row.customer_id,requesting_dentist_id:dentist}),error(403,'NO_AUTORIZADO'));
 }finally{
  const current=(await http.get(admin,'/api/v1/configuracion/ajustes/clientes.independientes')).body;
  const restored=await http.post(admin,'/api/v1/configuracion/ajustes/clientes.independientes',{
   expected_revision:current.revision,payload:beforeSetting.payload,reason:'CA-026 restauración SINTÉTICA'});
  assert.equal(restored.status,200,JSON.stringify(restored.body));
 }
});
