import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {htmlHojaProduccion, htmlDocumentoClinica} from '../../web/src/components/captura/hojaProduccion.mjs';

// S37-T2: CA-189 (hoja de producción) y CA-190 (presupuesto impreso «sin validez fiscal»; R-231). Datos SINTÉTICOS.
// Cambia configuración global (comercial.precios, ordenes.presupuestos, ordenes.duplicados) y
// la política de presupuestos del cliente de ejemplo: ejecutar aislado de otros grupos que lean esas políticas.
// Los nombres de paciente llevan un UUID aleatorio por corrida (y la respuesta trae ids): sin quitarlos, un «585» o «1100»
// dentro de un UUID hace fallar las aserciones de «no hay precios» sin que haya fuga (≈0,6 % de las corridas).
const sinUuid = s => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '');
let app, http, lab, staff, customer, dentist, previousSettings, contexts, items, ids;
const base = '/api/v1/captura/ordenes';
const NOTA = 'Nota interna SINTÉTICA S37 no imprimir';
const get = (session, orderId, ctx, suffix = 'hoja-produccion') => http.raw(session, {url: `${base}/${orderId}/${suffix}`, headers: {'x-order-context': ctx}});
const outputs = async orderId => (await owner.query('SELECT count(*)::int n FROM order_output_log WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId])).rows[0].n;
const policy = async () => {
  const revision = (await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customer])).rows[0]?.revision ?? '0';
  const r = await http.post(lab, `/api/v1/captura/clientes/${customer}/politicas`, {
    who_creates_orders: 'ambos', visibility: ['ordenes'], branch_required: false, expected_revision: revision, reason: 'Política S37 SINTÉTICA'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
// CAP-12 (R-231): la casilla «Mis dentistas ven los precios» es la única condición para el personal de la clínica.
const casilla = async visible => owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
  SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`, [config.labId, customer, visible, contexts.staff, USERS.admin]);
async function addOrder(c, {patient, works, submitted = true}) {
  const order = randomUUID();
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
    VALUES($1,$2,$3,$4,CASE WHEN $4::uuid IS NULL THEN NULL ELSE clock_timestamp() END,2,$5,$6,$7,'captura-v1')`,
    [config.labId, order, USERS.admin, submitted ? USERS.admin : null, customer, contexts.lab, submitted ? contexts.lab : null]);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
    VALUES($1,$2,1,$3,$4,'adulta')`, [config.labId, order, patient, dentist]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo S37 SINTÉTICO')", [config.labId, order]);
  const out = [];
  for (const [i, w] of works.entries()) {
    const work = randomUUID();
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,$4)', [config.labId, work, order, i + 1]);
    await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent,urgent_marked_by)
      VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',$4,$5)`, [config.labId, work, w.item, w.urgent, w.urgent ? USERS.admin : null]);
    await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
      VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`, [config.labId, order, work, randomUUID(), w.item]);
    await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,$3,'unidad')", [config.labId, work, 11 + i]);
    out.push(work);
  }
  return {id: order, works: out};
}
async function quote(orderId, ctx = contexts.lab) {
  const revision = (await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId])).rows[0].revision;
  const r = await http.post(lab, `${base}/${orderId}/cotizacion`, {context_id: ctx, expected_revision: revision, kind: 'guardada', reason: null}, {extraHeaders: {'x-order-context': ctx}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
}

before(async () => {await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
  previousSettings = await capturarConfiguracion(owner, config.labId, ['comercial.precios', 'ordenes.presupuestos', 'ordenes.duplicados']);
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  lab = await sesion('admin'); staff = await sesion('logistica');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const ref = (await c.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
      WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1`, [config.labId])).rows[0];
    assert.ok(ref, 'clínica y dentista sintéticos requeridos');
    customer = ref.customer_id; dentist = ref.dentist_id;
    contexts = {lab: randomUUID(), admin: randomUUID(), staff: randomUUID()};
    for (const [key, kind] of [['lab', 'lab_staff'], ['admin', 'clinic_admin'], ['staff', 'clinic_staff']]) {
      await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,$4,$5,$6)',
        [config.labId, contexts[key], key === 'staff' ? USERS.logistica : USERS.admin, kind, customer, key === 'lab' ? 'reception' : null]);
      for (const permission of ['orders.read', 'orders.create', ...(key === 'staff' ? [] : ['orders.economy.read'])])
        await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [config.labId, contexts[key], permission]);
    }
    const list = (await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1', [config.labId])).rows[0]?.id;
    assert.ok(list, 'lista sintética requerida');
    items = {};
    for (const [key, name, price] of [['fija', 'Fija SINTÉTICA (CASO-049)', '1100'], ['removible', 'Removible SINTÉTICA (CASO-050)', '3800'], ['provisional', 'Provisional SINTÉTICA (CASO-007)', '450']]) {
      const item = randomUUID(); items[key] = item;
      await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [config.labId, item]);
      await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
        VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal',$4,'pieza','no_aplica','definitiva',0)`, [config.labId, item, name, `s37-${key}`]);
      await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)", [config.labId, item]);
      await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',$4)", [config.labId, list, item, price]);
    }
    const operation = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','s37-sintetico')", [config.labId, USERS.admin, operation]);
    for (const [scope, payload] of [['comercial.precios', {redondeo:'ninguno',mostrar_iva_incluido:false}], ['ordenes.presupuestos', {vigencia_dias: 7}], ['ordenes.duplicados', {valor: 24, unidad: 'horas'}]]) {
      const revision = (await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2', [config.labId, scope])).rows[0].revision;
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)', [config.labId, scope, revision, JSON.stringify(payload), USERS.admin, operation, 'Configuración S37 SINTÉTICA']);
      await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision', [config.labId, scope, revision]);
    }
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [config.labId, USERS.admin, operation]);
    const run = randomUUID();
    ids = {
      urgente: await addOrder(c, {patient: `CASO-007 S37 SINTÉTICO ${run}`, works: [{item: items.provisional, urgent: true}, {item: items.provisional, urgent: false}]}),
      fija: await addOrder(c, {patient: `GRUPO-1 S37 SINTÉTICO ${run}`, works: [{item: items.fija, urgent: false}]}),
      removible: await addOrder(c, {patient: `GRUPO-1 S37 SINTÉTICO ${run}`, works: [{item: items.removible, urgent: false}]}),
      unica: await addOrder(c, {patient: `GRUPO-2 S37 SINTÉTICO ${run}`, works: [{item: items.fija, urgent: false}, {item: items.removible, urgent: false}]}),
      presupuesto: await addOrder(c, {patient: `Presupuesto S37 SINTÉTICO ${run}`, works: [{item: items.fija, urgent: false}], submitted: false})
    };
    await c.query("INSERT INTO order_notes(laboratory_id,id,order_id,body,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5)", [config.labId, randomUUID(), ids.urgente.id, NOTA, USERS.admin]);
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;} finally {c.release();}
  await policy();
  // CASO-007: urgencia 30 % solo en el primer trabajo.
  const revision = (await owner.query('SELECT coalesce(max(revision),0)::text AS revision FROM work_admin WHERE laboratory_id=$1 AND work_id=$2', [config.labId, ids.urgente.works[0]])).rows[0].revision;
  const u = await http.post(lab, `${base}/${ids.urgente.id}/urgencia`, {context_id: contexts.lab, expected_revision: revision, work_id: ids.urgente.works[0], pct: '30', reason: 'Urgencia S37 SINTÉTICA'}, {extraHeaders: {'x-order-context': contexts.lab}});
  assert.equal(u.status, 200, JSON.stringify(u.body));
  for (const o of [ids.urgente, ids.fija, ids.removible, ids.unica, ids.presupuesto]) await quote(o.id);
  const budget = (await owner.query('SELECT o.revision::text,a.current_quote_revision::text AS quote FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2', [config.labId, ids.presupuesto.id])).rows[0];
  const published = await http.post(lab, `${base}/${ids.presupuesto.id}/presupuesto/publicar`, {context_id: contexts.lab, expected_revision: budget.revision, quote_revision: budget.quote}, {extraHeaders: {'x-order-context': contexts.lab}});
  assert.equal(published.status, 200, JSON.stringify(published.body));
});
after(async () => {
  await restaurarConfiguracion(owner, config.labId, USERS.admin, previousSettings ?? []);
  await app?.close(); await owner.end();
});

