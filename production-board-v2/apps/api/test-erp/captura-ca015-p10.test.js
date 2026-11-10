import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';

let app, http, lab, staff, customer, dentist, independent, item, contexts, labRoles, orderId, budgetId, independentId, previousSettings;
const base = '/api/v1/captura/ordenes';
const read = (session, context, suffix) => http.raw(session, {url: `${base}/${orderId}${suffix}`, headers: {'x-order-context': context}});
const budgetRead = (session, context, suffix) => http.raw(session, {url: `${base}/${budgetId}${suffix}`, headers: {'x-order-context': context}});
const independentRead = (session, context, suffix) => http.raw(session, {url: `${base}/${independentId}${suffix}`, headers: {'x-order-context': context}});
const policy = async (visibility, designated = null) => {
  const revision = (await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customer])).rows[0]?.revision ?? '0';
  const result = await http.post(lab, `/api/v1/captura/clientes/${customer}/politicas`, {
    who_creates_orders: 'ambos', clinic_approves_orders: false, visibility: ['ordenes'], budget_visibility: visibility,
    budget_user_id: designated, branch_required: false, expected_revision: revision, reason: 'Política P10 SINTÉTICA'
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
};

async function addOrder(c, {submitted,customerId=customer,dentistId=dentist,labContext=contexts.lab}) {
  const order = randomUUID(), work = randomUUID(), line = randomUUID();
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
    VALUES($1,$2,$3,$4,CASE WHEN $4::uuid IS NULL THEN NULL ELSE clock_timestamp() END,2,$5,$6,$7,'captura-v1')`,
    [config.labId, order, USERS.admin, submitted ? USERS.admin : null, customerId, labContext, submitted ? labContext : null]);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
    VALUES($1,$2,1,$4,$3,'adulta')`, [config.labId, order, dentistId, `Paciente P10 SINTÉTICO ${order}`]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId,work,order]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
    VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`, [config.labId,work,item]);
  await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
    VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`, [config.labId,order,work,line,item]);
  await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')", [config.labId,work]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo P10 SINTÉTICO')", [config.labId,order]);
  return order;
}

