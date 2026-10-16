import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';

let app, http, actor, orderId, independentOrderId, customerId, dentistId, contexts;

before(async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const lab = config.labId;
    const source = (await c.query(`SELECT cd.customer_id,cd.dentist_id
      FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
      WHERE cd.laboratory_id=$1 AND cd.active AND cu.active AND cu.kind='clinic'
      ORDER BY cd.customer_id,cd.dentist_id LIMIT 1`, [lab])).rows[0];
    assert.ok(source, 'se requiere clínica y dentista sintéticos');
    const independent=(await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu
      JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active
      ORDER BY cu.id LIMIT 1`,[lab])).rows[0];
    assert.ok(independent,'se requiere independiente sintético');
    customerId = source.customer_id;
    dentistId = source.dentist_id;
    const item = randomUUID(), work = randomUUID(), line = randomUUID();
    orderId = randomUUID();
    contexts = Object.fromEntries(['lab_staff', 'clinic_admin', 'clinic_staff', 'clinic_dentist','independent_dentist'].map(kind => [kind, randomUUID()]));
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [lab,item]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
      VALUES($1,$2,1,'Concepto permisos SINTÉTICO','pieza','captura-colores-v1',true,true,'principal','concepto-permisos-sintetico','pieza','no_aplica','definitiva',0)`, [lab,item]);
    await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)", [lab,item]);
    for (const [kind,id] of Object.entries(contexts)) {
      await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty)
        VALUES($1,$2,$3,$4,$5,$6,$7)`, [lab,id,USERS.admin,kind,kind==='independent_dentist'?independent.customer_id:customerId,
          kind==='clinic_dentist'?dentistId:kind==='independent_dentist'?independent.dentist_id:null,kind==='lab_staff'?'reception':null]);
      // R-25: la base rechaza la concesión económica a personal y dentista de clínica (captura-s34-economia).
      for (const permission of ['orders.read',...(['clinic_staff','clinic_dentist'].includes(kind)?[]:['orders.economy.read'])]) await c.query(
        'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab,id,permission]);
    }
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
      VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`, [lab,orderId,USERS.admin,customerId,contexts.lab_staff]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,instructions)
      VALUES($1,$2,1,'Paciente permisos SINTÉTICO',$3,'adulta','Instrucción clínica SINTÉTICA')`, [lab,orderId,dentistId]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [lab,work,orderId]);
    await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
      VALUES($1,$2,1,$3,1,1,'pieza','captura-colores-v1',$4::jsonb,false)`,
      [lab,work,item,JSON.stringify({colors:{work:{other:'A2'}}})]);
    await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
      VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`, [lab,orderId,work,line,item]);
    await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')", [lab,work]);
    await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state) VALUES($1,$2,1,12,'ausente')",[lab,orderId]);
    await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state) VALUES($1,$2,1,13,'implante')",[lab,orderId]);
    await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Elemento SINTÉTICO')", [lab,orderId]);
    independentOrderId=randomUUID();const independentWork=randomUUID(),independentLine=randomUUID();
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
      VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,[lab,independentOrderId,USERS.admin,independent.customer_id,contexts.independent_dentist]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,instructions)
      VALUES($1,$2,1,'Paciente independiente SINTÉTICO',$3,'adulta','Instrucción independiente SINTÉTICA')`,
      [lab,independentOrderId,independent.dentist_id]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,independentWork,independentOrderId]);
    await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
      VALUES($1,$2,1,$3,1,1,'pieza','captura-colores-v1',$4::jsonb,false)`,
      [lab,independentWork,item,JSON.stringify({colors:{work:{other:'A2'}}})]);
    await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
      VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,independentOrderId,independentWork,independentLine,item]);
    await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,independentWork]);
    await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state) VALUES($1,$2,1,12,'ausente'),($1,$2,1,13,'implante')",
      [lab,independentOrderId]);
    await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Elemento independiente SINTÉTICO')",[lab,independentOrderId]);
    await c.query('COMMIT');
  } catch (error) { await c.query('ROLLBACK'); throw error; } finally { c.release(); }
  app = await nuevaApp({dispatcher:false});
  http = cliente(app);
  actor = await sesion('admin');
});

after(async () => { await app?.close(); await owner.end(); });

const read = (context, suffix='') => http.raw(actor, {url:`/api/v1/captura/ordenes/${orderId}${suffix}`,headers:{'x-order-context':context}});

test('CA-016: mismo usuario conserva clínica y pierde economía según el contexto de lectura', async () => {
  // La política se confirma por su comando público; los contextos y la orden son sintéticos.
  const revision = (await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [config.labId,customerId])).rows[0]?.revision??'0';
  const policy = await http.post(actor, `/api/v1/captura/clientes/${customerId}/politicas`, {
    who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,
    expected_revision:revision,reason:'Matriz de permisos SINTÉTICA'
  });
  assert.equal(policy.status,200,JSON.stringify(policy.body));

  const lab = await read(contexts.lab_staff);
  const admin = await read(contexts.clinic_admin);
  assert.equal(lab.status,200,JSON.stringify(lab.body));
  assert.equal(admin.status,200,JSON.stringify(admin.body));
  for (const kind of ['lab_staff','clinic_admin','clinic_staff','clinic_dentist']) {
    const result = await read(contexts[kind]);
    assert.equal(result.status,200,`${kind}: ${JSON.stringify(result.body)}`);
    assert.equal(result.body.header.instructions,'Instrucción clínica SINTÉTICA');
    assert.equal(result.body.header.patient_reference,'Paciente permisos SINTÉTICO');
    assert.equal(result.body.works[0].lines[0].teeth[0].tooth,11);
    assert.deepEqual(result.body.tooth_states.map(state=>[state.tooth,state.state]),[[12,'ausente'],[13,'implante']]);
    assert.deepEqual(result.body.works[0].details,{colors:{work:{other:'A2'}}});
    assert.equal(result.body.sent_items[0].other_text,'Elemento SINTÉTICO');
    assert.equal(result.body.commercial_access,['lab_staff','clinic_admin'].includes(kind),kind);
    assert.equal(result.body.commercialAccess.canRead,['lab_staff','clinic_admin'].includes(kind),kind);
    assert.doesNotMatch(JSON.stringify(result.body),/"(?:total|amount|unit_price|internal_notes|internal_cost|remuneration)"\s*:/);
  }
  // Ni un permiso global de finanzas ni su ausencia en el contexto conceden precio a personal o dentista de clínica.
  for (const kind of ['clinic_staff','clinic_dentist']) {
    const quote = await read(contexts[kind],'/cotizacion');
    assert.equal(quote.status,403,`${kind}: ${JSON.stringify(quote.body)}`);
    assert.ok(!('current' in quote.body));
  }
  const adminQuote = await read(contexts.clinic_admin,'/cotizacion');
  assert.equal(adminQuote.status,200,JSON.stringify(adminQuote.body));
  const own=await http.raw(actor,{url:`/api/v1/captura/ordenes/${independentOrderId}`,headers:{'x-order-context':contexts.independent_dentist}});
  assert.equal(own.status,200,JSON.stringify(own.body));
  assert.equal(own.body.header.instructions,'Instrucción independiente SINTÉTICA');
  assert.equal(own.body.works[0].lines[0].teeth[0].tooth,11);
  assert.deepEqual(own.body.tooth_states.map(state=>[state.tooth,state.state]),[[12,'ausente'],[13,'implante']]);
  assert.deepEqual(own.body.works[0].details,{colors:{work:{other:'A2'}}});
  assert.doesNotMatch(JSON.stringify(own.body),/"(?:total|amount|unit_price|internal_notes|internal_cost|remuneration)"\s*:/);
  for(const kind of ['clinic_admin','clinic_staff','clinic_dentist','independent_dentist']){
    const otherId=kind==='independent_dentist'?orderId:independentOrderId;
    const outside=await http.raw(actor,{url:`/api/v1/captura/ordenes/${otherId}`,headers:{'x-order-context':contexts[kind]}});
    assert.equal(outside.status,404,`${kind}: ${JSON.stringify(outside.body)}`);
    assert.doesNotMatch(JSON.stringify(outside.body),/Paciente|Instrucción|Elemento/);
  }
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'", [config.labId,contexts.clinic_staff]);
  const revoked = await read(contexts.clinic_staff);
  assert.equal(revoked.status,403,JSON.stringify(revoked.body));
  assert.ok(!('works' in revoked.body));
  for(const kind of ['lab_staff','clinic_admin','clinic_dentist','independent_dentist']){
    await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[config.labId,contexts[kind]]);
    const denied=kind==='independent_dentist'
      ?await http.raw(actor,{url:`/api/v1/captura/ordenes/${independentOrderId}`,headers:{'x-order-context':contexts[kind]}})
      :await read(contexts[kind]);
    assert.equal(denied.status,403,`${kind}: ${JSON.stringify(denied.body)}`);
    assert.equal(denied.body.code,'NO_AUTORIZADO');
    assert.ok(!('header' in denied.body)&&!('works' in denied.body)&&!('commercialAccess' in denied.body),kind);
    assert.doesNotMatch(JSON.stringify(denied.body),/Paciente permisos SINTÉTICO|Instrucción clínica SINTÉTICA|Concepto permisos SINTÉTICO/);
  }
});

test('CA-015/016 VL01: Técnico asignado pierde el DTO al revocar ordenes.leer',async()=>{
  const context=randomUUID(),session=await sesion('tecnico');
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind) VALUES($1,$2,$3,'technician')",
    [config.labId,context,USERS.tecnico]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",
    [config.labId,context]);
  await owner.query('INSERT INTO order_context_orders(laboratory_id,context_id,order_id) VALUES($1,$2,$3)',
    [config.labId,context,orderId]);
  const path=`/api/v1/captura/ordenes/${orderId}`;
  const allowed=await http.raw(session,{url:path,headers:{'x-order-context':context}});
  assert.equal(allowed.status,200,JSON.stringify(allowed.body));
  assert.equal(allowed.body.header.patient_reference,'Paciente permisos SINTÉTICO');
  await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
    AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
    AND rp.permission='ordenes.leer'`,[config.labId,USERS.tecnico]);
  const denied=await http.raw(session,{url:path,headers:{'x-order-context':context}});
  assert.equal(denied.status,403,JSON.stringify(denied.body));
  assert.ok(!('header' in denied.body)&&!('works' in denied.body));
  const colors=await http.raw(session,{url:'/api/v1/captura/colores',headers:{'x-order-context':context}});
  assert.equal(colors.status,403,'revocar lectura también retira las guías clínicas');
});