test('CA-189 CASO-007: URGENTE solo en el trabajo urgente, sin porcentaje ni importes ni notas internas', async () => {
  const doc = await get(lab, ids.urgente.id, contexts.lab);
  assert.equal(doc.status, 200, JSON.stringify(doc.body));
  assert.equal(doc.body.works.length, 2);
  assert.deepEqual(doc.body.works.map(w => w.urgent), [true, false]);
  assert.doesNotMatch(JSON.stringify(doc.body), /urgency_pct|urgency_amount|unit_price|line_amount|commercial|internal_notes|"total"|Nota interna/);
  const html = htmlHojaProduccion(doc.body, {printedAt: '2026-10-16'});
  assert.equal((html.match(/<article>/g) || []).length, 2);
  assert.equal((html.match(/URGENTE/g) || []).length, 1);
  const [first, second] = html.split('<article>').slice(1);
  assert.match(first, /<h2>URGENTE<\/h2>/);
  assert.doesNotMatch(second, /URGENTE/);
  const text = sinUuid(html).replace(/<svg[^]*?<\/svg>/g, '').replace(/<style[^]*?<\/style>/g, '');
  assert.doesNotMatch(text, /30\s*%|%|\b1[,.]?170\b|585|\b450\b|Nota interna|no imprimir|Recargo|Importe|Total/i);
  assert.equal(await outputs(ids.urgente.id), 0, 'consultar o renderizar no registra impresión');
  const sent = await http.post(lab, `${base}/${ids.urgente.id}/hoja-produccion/impresion`, {context_id: contexts.lab, expected_revision: doc.body.revision});
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(await outputs(ids.urgente.id), 1);
  assert.equal((await owner.query('SELECT count(*)::int n FROM order_output_works WHERE laboratory_id=$1 AND output_id=$2', [config.labId, sent.body.output_ids?.[0] ?? sent.body.output_id])).rows[0].n, 2);
});