before(async () => {
  previousSettings = await capturarConfiguracion(owner, config.labId, ['comercial.precios','comercial.descuento_dentista','ordenes.presupuestos','ordenes.duplicados','clientes.independientes']);
  app = await nuevaApp({dispatcher:false}); http = cliente(app);
  lab = await sesion('admin'); staff = await sesion('logistica');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const source = (await c.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd
      JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
      WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1`, [config.labId])).rows[0];
    assert.ok(source, 'clínica y dentista sintéticos requeridos');
    customer = source.customer_id; dentist = source.dentist_id; item = randomUUID();
    independent=(await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu
      JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active
      ORDER BY cu.id LIMIT 1`,[config.labId])).rows[0];
    assert.ok(independent,'cuenta independiente sintética');
    contexts = {lab:randomUUID(), admin:randomUUID(), staff:randomUUID(), dentist:randomUUID(),
      labIndependent:randomUUID(),independent:randomUUID()};
    for (const [kind, id] of Object.entries(contexts)) {
      const contextKind = {lab:'lab_staff',admin:'clinic_admin',staff:'clinic_staff',dentist:'clinic_dentist',
        labIndependent:'lab_staff',independent:'independent_dentist'}[kind];
      const actor = ['lab','admin','labIndependent','independent'].includes(kind) ? USERS.admin : USERS.logistica;
      await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty)
        VALUES($1,$2,$3,$4,$5,$6,$7)`, [config.labId,id,actor,contextKind,
          ['labIndependent','independent'].includes(kind)?independent.customer_id:customer,
          kind==='dentist'?dentist:kind==='independent'?independent.dentist_id:null,
          ['lab','labIndependent'].includes(kind)?'reception':null]);
      for (const permission of ['orders.read','orders.create',...(['clinic_staff','clinic_dentist'].includes(contextKind)?[]:['orders.economy.read'])])
        await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [config.labId,id,permission]);
    }
    labRoles={};
    for(const name of ['finanzas','direccion','recepcion','tecnico','coordinador']){
      const context=randomUUID();labRoles[name]=context;
      await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",
        [config.labId,context,USERS[name],customer]);
      await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",
        [config.labId,context]);
    }
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [config.labId,item]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
      VALUES($1,$2,1,'Concepto P10 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto-p10-sintetico','pieza','no_aplica','definitiva',0)`, [config.labId,item]);
    await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)", [config.labId,item]);
    orderId = await addOrder(c, {submitted:true}); budgetId = await addOrder(c, {submitted:false});
    independentId=await addOrder(c,{submitted:true,customerId:independent.customer_id,
      dentistId:independent.dentist_id,labContext:contexts.labIndependent});
    const list = (await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1', [config.labId])).rows[0]?.id;
    assert.ok(list, 'lista sintética requerida');
    await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)", [config.labId,list,item]);
    const operation = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','p10-sintetico')", [config.labId,USERS.admin,operation]);
    for (const [scope,payload] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.presupuestos',{vigencia_dias:7}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['clientes.independientes',{permitir_independientes:true,portal_independientes:true}]]) {
      const revision = (await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2', [config.labId,scope])).rows[0].revision;
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)', [config.labId,scope,revision,JSON.stringify(payload),USERS.admin,operation,'Configuración P10 SINTÉTICA']);
      await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision', [config.labId,scope,revision]);
    }
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [config.labId,USERS.admin,operation]);
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;} finally {c.release();}
  await policy('todos');
  for (const [id,labContext] of [[orderId,contexts.lab],[budgetId,contexts.lab],[independentId,contexts.labIndependent]]) {
    const revision = (await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId,id])).rows[0].revision;
    const saved = await http.post(lab, `${base}/${id}/cotizacion`, {context_id:labContext,expected_revision:revision,kind:'guardada',reason:null}, {extraHeaders:{'x-order-context':labContext}});
    assert.equal(saved.status,201,JSON.stringify(saved.body));
  }
  const budget = (await owner.query(`SELECT o.revision::text,a.current_quote_revision::text FROM orders o JOIN order_admin a
    ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId,budgetId])).rows[0];
  const published=await http.post(lab,`${base}/${budgetId}/presupuesto/publicar`,
    {context_id:contexts.lab,expected_revision:budget.revision,quote_revision:budget.current_quote_revision},
    {extraHeaders:{'x-order-context':contexts.lab}});
  assert.equal(published.status,200,JSON.stringify(published.body));
});
// Respuesta 27c: la casilla «Mis dentistas ven los precios» es versionada e inmutable; se agrega una versión nueva.
const casilla = async visible => owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
  SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`,
  [config.labId,customer,visible,contexts.admin,USERS.admin]);
after(async () => {
  await restaurarConfiguracion(owner,config.labId,USERS.admin,previousSettings??[]);
  await app?.close(); await owner.end();
});

test('CA-015/016 P10: precio normal en preview y cotización solo por contexto económico elegible', async () => {
  for (const [session,ctx,allowed] of [[lab,contexts.lab,true],[lab,contexts.admin,true],[staff,contexts.staff,false],[staff,contexts.dentist,false]]) {
    const preview=await read(session,ctx,'/cotizacion/preview');
    const saved=await read(session,ctx,'/cotizacion');
    const detail=await read(session,ctx,'');
    assert.equal(detail.status,200,JSON.stringify(detail.body));
    assert.equal(detail.body.commercial_access,allowed);
    assert.equal(detail.body.commercialAccess.canPreview,allowed);
    assert.equal(preview.status,allowed?200:403,JSON.stringify(preview.body));
    assert.equal(saved.status,allowed?200:403,JSON.stringify(saved.body));
    if(allowed){
      assert.equal(preview.body.total,'100.00');assert.equal(saved.body.current.quote.total,'100.00');
      assert.doesNotMatch(JSON.stringify({preview:preview.body,saved:saved.body}),/"(?:internal_cost|remuneration)"\s*:/);
    }
    else {assert.ok(!('current' in saved.body));assert.ok(!('total' in preview.body));assert.doesNotMatch(JSON.stringify(detail.body),/"(?:total|amount|unit_price)"\s*:/);}
  }
  const independentPreview=await independentRead(lab,contexts.independent,'/cotizacion/preview');
  const independentSaved=await independentRead(lab,contexts.independent,'/cotizacion');
  assert.equal(independentPreview.status,200,JSON.stringify(independentPreview.body));
  assert.equal(independentSaved.status,200,JSON.stringify(independentSaved.body));
  assert.equal(independentPreview.body.total,'100.00');
  assert.equal(independentSaved.body.current.quote.total,'100.00');
  assert.doesNotMatch(JSON.stringify({preview:independentPreview.body,saved:independentSaved.body}),
    /"(?:internal_cost|remuneration)"\s*:/);
  const independentDetail=await independentRead(lab,contexts.independent,'');
  assert.equal(independentDetail.status,200,JSON.stringify(independentDetail.body));
  assert.equal(independentDetail.body.commercial_access,true);
  assert.equal(independentDetail.body.commercialAccess.canPreview,true);
  const outside=await independentRead(lab,contexts.admin,'/cotizacion');
  assert.equal(outside.status,404,JSON.stringify(outside.body));
  assert.ok(!('current' in outside.body));
  for(const [name,allowed] of [['finanzas',true],['direccion',true],['recepcion',false],['tecnico',false]]){
    const session=await sesion(name),quote=await read(session,labRoles[name],'/cotizacion');
    assert.equal(quote.status,allowed?200:403,`${name}: ${JSON.stringify(quote.body)}`);
    if(allowed){
      assert.equal(quote.body.current.quote.total,'100.00',name);
      assert.doesNotMatch(JSON.stringify(quote.body),/"(?:internal_cost|remuneration)"\s*:/,name);
    }else assert.ok(!('current' in quote.body),name);
  }
  await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
    AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
    AND rp.permission=ANY($3::text[])`,[config.labId,USERS.finanzas,['finanzas.leer','ordenes.economia']]);
  const financeRevoked=await read(await sesion('finanzas'),labRoles.finanzas,'/cotizacion');
  assert.equal(financeRevoked.status,403);
  assert.ok(!('current' in financeRevoked.body));
});

test('CA-015/016 P10/R233: vista previa de pedido nuevo solo revela renglón a administrador de clínica', async () => {
  const patient=`Preview P10 SINTÉTICO ${randomUUID()}`;
  const body=context_id=>({contract_version:'2',context_id,customer_id:customer,
    header:{patient_reference:patient,requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},
    sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,
      instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',
        restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]});
  const path=`${base}/cotizacion-previa`;
  for(const context of [contexts.staff,contexts.dentist]) {
    const denied=await http.post(staff,path,body(context),{extraHeaders:{'x-order-context':context}});
    assert.equal(denied.status,403,JSON.stringify(denied.body));assert.ok(!('quote' in denied.body));
  }
  const preview=await http.post(lab,path,body(contexts.admin),{extraHeaders:{'x-order-context':contexts.admin}});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.quote.total,'100.00');
  assert.equal(preview.body.quote.trabajos[0].lineas[0].precio_unitario,'100.00');
  assert.doesNotMatch(JSON.stringify(preview.body),/"(?:internal_cost|remuneration)"\s*:/);
  const independentBody=body(contexts.independent);
  independentBody.customer_id=independent.customer_id;
  independentBody.header.requesting_dentist_id=independent.dentist_id;
  const independentNew=await http.post(lab,path,independentBody,{extraHeaders:{'x-order-context':contexts.independent}});
  assert.equal(independentNew.status,200,JSON.stringify(independentNew.body));
  assert.equal(independentNew.body.quote.total,'100.00');
  assert.equal(independentNew.body.quote.trabajos[0].lineas[0].precio_unitario,'100.00');
  assert.doesNotMatch(JSON.stringify(independentNew.body),/"(?:internal_cost|remuneration)"\s*:/);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2`,[config.labId,patient])).rows[0].n,0);
});

