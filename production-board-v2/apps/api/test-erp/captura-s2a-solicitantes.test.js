import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';

let app, http, clinic, independent, ownDentist, otherDentist, clinicDentists, independentDentist, actors, ownBranch, otherBranch;
const references = actor => http.raw(actor.session,{
  url:`/api/v1/captura/referencias?context_id=${actor.context}`,
  headers:{'x-order-context':actor.context},
});

// ARR-06: los dentistas ya no viajan en /captura/referencias; se piden a /captura/dentistas con el mismo contexto y alcance.
const dentists = (actor,query='') => http.raw(actor.session,{
  url:`/api/v1/captura/dentistas?context_id=${actor.context}${query}`,
  headers:{'x-order-context':actor.context},
});

before(async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const selected = (await c.query(`SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp
      JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
      WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active
      ORDER BY cd.dentist_id LIMIT 1`,[config.labId])).rows[0];
    assert.ok(selected,'clínica sintética con dentista');
    clinic = selected.customer_id;
    ownDentist = selected.dentist_id;
    otherDentist = randomUUID();
    ownBranch=randomUUID();otherBranch=randomUUID();
    for(const [id,name] of [[ownBranch,'Propia'],[otherBranch,'Otra']])await c.query(`INSERT INTO customer_branches
      (laboratory_id,id,customer_id,name,active,revision) VALUES($1,$2,$3,$4,true,1)`,
      [config.labId,id,clinic,`Sucursal ${name} S2-A SINTÉTICA`]);
    await c.query(`UPDATE customer_dentists SET customer_branch_id=$3
      WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$4`,
      [config.labId,clinic,ownBranch,ownDentist]);
    await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)',
      [config.labId,otherDentist,'Segundo dentista S2-A SINTÉTICO']);
    await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES($1,$2,$3,true)',
      [config.labId,clinic,otherDentist]);
    await c.query(`UPDATE customer_dentists SET customer_branch_id=$3
      WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$4`,
      [config.labId,clinic,otherBranch,otherDentist]);
    clinicDentists=(await c.query(`SELECT d.id FROM customer_dentists cd JOIN dentists d
      ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
      WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active AND d.active`,
      [config.labId,clinic])).rows.map(r=>r.id);
    independent = (await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu
      JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active
      ORDER BY cu.id LIMIT 1`,[config.labId])).rows[0];
    assert.ok(independent,'cuenta independiente sintética');
    independentDentist = independent.dentist_id;
    actors = {};
    for(const [name,kind,customerId,dentistId] of [
      ['admin','clinic_admin',clinic,null],['staff','clinic_staff',clinic,null],
      ['dentist','clinic_dentist',clinic,ownDentist],
      ['independent','independent_dentist',independent.customer_id,independentDentist],
    ]){
      const user=randomUUID(),context=randomUUID();
      await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',
        [config.labId,user,`Actor ${name} S2-A SINTÉTICO`]);
      await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,dentist_scope_restricted)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[config.labId,context,user,kind,customerId,dentistId,name==='staff']);
      await c.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)
        VALUES($1,$2,'orders.read')`,[config.labId,context]);
      if(name==='staff')await c.query(`INSERT INTO order_context_dentist_scope(laboratory_id,context_id,customer_id,dentist_id)
        VALUES($1,$2,$3,$4)`,[config.labId,context,clinic,ownDentist]);
      actors[name]={user,context};
    }
    await c.query('COMMIT');
  } catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  app=await nuevaApp({dispatcher:false});http=cliente(app);
  for(const actor of Object.values(actors))actor.session=await sesion(actor.user);
});
after(async()=>{await app?.close();await owner.end();});

test('CA-015/016 VP12: cada contexto recibe solo solicitantes propios y no el directorio del laboratorio',async()=>{
  for(const [name,wanted] of Object.entries({
    admin:clinicDentists,staff:[ownDentist],dentist:[ownDentist],independent:[independentDentist],
  })){
    const actor=actors[name],result=await references(actor);
    assert.equal(result.status,200,`${name}: ${JSON.stringify(result.body)}`);
    const listed=await dentists(actor);
    assert.equal(listed.status,200,`${name}: ${JSON.stringify(listed.body)}`);
    assert.ok(!('dentists' in result.body)&&!('doctors' in result.body),`${name}: referencias ya no trae la lista completa`);
    const ids=listed.body.items.map(d=>d.id);
    assert.deepEqual(ids.slice().sort(),wanted.slice().sort(),name);
    assert.deepEqual(result.body.customers,[],`${name}: no lista otros clientes`);
    assert.equal((await http.get(actor.session,'/api/v1/dentistas/doctores')).status,403,
      `${name}: no accede al directorio del laboratorio`);
  }
  await owner.query(`UPDATE order_contexts SET dentist_scope_restricted=false,branch_scope_restricted=true
    WHERE laboratory_id=$1 AND id=$2`,[config.labId,actors.staff.context]);
  await owner.query(`INSERT INTO order_context_branch_scope(laboratory_id,context_id,customer_id,branch_id)
    VALUES($1,$2,$3,$4)`,[config.labId,actors.staff.context,clinic,ownBranch]);
  const byBranch=await dentists(actors.staff);
  assert.equal(byBranch.status,200,JSON.stringify(byBranch.body));
  assert.deepEqual(byBranch.body.items.map(d=>d.id),[ownDentist],
    'el personal ve solo solicitantes de su sucursal, sin los de otra ni los sin sucursal');
  for(const [name,actor] of Object.entries(actors)){
    await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",
      [config.labId,actor.context]);
    const denied=await references(actor);
    assert.equal(denied.status,403,`${name}: ${JSON.stringify(denied.body)}`);
    assert.ok(!('dentists' in denied.body)&&!('customers' in denied.body),name);
    const deniedList=await dentists(actor);
    assert.equal(deniedList.status,403,`${name}: ${JSON.stringify(deniedList.body)}`);
    assert.ok(!('items' in deniedList.body),name);
  }
});

test('CA-015/016 VL09: directorio de clientes y dentistas exige dentistas.leer',async()=>{
  for(const name of ['admin','recepcion','coordinador','finanzas','logistica','direccion']){
    const session=await sesion(name);
    for(const path of ['/api/v1/dentistas/clientes','/api/v1/dentistas/doctores']){
      const result=await http.get(session,path);
      assert.equal(result.status,200,`${name} ${path}: ${JSON.stringify(result.body)}`);
      assert.ok(result.body.items.length>0,`${name} ${path}: directorio visible`);
    }
  }
  for(const name of ['tecnico','calidad']){
    const session=await sesion(name);
    for(const path of ['/api/v1/dentistas/clientes','/api/v1/dentistas/doctores']){
      const denied=await http.get(session,path);
      assert.equal(denied.status,403,`${name} ${path}`);
      assert.ok(!('items' in denied.body),`${name}: sin lista`);
    }
  }
  await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
    AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
    AND rp.permission='dentistas.leer'`,[config.labId,USERS.logistica]);
  const revoked=await sesion('logistica');
  for(const path of ['/api/v1/dentistas/clientes','/api/v1/dentistas/doctores']){
    const denied=await http.get(revoked,path);
    assert.equal(denied.status,403,`${path}: revocación`);
    assert.ok(!('items' in denied.body));
  }
});