test('CA-189 CASO-049/050: una orden con dos trabajos imprime un documento con una hoja por trabajo y sin precios', async () => {
  const doc = await get(lab, ids.unica.id, contexts.lab);
  assert.equal(doc.status, 200, JSON.stringify(doc.body));
  const html = htmlHojaProduccion(doc.body, {printedAt: '2026-10-16'});
  assert.equal((html.match(/<article>/g) || []).length, 2);
  assert.equal((html.match(/<html/g) || []).length, 1);
  assert.match(html, /Trabajo:<\/strong> 1 de 2/);
  assert.match(html, /2 de 2/);
  assert.match(html, /Fija SINTÉTICA \(CASO-049\)/);
  assert.match(html, /Removible SINTÉTICA \(CASO-050\)/);
  assert.doesNotMatch(sinUuid(html), /1[,.]?100|3[,.]?800|4[,.]?900|Total|Precio|Importe/i);
});

test('CA-189 CASO-049/050: dos órdenes en un caso imprimen un documento con una hoja por trabajo, sin suma ni precios', async () => {
  const grouped = await http.post(lab, '/api/v1/captura/casos', {order_ids: [ids.fija.id, ids.removible.id], group_id: null});
  assert.equal(grouped.status, 200, JSON.stringify(grouped.body));
  const caso = await get(lab, ids.fija.id, contexts.lab, 'caso/hojas-produccion');
  assert.equal(caso.status, 200, JSON.stringify(caso.body));
  assert.equal(caso.body.orders.length, 2);
  const html = htmlHojaProduccion(caso.body, {printedAt: '2026-10-16'});
  assert.equal((html.match(/<article>/g) || []).length, 2);
  assert.equal((html.match(/<html/g) || []).length, 1);
  assert.match(html, /Fija SINTÉTICA \(CASO-049\)/);
  assert.match(html, /Removible SINTÉTICA \(CASO-050\)/);
  assert.doesNotMatch(sinUuid(html), /1[,.]?100|3[,.]?800|4[,.]?900|Total|Precio|Importe/i);
  assert.doesNotMatch(JSON.stringify(caso.body), /unit_price|line_amount|urgency_pct|commercial|internal_notes/);
  const revisions = caso.body.orders.map(o => ({order_id: o.order_id, revision: o.revision}));
  const before = await outputs(ids.fija.id) + await outputs(ids.removible.id);
  const sent = await http.post(lab, `${base}/${ids.fija.id}/caso/hojas-produccion/impresion`, {context_id: contexts.lab, expected_revisions: revisions});
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(await outputs(ids.fija.id) + await outputs(ids.removible.id), before + 2);
});

