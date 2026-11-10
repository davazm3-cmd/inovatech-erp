// S39-T3 · CA-231 (R-231, R-20, V-310) por HTTP: quién ve y quién convierte un presupuesto según la política de la clínica.
// Cambia la política del cliente CLN-001 (customer_portal_settings) y la restaura al terminar: ejecutar en un grupo aislado.
import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';

const base = '/api/v1/captura/ordenes';
const run = randomUUID();
let app, http, lab, staffS, designatedS, indS, customer, dentist, independent, item, ctx, previousSettings, previousPolicy;
const get = (session, context, path) => http.raw(session, {url: path, headers: {'x-order-context': context}});
const read = (session, context, id, suffix = '') => get(session, context, `${base}/${id}${suffix}`);
const patientOf = tag => `Presupuesto S39 SINTÉTICO ${run} ${tag}`;
const listed = async (session, context, tag) => {
  const r = await get(session, context, `/api/v1/orders?q=${encodeURIComponent(patientOf(tag))}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.items.map(i => i.order_id);
};
const setPolicy = async (visibility, designated = null) => {
  const revision = (await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customer])).rows[0]?.revision ?? '0';
  const r = await http.post(lab, `/api/v1/captura/clientes/${customer}/politicas`, {
    who_creates_orders: 'ambos', clinic_approves_orders: false, visibility: ['ordenes'], budget_visibility: visibility,
    budget_user_id: designated, branch_required: false, expected_revision: revision, reason: 'Política S39 SINTÉTICA'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
// Respuesta 27c (2026-10-22): los importes solo llegan al personal y al dentista de la clínica si su administración enciende la casilla.
const casilla = async visible => owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
  SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`, [config.labId, customer, visible, ctx.staff, USERS.admin]);
async function addOrder(c, {tag, customerId, dentistId, labContext}) {
  const order = randomUUID(), work = randomUUID(), line = randomUUID();
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
    VALUES($1,$2,$3,NULL,NULL,2,$4,$5,NULL,'captura-v1')`, [config.labId, order, USERS.admin, customerId, labContext]);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
    VALUES($1,$2,1,$4,$3,'adulta')`, [config.labId, order, dentistId, patientOf(tag)]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId, work, order]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
    VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`, [config.labId, work, item]);
  await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
    VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`, [config.labId, order, work, line, item]);
  await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')", [config.labId, work]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo S39 SINTÉTICO')", [config.labId, order]);
  return order;
}
// Presupuesto publicado por el laboratorio; devuelve su id y la revisión con la que se convierte.
async function presupuesto(tag, {independiente = false} = {}) {
  const c = await owner.connect();
  let id;
  try {
    await c.query('BEGIN');
    id = await addOrder(c, independiente
      ? {tag, customerId: independent.customer_id, dentistId: independent.dentist_id, labContext: ctx.labIndependent}
      : {tag, customerId: customer, dentistId: dentist, labContext: ctx.lab});
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  const labContext = independiente ? ctx.labIndependent : ctx.lab;
  const rev = (await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, id])).rows[0].revision;
  const saved = await http.post(lab, `${base}/${id}/cotizacion`, {context_id: labContext, expected_revision: rev, kind: 'guardada', reason: null}, {extraHeaders: {'x-order-context': labContext}});
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const row = (await owner.query(`SELECT o.revision::text,a.current_quote_revision::text AS quote FROM orders o JOIN order_admin a
    ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, id])).rows[0];
  const pub = await http.post(lab, `${base}/${id}/presupuesto/publicar`, {context_id: labContext, expected_revision: row.revision, quote_revision: row.quote}, {extraHeaders: {'x-order-context': labContext}});
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  return {id, revision: pub.body.revision, quote: row.quote};
}
const convertir = (session, context, p) => http.post(session, `${base}/${p.id}/presupuesto/convertir`,
  {context_id: context, expected_revision: p.revision, quote_revision: p.quote, confirmed: true, confirmation_channel: null, confirmed_by: null},
  {extraHeaders: {'x-order-context': context}});
const sinImportes = body => assert.doesNotMatch(JSON.stringify(body), /"(?:total|amount|unit_price|internal_cost|remuneration)"\s*:\s*"?[0-9]/);
const reviewStatus = async id => (await owner.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, id])).rows[0].review_status;

before(async () => {
  previousSettings = await capturarConfiguracion(owner, config.labId, ['comercial.precios', 'comercial.descuento_dentista', 'ordenes.presupuestos', 'ordenes.duplicados', 'clientes.independientes']);
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  lab = await sesion('admin'); staffS = await sesion('logistica'); designatedS = await sesion('coordinador'); indS = await sesion('admin');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const source = (await c.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd
      JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
      WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1`, [config.labId])).rows[0];
    assert.ok(source, 'clínica y dentista sintéticos requeridos');
    customer = source.customer_id; dentist = source.dentist_id; item = randomUUID();
    independent = (await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu
      JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active ORDER BY cu.id LIMIT 1`, [config.labId])).rows[0];
    assert.ok(independent, 'cuenta independiente sintética');
    previousPolicy = (await c.query('SELECT p.who_creates_orders,p.clinic_approves_orders,p.visibility,p.budget_visibility,p.budget_user_id,cp.branch_required FROM customer_portal_settings p JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE p.laboratory_id=$1 AND p.customer_id=$2', [config.labId, customer])).rows[0] ?? null;
    ctx = {lab: randomUUID(), labIndependent: randomUUID(), admin: randomUUID(), staff: randomUUID(), dentist: randomUUID(), designated: randomUUID(), independent: randomUUID()};
    const defs = {lab: ['lab_staff', USERS.admin, customer], labIndependent: ['lab_staff', USERS.admin, independent.customer_id],
      admin: ['clinic_admin', USERS.admin, customer], staff: ['clinic_staff', USERS.logistica, customer],
      dentist: ['clinic_dentist', USERS.logistica, customer], designated: ['clinic_staff', USERS.coordinador, customer],
      independent: ['independent_dentist', USERS.admin, independent.customer_id]};
    for (const [name, [kind, user, cust]] of Object.entries(defs)) {
      await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [config.labId, ctx[name], user, kind, cust, name === 'dentist' ? dentist : name === 'independent' ? independent.dentist_id : null, kind === 'lab_staff' ? 'reception' : null]);
      for (const permission of ['orders.read', 'orders.create', ...(['clinic_staff', 'clinic_dentist'].includes(kind) ? [] : ['orders.economy.read'])])
        await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [config.labId, ctx[name], permission]);
    }
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [config.labId, item]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
      VALUES($1,$2,1,'Concepto S39 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto-s39-sintetico','pieza','no_aplica','definitiva',0)`, [config.labId, item]);
    await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)", [config.labId, item]);
    const list = (await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1', [config.labId])).rows[0]?.id;
    assert.ok(list, 'lista sintética requerida');
    await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)", [config.labId, list, item]);
    const operation = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','s39-sintetico')", [config.labId, USERS.admin, operation]);
    for (const [scope, payload] of [['comercial.precios', {redondeo:'ninguno',mostrar_iva_incluido:false}], ['comercial.descuento_dentista', {activo: false, aplica_sobre_precio_especial: false, tope_pct: '100'}],
      ['ordenes.presupuestos', {vigencia_dias: 7}], ['ordenes.duplicados', {valor: 24, unidad: 'horas'}], ['clientes.independientes', {permitir_independientes: true, portal_independientes: true}]]) {
      const revision = (await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2', [config.labId, scope])).rows[0].revision;
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)', [config.labId, scope, revision, JSON.stringify(payload), USERS.admin, operation, 'Configuración S39 SINTÉTICA']);
      await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision', [config.labId, scope, revision]);
    }
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [config.labId, USERS.admin, operation]);
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;} finally {c.release();}
});
after(async () => {
  // Restaura la política del cliente (si tenía fila) y la configuración global.
  try {
    if (previousPolicy) {
      const revision = (await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customer])).rows[0].revision;
      await http.post(lab, `/api/v1/captura/clientes/${customer}/politicas`, {...previousPolicy, expected_revision: revision, reason: 'Restaura política tras S39 SINTÉTICA'});
    }
  } finally {
    await restaurarConfiguracion(owner, config.labId, USERS.admin, previousSettings ?? []);
    await app?.close(); await owner.end();
  }
});

