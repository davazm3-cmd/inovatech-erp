import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';

let app, http, lab, customer, dentist;
const actors = [];
const base = '/api/v1/captura/ordenes';
const q = async (sql, values) => (await owner.query(sql, values)).rows;
const state = async id => (await q('SELECT o.revision::text, a.revision::text AS admin_revision, a.cancelled_at FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2', [config.labId,id]))[0];
const history = async id => Number((await q("SELECT count(*)::int AS n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'", [config.labId,id]))[0].n);

async function makeOrder(context, userId) {
  const id=randomUUID(), work=randomUUID(), line=randomUUID(), item=randomUUID();
  const c=await owner.connect();
  try {await c.query('BEGIN');
    await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema) VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')", [config.labId,id,userId,customer,context]);
    await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,$3,$4,'adulta')", [config.labId,id,`P6 SINTÉTICO ${id}`,dentist]);
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'servicios')",[config.labId,item]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days) VALUES($1,$2,1,'P6 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','p6-sintetico','cantidad','no_aplica','no_aplica',0)",[config.labId,item]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId,work,id]);
    await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false)", [config.labId,work,item]);
    await c.query('INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)', [config.labId,id,work,line,item]);
    await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo P6 SINTÉTICO')", [config.labId,id]);
    await c.query('COMMIT');
  } catch(error) {await c.query('ROLLBACK');throw error;} finally {c.release();}
  return id;
}

before(async () => {
  app=await nuevaApp({dispatcher:false}); http=cliente(app); lab=await sesion('admin');
  const source=(await q("SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id) WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId]))[0];
  assert.ok(source); customer=source.customer_id; dentist=source.dentist_id;
  const revision=(await q('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer]))[0].revision;
  const policy=await http.post(lab,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'P6 SINTÉTICO'});
  assert.equal(policy.status,200,JSON.stringify(policy.body));
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'motivos_cancelacion','p6-retiro-sintetico','Retiro P6 SINTÉTICO','{\"exige_orden_relacionada\":false}') ON CONFLICT(laboratory_id,catalog_key,code) DO NOTHING",[config.labId,randomUUID()]);
  for(const [kind,name,withDentist] of [['clinic_admin','admin',false],['clinic_staff','staff',false],['clinic_dentist','dentist',true]]){
    const user=randomUUID(), context=randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,`${name} P6 SINTÉTICO`]);
    await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,context,user,kind,customer,withDentist?dentist:null]);
    for(const permission of ['orders.read','orders.create']) await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,context,permission]);
    actors.push({name,session:await sesion(user),context,id:await makeOrder(context,user)});
  }
  const independent=(await q("SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp JOIN customers cu ON(cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id) JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id) WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cd.active LIMIT 1",[config.labId]))[0];
  assert.ok(independent);
  const user=randomUUID(),context=randomUUID(),oldCustomer=customer,oldDentist=dentist;
  await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Independiente P6 SINTÉTICO')",[config.labId,user]);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'independent_dentist',$4,$5)",[config.labId,context,user,independent.customer_id,independent.dentist_id]);
  for(const permission of ['orders.read','orders.create']) await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,context,permission]);
  customer=independent.customer_id; dentist=independent.dentist_id;
  actors.push({name:'independent',session:await sesion(user),context,id:await makeOrder(context,user)});
  customer=oldCustomer; dentist=oldDentist;
});
after(async()=>{await app?.close();await owner.end();});

test('P6: cuatro portales retiran pedido enviado con motivo antes de aceptación',async()=>{
  for(const actor of actors){
    const beforeState=await state(actor.id),path=`${base}/${actor.id}/cancelacion`;
    const denied=await http.post(actor.session,path,{context_id:actor.context,expected_revision:beforeState.admin_revision,reason_code:'p6-retiro-sintetico',reason_text:''});
    assert.equal(denied.status,400,`${actor.name}: ${JSON.stringify(denied.body)}`);
    assert.deepEqual(await state(actor.id),beforeState);
    const accepted=await http.post(actor.session,path,{context_id:actor.context,expected_revision:beforeState.admin_revision,reason_code:'p6-retiro-sintetico',reason_text:`Retiro ${actor.name} SINTÉTICO`});
    assert.equal(accepted.status,200,`${actor.name}: ${JSON.stringify(accepted.body)}`);
    assert.ok((await state(actor.id)).cancelled_at,actor.name);
    assert.equal(await history(actor.id),1,actor.name);
  }
});

test('P6: concesión revocada y actor ajeno reciben 403 sin DTO ni escritura',async()=>{
  const actor=actors[3],target=actors[1],beforeState=await state(target.id),beforeHistory=await history(target.id);
  const payload={context_id:actor.context,expected_revision:beforeState.admin_revision,reason_code:'p6-retiro-sintetico',reason_text:'Prohibido SINTÉTICO'};
  const foreign=await http.post(actor.session,`${base}/${target.id}/cancelacion`,payload);
  assert.equal(foreign.status,403,JSON.stringify(foreign.body)); assert.ok(!('order_id' in foreign.body));
  assert.deepEqual(await state(target.id),beforeState); assert.equal(await history(target.id),beforeHistory);
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'",[config.labId,actor.context]);
  const revoked=await http.post(actor.session,`${base}/${actor.id}/cancelacion`,{...payload,expected_revision:(await state(actor.id)).admin_revision});
  assert.equal(revoked.status,403,JSON.stringify(revoked.body)); assert.ok(!('order_id' in revoked.body));
});

test('P6: orden entregada sintética no admite retiro ni escritura',async()=>{
  const actor=actors[0],id=await makeOrder(actor.context,(await q('SELECT user_id FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,actor.context]))[0].user_id);
  // Estado terminal de prueba; esta focal verifica la guarda y no el circuito de entrega.
  await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id]);
  const beforeState=await state(id),beforeHistory=await history(id);
  const denied=await http.post(actor.session,`${base}/${id}/cancelacion`,{context_id:actor.context,expected_revision:beforeState.admin_revision,reason_code:'p6-retiro-sintetico',reason_text:'No retirar entrega SINTÉTICA'});
  assert.equal(denied.status,409,JSON.stringify(denied.body));assert.ok(!('order_id' in denied.body));
  assert.deepEqual(await state(id),beforeState);assert.equal(await history(id),beforeHistory);
});