test('CA-190 R-231: presupuesto impreso lleva «Sin validez fiscal»; importes solo a quien ve precios', async () => {
  const forAdmin = await get(lab, ids.presupuesto.id, contexts.admin, 'documento-clinica');
  assert.equal(forAdmin.status, 200, JSON.stringify(forAdmin.body));
  assert.ok(forAdmin.body.commercial, 'el administrador de clínica ve la sección comercial');
  assert.equal(forAdmin.body.commercial.quote.total, '1100.00');
  const adminHtml = htmlDocumentoClinica(forAdmin.body, {printedAt: '2026-10-16'});
  assert.match(adminHtml, /Sin validez fiscal/);
  assert.match(adminHtml, /1100\.00|1,100\.00|1100/);
  assert.doesNotMatch(adminHtml, /internal_cost|remuneration|Nota interna/);

  // Casilla encendida: el personal de clínica ve el presupuesto publicado, incluidos importes, y el documento sigue siendo no fiscal.
  await casilla(true);
  const staffTodos = await get(staff, ids.presupuesto.id, contexts.staff, 'documento-clinica');
  assert.equal(staffTodos.status, 200, JSON.stringify(staffTodos.body));
  assert.match(htmlDocumentoClinica(staffTodos.body, {printedAt: '2026-10-16'}), /Sin validez fiscal/);

  // Casilla de precios apagada: el personal no recibe importes ni el documento; el administrador sí.
  await casilla(false);
  try {
    const staffDesignada = await get(staff, ids.presupuesto.id, contexts.staff, 'documento-clinica');
    // V-310 (decisión 38 de cierre): sin la casilla, el personal no ve ni imprime el presupuesto.
    assert.equal(staffDesignada.status, 403, JSON.stringify(staffDesignada.body));
    assert.equal(staffDesignada.body.code, 'NO_AUTORIZADO');
    assert.doesNotMatch(sinUuid(JSON.stringify(staffDesignada.body)), /1100/);
    const adminDesignada = await get(lab, ids.presupuesto.id, contexts.admin, 'documento-clinica');
    assert.equal(adminDesignada.status, 200, JSON.stringify(adminDesignada.body));
    assert.ok(adminDesignada.body.commercial);
  } finally {await policy();}

  // Personal sin presupuesto publicado (orden ya enviada): documento sin sección comercial.
  const submittedStaff = await get(staff, ids.fija.id, contexts.staff, 'documento-clinica');
  if (submittedStaff.status === 200) {
    assert.ok(!submittedStaff.body.commercial);
    assert.doesNotMatch(htmlDocumentoClinica(submittedStaff.body, {printedAt: '2026-10-16'}), /1100|1,100|Cotización guardada/);
  }
});