test('CA-015/016 VL01–02: ocho roles del laboratorio comparten el detalle clínico del dentista',async()=>{
  // La prueba anterior revoca el permiso del Técnico; se restablece mediante
  // una concesión sintética para que esta matriz compruebe lectura positiva.
  await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'ordenes.leer','laboratorio')",
    [randomUUID(),config.labId,USERS.tecnico]);
  const dentistContext=randomUUID();
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",
    [config.labId,dentistContext,USERS.admin,customerId,dentistId]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,dentistContext]);
  const dentist=await read(dentistContext);
  assert.equal(dentist.status,200,JSON.stringify(dentist.body));
  const clinical=dto=>({header:dto.header,tooth_states:dto.tooth_states,sent_items:dto.sent_items,
    works:dto.works.map(w=>({description:w.description,instructions:w.instructions,details:w.details,
      lines:w.lines.map(l=>({clinical_data:l.clinical_data,teeth:l.teeth}))}))});
  assert.equal(dentist.body.tooth_states[0].state,'ausente');
  assert.equal(dentist.body.tooth_states[1].state,'implante');
  assert.equal(dentist.body.works[0].lines[0].teeth[0].tooth,11);
  assert.deepEqual(dentist.body.works[0].details,{colors:{work:{other:'A2'}}});
  for(const role of ['admin','recepcion','coordinador','tecnico','calidad','finanzas','logistica','direccion']){
    const context=randomUUID(),session=await sesion(role);
    await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",
      [config.labId,context,USERS[role],customerId]);
    await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,context]);
    const result=await http.raw(session,{url:`/api/v1/captura/ordenes/${orderId}`,headers:{'x-order-context':context}});
    assert.equal(result.status,200,`${role}: ${JSON.stringify(result.body)}`);
    assert.deepEqual(clinical(result.body),clinical(dentist.body),`${role}: mismos campos clínicos que el dentista`);
    assert.doesNotMatch(JSON.stringify(result.body),/"(?:internal_cost|remuneration)"\s*:/,role);
    const colors=await http.raw(session,{url:'/api/v1/captura/colores',headers:{'x-order-context':context}});
    assert.equal(colors.status,200,`${role}: guías de color de solo lectura`);
    assert.ok(Array.isArray(colors.body.items),role);
  }
});