test('CA-231: política «todos» — personal y dentista de clínica lo listan y leen con importes; convierte quien puede crear pedidos; luego ya no ven importes (R-20)', async () => {
  await setPolicy('todos');
  const p = await presupuesto('todos');
  const sinCasilla = await read(staffS, ctx.staff, p.id);
  assert.equal(sinCasilla.status, 200, JSON.stringify(sinCasilla.body)); assert.equal(sinCasilla.body.commercial_access, false);
  await casilla(true);
  for (const [session, context] of [[staffS, ctx.staff], [staffS, ctx.dentist], [lab, ctx.admin]]) {
    assert.ok((await listed(session, context, 'todos')).includes(p.id), 'aparece en la lista');
    const detail = await read(session, context, p.id), saved = await read(session, context, p.id, '/cotizacion');
    assert.equal(detail.status, 200, JSON.stringify(detail.body)); assert.equal(detail.body.commercial_access, true);
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.current.quote.total, '100.00');
  }
  // Sin orders.create no convierte, aunque lo vea: 403.
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'", [config.labId, ctx.dentist]);
  const denied = await convertir(staffS, ctx.dentist, p);
  assert.equal(denied.status, 403, JSON.stringify(denied.body)); assert.equal(await reviewStatus(p.id), 'borrador');
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.create')", [config.labId, ctx.dentist]);
  const ok = await convertir(staffS, ctx.staff, p);
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.review_status, 'en_revision');
  // Convertido en pedido: ni el personal ni el dentista de clínica ven importes (R-20) mientras la administración tenga apagada la casilla (27c).
  await casilla(false);
  for (const context of [ctx.staff, ctx.dentist]) {
    const detail = await read(staffS, context, p.id), saved = await read(staffS, context, p.id, '/cotizacion');
    assert.equal(detail.status, 200, JSON.stringify(detail.body)); assert.equal(detail.body.commercial_access, false);
    sinImportes(detail.body);
    assert.equal(saved.status, 403, JSON.stringify(saved.body)); assert.ok(!('current' in saved.body));
  }
});