test('CA-015/016 P10: revocar economía en contexto administrador corta precio sin ocultar detalle clínico', async () => {
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.economy.read'", [config.labId,contexts.admin]);
  for(const suffix of ['/cotizacion/preview','/cotizacion']) assert.equal((await read(lab,contexts.admin,suffix)).status,403);
  const detail=await read(lab,contexts.admin,'');assert.equal(detail.status,200);assert.equal(detail.body.commercial_access,false);
  assert.equal((await read(lab,contexts.lab,'/cotizacion')).status,200,'el contexto de laboratorio permanece autorizado');
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.economy.read'",
    [config.labId,contexts.independent]);
  for(const suffix of ['/cotizacion/preview','/cotizacion']){
    const denied=await independentRead(lab,contexts.independent,suffix);
    assert.equal(denied.status,403,JSON.stringify(denied.body));
    assert.ok(!('current' in denied.body)&&!('total' in denied.body));
  }
  const independentClinical=await independentRead(lab,contexts.independent,'');
  assert.equal(independentClinical.status,200);
  assert.equal(independentClinical.body.commercial_access,false);
  assert.equal(independentClinical.body.commercialAccess.canPreview,false);
});

test('CA-015/016 P10/R231: presupuesto publicado concede solo lectura según política vigente', async () => {
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=ANY($2::uuid[]) AND permission='orders.economy.read'",
    [config.labId,[contexts.staff,contexts.dentist]]);
  // Respuesta 27c (David 2026-10-22): con la casilla de la administración apagada el personal y el dentista de la clínica no ven importes.
  for(const ctx of [contexts.staff,contexts.dentist]) assert.equal((await budgetRead(staff,ctx,'')).body.commercial_access,false);
  await casilla(true);
  for(const ctx of [contexts.staff,contexts.dentist]) {
    const detail=await budgetRead(staff,ctx,'');const saved=await budgetRead(staff,ctx,'/cotizacion');
    assert.equal(detail.status,200,JSON.stringify(detail.body));assert.equal(detail.body.commercial_access,true);
    assert.equal(saved.status,200,JSON.stringify(saved.body));assert.equal(saved.body.current.quote.total,'100.00');
  }
  await policy('designada',USERS.admin);
  for(const ctx of [contexts.staff,contexts.dentist]) {
    const detail=await budgetRead(staff,ctx,'');const saved=await budgetRead(staff,ctx,'/cotizacion');
    assert.equal(detail.status,403,JSON.stringify(detail.body));assert.equal(detail.body.code,'NO_AUTORIZADO');assert.equal(saved.status,403,JSON.stringify(saved.body));
    assert.ok(!('current' in saved.body));
  }
  assert.equal((await budgetRead(lab,contexts.admin,'/cotizacion')).status,200);
  await policy('todos');
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'", [config.labId,contexts.staff]);
  assert.equal((await budgetRead(staff,contexts.staff,'')).status,403);
  assert.equal((await budgetRead(staff,contexts.staff,'/cotizacion')).status,403);
  await casilla(false);
});