test('CA-231/V-310: política «designada» — los demás no lo ven en su lista y leerlo o convertirlo responde 403 con código de V-003', async () => {
  await setPolicy('designada', USERS.coordinador);
  const p = await presupuesto('designada');
  await casilla(true);
  for (const context of [ctx.staff, ctx.dentist]) {
    assert.ok(!(await listed(staffS, context, 'designada')).includes(p.id), 'no aparece en su lista');
    for (const suffix of ['', '/cotizacion']) {
      const r = await read(staffS, context, p.id, suffix);
      assert.equal(r.status, 403, `${context}${suffix}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'NO_AUTORIZADO'); // V-310 = V-003: el texto «No tiene permiso para esta acción.» lo resuelve el cliente por el 403
      assert.ok(!('current' in r.body)); sinImportes(r.body);
    }
    // Decisión 38 a (David, 2026-10-21): el documento impreso también responde 403 a quien no está autorizado.
    const doc = await read(staffS, context, p.id, '/documento-clinica');
    assert.equal(doc.status, 403, `${context} documento: ${JSON.stringify(doc.body)}`); assert.equal(doc.body.code, 'NO_AUTORIZADO'); sinImportes(doc.body);
    // El personal que lo pide por su id para convertirlo recibe 403 y el presupuesto sigue intacto.
    const conv = await convertir(staffS, context, p);
    assert.equal(conv.status, 403, JSON.stringify(conv.body)); assert.equal(await reviewStatus(p.id), 'borrador');
  }
  // La persona designada y el administrador lo listan y ven con importes.
  for (const [session, context] of [[designatedS, ctx.designated], [lab, ctx.admin]]) {
    assert.ok((await listed(session, context, 'designada')).includes(p.id));
    const detail = await read(session, context, p.id), saved = await read(session, context, p.id, '/cotizacion');
    assert.equal(detail.status, 200, JSON.stringify(detail.body)); assert.equal(detail.body.commercial_access, true);
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.current.quote.total, '100.00');
    assert.equal((await read(session, context, p.id, '/documento-clinica')).status, 200); // la persona designada sí imprime
  }
  // La designada que además no puede crear pedidos lo ve pero no lo convierte.
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'", [config.labId, ctx.designated]);
  const noCreate = await convertir(designatedS, ctx.designated, p);
  assert.equal(noCreate.status, 403, JSON.stringify(noCreate.body)); assert.equal(await reviewStatus(p.id), 'borrador');
  assert.equal((await read(designatedS, ctx.designated, p.id)).status, 200);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.create')", [config.labId, ctx.designated]);
  const ok = await convertir(designatedS, ctx.designated, p);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  // Convertido, la designada (personal) ya no ve importes (R-20) con la casilla apagada (27c).
  await casilla(false);
  const after = await read(designatedS, ctx.designated, p.id);
  assert.equal(after.status, 200, JSON.stringify(after.body)); assert.equal(after.body.commercial_access, false); sinImportes(after.body);
  assert.equal((await read(designatedS, ctx.designated, p.id, '/cotizacion')).status, 403);
  await setPolicy('todos');
});

test('CA-231: el dentista independiente ve y convierte el suyo, con importes', async () => {
  const p = await presupuesto('independiente', {independiente: true});
  assert.ok((await listed(indS, ctx.independent, 'independiente')).includes(p.id));
  const detail = await read(indS, ctx.independent, p.id), saved = await read(indS, ctx.independent, p.id, '/cotizacion');
  assert.equal(detail.status, 200, JSON.stringify(detail.body)); assert.equal(detail.body.commercial_access, true);
  assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.current.quote.total, '100.00');
  const ok = await convertir(indS, ctx.independent, p);
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.review_status, 'en_revision');
});
